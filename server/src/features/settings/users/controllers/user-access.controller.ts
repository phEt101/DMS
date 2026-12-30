import type { RequestHandler } from "express";
import { httpError } from "../../../../middleware/errors.js";
import * as authRepository from "../../../auth/repositories/auth.repository.js";
import * as modulesRepository from "../../access/modules/repositories/modules.repository.js";
import { db } from "../../../../config/database.js";
import type { RowDataPacket } from "mysql2/promise";
import { logActivity } from "../../activity/repositories/activity.repository.js";
import { emitNotificationChanged } from "../../../realtime/notification-events.js";

// สิทธิ์รายบุคคล (User Access) — ดู/ตั้งค่า หน้าจอ + สิทธิ์ที่เพิ่ม/ถอดเฉพาะคนนั้น
// จัดการได้เฉพาะ role admin เท่านั้น

function routeParam(value: string | string[] | undefined): string {
  if (typeof value !== "string") throw httpError(400, "Invalid route parameter");
  return value;
}

function isAdmin(user: { role?: { name?: string } } | undefined) {
  return Boolean((user as any)?.isSystemAdmin);
}

function canManageUserAccess(user: { role?: { name?: string }; departmentModules?: string[]; permissions?: Array<{ name: string }> } | undefined) {
  if (!user) return false;
  return isAdmin(user);
}

function positiveIdArray(value: unknown, label: string): number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => !Number.isSafeInteger(Number(item)) || Number(item) < 1)) {
    throw httpError(400, `${label} must be an array of positive integers`);
  }
  return (value as unknown[]).map((item) => Number(item));
}

/** GET /users/:id/access — สิทธิ์พื้นฐานจากบทบาท/แผนก + override รายบุคคล */
export const showAccess: RequestHandler = async (req, res) => {
  const requester = req.user;
  if (!canManageUserAccess(requester)) throw httpError(403, "ไม่มีสิทธิ์จัดการสิทธิ์รายบุคคล");

  const userId = routeParam(req.params.id);
  const companyId = Number(requester?.company.id);
  const [userRows] = await db.query<(RowDataPacket & {
    id: number; name: string; email: string; isActive: boolean;
  })[]>(
    `SELECT id, name, email, is_active AS isActive FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [userId],
  );
  const user = userRows[0];
  if (!user) throw httpError(404, "User not found");
  const membership = await authRepository.findCompanyMembership(Number(userId), companyId);
  if (!membership) throw httpError(404, "Company membership not found");

  const baseModules = await authRepository.findCompanyBaseModuleNames(Number(membership.companyUserId), membership.departmentId);
  const basePermissions = await authRepository.findCompanyRolePermissions(Number(membership.companyUserId));
  const overrides = await authRepository.findCompanyUserAccessOverrides(Number(membership.companyUserId));
  const effectiveModules = await authRepository.findCompanyModuleNames(Number(membership.companyUserId), membership.departmentId);
  const effectivePermissions = await authRepository.findCompanyPermissions(Number(membership.companyUserId));

  const modules = await modulesRepository.findAllForCompany(companyId);
  const [permissionRows] = await db.query<(RowDataPacket & { id: number; name: string; module: string; moduleId: number; isActive: number })[]>(
    `SELECT permissions.id, permissions.name, permission_modules.name AS module, permissions.module_id AS moduleId, permissions.is_active AS isActive
       FROM permissions
       INNER JOIN permission_modules ON permission_modules.id = permissions.module_id
      WHERE permissions.deleted_at IS NULL AND permission_modules.deleted_at IS NULL
      ORDER BY permission_modules.sort_order, permissions.id`,
  );

  res.json({
    data: {
      user: {
        id: Number(user.id), name: user.name, email: user.email,
        role: membership.roleNames?.split(',')[0] ?? '',
        department: membership.departmentName, company: membership.companyName, isActive: Boolean(user.isActive),
      },
      modules: modules.map((module) => ({
        id: module.id, name: module.name, isActive: Boolean(module.isActive),
        companyEnabled: Boolean(module.isEnabled),
        // สิทธิ์เดิมจากแผนก / เพิ่มพิเศษ / ถอดพิเศษ / ผลรวมที่คนนี้เห็นจริง
        base: baseModules.includes(module.name),
        granted: overrides.moduleGrants.includes(module.id),
        denied: overrides.moduleDenies.includes(module.id),
        effective: Boolean(module.isEnabled) && effectiveModules.includes(module.name),
      })),
      permissions: permissionRows.map((row) => ({
        id: Number(row.id), name: row.name, module: row.module, isActive: Boolean(Number(row.isActive)),
        base: basePermissions.some((permission) => permission.name === row.name),
        granted: overrides.permissionGrants.includes(Number(row.id)),
        denied: overrides.permissionDenies.includes(Number(row.id)),
        effective: effectivePermissions.some((permission) => permission.name === row.name),
      })),
    },
  });
};

/** PUT /users/:id/access — บันทึก override รายบุคคล (ส่ง list ทั้งหมด, เขียนทับ) */
export const updateAccess: RequestHandler = async (req, res) => {
  const requester = req.user;
  if (!canManageUserAccess(requester)) throw httpError(403, "ไม่มีสิทธิ์จัดการสิทธิ์รายบุคคล");

  const userId = routeParam(req.params.id);
  const companyId = Number(requester?.company.id);
  const [userRows] = await db.query<(RowDataPacket & { id: number; name: string })[]>(
    `SELECT id, name FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [userId],
  );
  const user = userRows[0];
  if (!user) throw httpError(404, "User not found");
  const membership = await authRepository.findCompanyMembership(Number(userId), companyId);
  if (!membership) throw httpError(404, "Company membership not found");

  const body = (req.body ?? {}) as Record<string, unknown>;
  const moduleGrants = positiveIdArray(body.moduleGrants, "moduleGrants");
  const moduleDenies = positiveIdArray(body.moduleDenies, "moduleDenies");
  const permissionGrants = positiveIdArray(body.permissionGrants, "permissionGrants");
  const permissionDenies = positiveIdArray(body.permissionDenies, "permissionDenies");

  // ตรวจว่า id ที่ส่งมามีจริงในระบบ (ป้องกัน FK error คาใจ)
  const [moduleRows] = await db.query<(RowDataPacket & { id: number })[]>(
    `SELECT id FROM permission_modules WHERE deleted_at IS NULL AND id IN (${[...new Set([...moduleGrants, ...moduleDenies])].map(() => "?").join(",") || "NULL"})`,
    [...new Set([...moduleGrants, ...moduleDenies])],
  );
  const knownModuleIds = new Set(moduleRows.map((row) => Number(row.id)));
  for (const id of [...moduleGrants, ...moduleDenies]) if (!knownModuleIds.has(id)) throw httpError(400, "Invalid module id");

  const [permissionRows] = await db.query<(RowDataPacket & { id: number })[]>(
    `SELECT id FROM permissions WHERE deleted_at IS NULL AND id IN (${[...new Set([...permissionGrants, ...permissionDenies])].map(() => "?").join(",") || "NULL"})`,
    [...new Set([...permissionGrants, ...permissionDenies])],
  );
  const knownPermissionIds = new Set(permissionRows.map((row) => Number(row.id)));
  for (const id of [...permissionGrants, ...permissionDenies]) if (!knownPermissionIds.has(id)) throw httpError(400, "Invalid permission id");

  // ถ้าจัดการโดยไม่ใช่ admin ต้องอยู่บริษัทเดียวกัน
  if (!isAdmin(requester) && requester && Number(requester.company.id) !== Number(user.companyId)) {
    throw httpError(403, "จัดการได้เฉพาะผู้ใช้งานในบริษัทเดียวกัน");
  }

  // กันล็อกตัวเอง: ถอดสิทธิ์จัดการสิทธิ์รายบุคคลของตัวเองไม่ได้
  if (requester && Number(requester.id) === Number(userId) && !isAdmin(requester)) {
    throw httpError(403, "ไม่สามารถแก้ไขสิทธิ์ของตนเองได้");
  }

  await authRepository.setCompanyUserAccessOverrides(companyId, Number(membership.companyUserId), {
    moduleGrants: [...new Set(moduleGrants)],
    moduleDenies: [...new Set(moduleDenies)],
    permissionGrants: [...new Set(permissionGrants)],
    permissionDenies: [...new Set(permissionDenies)],
  });

  await logActivity({
    userId: requester?.id,
    module: "users",
    action: "updated",
    entityType: "user_access",
    entityId: Number(userId),
    details: {
      name: String(user.name),
      moduleGrants: [...new Set(moduleGrants)], moduleDenies: [...new Set(moduleDenies)],
      permissionGrants: [...new Set(permissionGrants)], permissionDenies: [...new Set(permissionDenies)],
    },
    ipAddress: req.ip,
  });

  // ส่ง SSE event เพื่อให้ user รีโหลด permissions ทันที
  emitNotificationChanged([Number(userId)]);

  res.json({ data: { saved: true } });
};
