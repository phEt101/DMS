import { db } from "../../../config/database.js";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

export interface AuthUserRow extends RowDataPacket {
  id: number;
  email: string;
  passwordHash: string | null;
  name: string;
  avatarPath: string | null;
  companyId: number;
  companyName: string;
  companyLogoUrl: string | null;
  departmentName: string | null;
  departmentId: number | null;
  isActive: boolean;
  roleId: number;
  roleName: string;
  roleIsActive: boolean;
}

export interface CreateSessionInput {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AuthSessionRow extends RowDataPacket {
  sessionId: number;
  expiresAt: Date;
  lastUsedAt: Date | null;
  userId: number;
  email: string;
  name: string;
  avatarPath: string | null;
  companyId: number;
  companyName: string;
  companyLogoUrl: string | null;
  departmentName: string | null;
  departmentId: number | null;
  userIsActive: boolean;
  roleId: number;
  roleName: string;
  roleIsActive: boolean;
}

export interface ActiveCompanyRow extends RowDataPacket {
  id: number;
  name: string;
  logoUrl: string | null;
}

export interface AuthPermissionRow extends RowDataPacket {
  id: number;
  name: string;
  module: string;
  moduleIconName: string | null;
  moduleSortOrder: number;
}

const LOGIN_USER_SELECT = `SELECT
            users.id, 
            users.email, 
            users.password_hash AS passwordHash,
            users.name,
            users.avatar_path AS avatarPath,
            companies.id AS companyId,
            companies.name AS companyName,
            companies.logo_url AS companyLogoUrl,
            departments.id AS departmentId,
            departments.name AS departmentName,
            users.is_active AS isActive,
            roles.id AS roleId,
            roles.name AS roleName,
            roles.is_active AS roleIsActive
        FROM users
        INNER JOIN roles 
            ON roles.id = users.role_id
        LEFT JOIN departments
            ON departments.id = users.department_id
            AND departments.company_id = users.company_id
            AND departments.deleted_at IS NULL
        INNER JOIN companies ON companies.id = users.company_id`;

export async function findUserByEmail(email: string): Promise<AuthUserRow | null> {
  const [rows] = await db.execute<AuthUserRow[]>(
    `${LOGIN_USER_SELECT}
        WHERE users.email = ? 
            AND users.deleted_at IS NULL
            AND roles.deleted_at IS NULL
            AND companies.is_active = 1
            AND companies.deleted_at IS NULL
            AND (users.department_id IS NULL OR departments.id IS NOT NULL)
        LIMIT 1`,
    [email],
  );
  return rows[0] ?? null;
}

export async function findUserByPhone(phoneDigits: string[]): Promise<AuthUserRow | null> {
  if (phoneDigits.length === 0) return null;
  const placeholders = phoneDigits.map(() => "?").join(", ");
  const [rows] = await db.execute<AuthUserRow[]>(
    `${LOGIN_USER_SELECT}
        WHERE REGEXP_REPLACE(COALESCE(users.phone, ''), '[^0-9]', '') IN (${placeholders})
            AND users.deleted_at IS NULL
            AND roles.deleted_at IS NULL
            AND companies.is_active = 1
            AND companies.deleted_at IS NULL
            AND (users.department_id IS NULL OR departments.id IS NOT NULL)
        LIMIT 2`,
    phoneDigits,
  );
  return rows.length === 1 ? rows[0] ?? null : null;
}

export async function createSession(
  input: CreateSessionInput,
): Promise<number> {
  const { userId, tokenHash, expiresAt, ipAddress, userAgent } = input;
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO user_sessions (
        user_id, 
        token_hash, 
        expires_at, 
        ip_address, 
        user_agent
    )
    VALUES (?, ?, ?, ?, ?)`,
    [userId, tokenHash, expiresAt, ipAddress, userAgent],
  );
  return result.insertId;
}

export async function findSessionByTokenHash(
  tokenHash: string,
): Promise<AuthSessionRow | null> {
  const [rows] = await db.execute<AuthSessionRow[]>(
    `SELECT
       user_sessions.id AS sessionId,
       user_sessions.expires_at AS expiresAt,
       user_sessions.last_used_at AS lastUsedAt,

       users.id AS userId,
       users.email,
       users.name,
       users.avatar_path AS avatarPath,
       companies.id AS companyId,
       companies.name AS companyName,
       companies.logo_url AS companyLogoUrl,
       departments.id AS departmentId,
       departments.name AS departmentName,
       users.is_active AS userIsActive,

       roles.id AS roleId,
       roles.name AS roleName,
       roles.is_active AS roleIsActive

     FROM user_sessions

     INNER JOIN users
       ON users.id = user_sessions.user_id

     INNER JOIN roles
       ON roles.id = users.role_id

     LEFT JOIN departments
       ON departments.id = users.department_id
       AND departments.company_id = users.company_id
       AND departments.deleted_at IS NULL
     INNER JOIN companies ON companies.id = users.company_id

     WHERE user_sessions.token_hash = ?
       AND user_sessions.revoked_at IS NULL
       AND user_sessions.expires_at > CURRENT_TIMESTAMP
       AND users.deleted_at IS NULL
       AND roles.deleted_at IS NULL
       AND companies.is_active = 1
       AND companies.deleted_at IS NULL
       AND (users.department_id IS NULL OR departments.id IS NOT NULL)

     LIMIT 1`,
    [tokenHash],
  );

  return rows[0] ?? null;
}

export async function findActiveCompanyById(companyId: number): Promise<ActiveCompanyRow | null> {
  const [rows] = await db.execute<ActiveCompanyRow[]>(
    `SELECT id, name, logo_url AS logoUrl
       FROM companies
      WHERE id = ? AND is_active = 1 AND deleted_at IS NULL
      LIMIT 1`,
    [companyId],
  );
  return rows[0] ?? null;
}

export async function findActivePermissionsByRoleId(
  roleId: number,
): Promise<AuthPermissionRow[]> {
  const [rows] = await db.execute<AuthPermissionRow[]>(
    `SELECT permissions.id, permissions.name, permission_modules.name AS module,
            permission_modules.icon_name AS moduleIconName,
            permission_modules.sort_order AS moduleSortOrder
     FROM role_permissions
     INNER JOIN permissions ON permissions.id = role_permissions.permission_id
     INNER JOIN permission_modules ON permission_modules.id = permissions.module_id
     WHERE role_permissions.role_id = ?
       AND permissions.is_active = 1
       AND permissions.deleted_at IS NULL
       AND permission_modules.is_active = 1
       AND permission_modules.deleted_at IS NULL
     ORDER BY permission_modules.sort_order, permissions.id`,
    [roleId],
  );
  return rows;
}

export async function findActiveModuleNamesByDepartmentId(departmentId: number | null): Promise<string[]> {
  if (!departmentId) return [];
  const [rows] = await db.execute<(RowDataPacket & { name: string })[]>(
    `SELECT permission_modules.name FROM department_modules
     INNER JOIN permission_modules ON permission_modules.id = department_modules.module_id
     WHERE department_modules.department_id = ? AND permission_modules.is_active = 1
       AND permission_modules.deleted_at IS NULL ORDER BY permission_modules.sort_order`,
    [departmentId],
  );
  return rows.map((row) => row.name);
}

/** รวมสิทธิ์หน้าจอของแผนก + override รายบุคคล (grant เพิ่ม, deny ถอด) */
export async function findEffectiveModuleNames(departmentId: number | null, userId: number): Promise<string[]> {
  const base = await findActiveModuleNamesByDepartmentId(departmentId);
  const [rows] = await db.execute<(RowDataPacket & { name: string; effect: 'grant' | 'deny' })[]>(
    `SELECT permission_modules.name, user_module_overrides.effect
       FROM user_module_overrides
       INNER JOIN permission_modules ON permission_modules.id = user_module_overrides.module_id
      WHERE user_module_overrides.user_id = ?
        AND permission_modules.is_active = 1
        AND permission_modules.deleted_at IS NULL`,
    [userId],
  );
  const denied = new Set(rows.filter((row) => row.effect === 'deny').map((row) => row.name));
  const granted = new Set(rows.filter((row) => row.effect === 'grant').map((row) => row.name));
  return [...base.filter((name) => !denied.has(name)), ...Array.from(granted).filter((name) => !base.includes(name) && !denied.has(name))];
}

/** รวมสิทธิ์การทำงานของบทบาท + override รายบุคคล (grant เพิ่ม, deny ถอด) */
export async function findEffectivePermissionsByUserId(roleId: number, userId: number): Promise<AuthPermissionRow[]> {
  const base = await findActivePermissionsByRoleId(roleId);
  const [rows] = await db.execute<(RowDataPacket & { id: number; name: string; module: string; moduleIconName: string | null; moduleSortOrder: number; effect: 'grant' | 'deny' })[]>(
    `SELECT permissions.id, permissions.name, permission_modules.name AS module,
            permission_modules.icon_name AS moduleIconName,
            permission_modules.sort_order AS moduleSortOrder,
            user_permission_overrides.effect
       FROM user_permission_overrides
       INNER JOIN permissions ON permissions.id = user_permission_overrides.permission_id
       INNER JOIN permission_modules ON permission_modules.id = permissions.module_id
      WHERE user_permission_overrides.user_id = ?
        AND permissions.is_active = 1
        AND permissions.deleted_at IS NULL
        AND permission_modules.is_active = 1
        AND permission_modules.deleted_at IS NULL`,
    [userId],
  );
  const denied = new Set(rows.filter((row) => row.effect === 'deny').map((row) => row.name));
  const granted = rows.filter((row) => row.effect === 'grant' && !base.some((permission) => permission.name === row.name));
  return [...base.filter((permission) => !denied.has(permission.name)), ...granted.map(({ effect, ...permission }) => permission as AuthPermissionRow)];
}

export async function findUserAccessOverrides(userId: number) {
  const [moduleRows] = await db.query<(RowDataPacket & { moduleId: number; effect: 'grant' | 'deny' })[]>(
    `SELECT module_id AS moduleId, effect FROM user_module_overrides WHERE user_id = ?`,
    [userId],
  );
  const [permissionRows] = await db.query<(RowDataPacket & { permissionId: number; effect: 'grant' | 'deny' })[]>(
    `SELECT permission_id AS permissionId, effect FROM user_permission_overrides WHERE user_id = ?`,
    [userId],
  );
  return {
    moduleGrants: moduleRows.filter((row) => row.effect === 'grant').map((row) => Number(row.moduleId)),
    moduleDenies: moduleRows.filter((row) => row.effect === 'deny').map((row) => Number(row.moduleId)),
    permissionGrants: permissionRows.filter((row) => row.effect === 'grant').map((row) => Number(row.permissionId)),
    permissionDenies: permissionRows.filter((row) => row.effect === 'deny').map((row) => Number(row.permissionId)),
  };
}

export async function setUserAccessOverrides(
  userId: number,
  input: { moduleGrants: number[]; moduleDenies: number[]; permissionGrants: number[]; permissionDenies: number[] },
): Promise<void> {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`DELETE FROM user_module_overrides WHERE user_id = ?`, [userId]);
    await connection.execute(`DELETE FROM user_permission_overrides WHERE user_id = ?`, [userId]);
    for (const moduleId of input.moduleGrants) await connection.execute(`INSERT INTO user_module_overrides (user_id, module_id, effect) VALUES (?, ?, 'grant')`, [userId, moduleId]);
    for (const moduleId of input.moduleDenies) await connection.execute(`INSERT INTO user_module_overrides (user_id, module_id, effect) VALUES (?, ?, 'deny')`, [userId, moduleId]);
    for (const permissionId of input.permissionGrants) await connection.execute(`INSERT INTO user_permission_overrides (user_id, permission_id, effect) VALUES (?, ?, 'grant')`, [userId, permissionId]);
    for (const permissionId of input.permissionDenies) await connection.execute(`INSERT INTO user_permission_overrides (user_id, permission_id, effect) VALUES (?, ?, 'deny')`, [userId, permissionId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function findUserCompanyById(userId: number): Promise<{ companyId: number; name: string } | null> {
  const [rows] = await db.execute<(RowDataPacket & { companyId: number; name: string })[]>(
    `SELECT u.company_id AS companyId, c.name
       FROM users u INNER JOIN companies c ON c.id = u.company_id
      WHERE u.id = ? AND u.deleted_at IS NULL AND c.deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  return rows[0] ? { companyId: Number(rows[0].companyId), name: String(rows[0].name) } : null;
}

export async function updateSessionLastUsed(
  sessionId: number,
): Promise<void> {
  await db.execute(
    `UPDATE user_sessions
     SET last_used_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND revoked_at IS NULL`,
    [sessionId],
  );
}

export async function revokeSession(
  sessionId: number,
): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE user_sessions
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND revoked_at IS NULL`,
    [sessionId],
  );

  return result.affectedRows > 0;
}

export async function findPasswordHashByUserId(userId: number): Promise<string | null> {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT password_hash AS passwordHash FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [userId],
  );
  return (rows[0]?.passwordHash as string | null | undefined) ?? null;
}

export async function updateOwnName(
  userId: number,
  firstName: string,
  lastName: string,
  name: string,
): Promise<void> {
  await db.execute(
    "UPDATE users SET first_name = ?, last_name = ?, name = ? WHERE id = ?",
    [firstName, lastName, name, userId],
  );
}

export async function updateOwnPasswordHash(userId: number, passwordHash: string): Promise<void> {
  await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, userId]);
}

export async function revokeOtherSessions(userId: number, keepSessionId: number): Promise<void> {
  await db.execute(
    `UPDATE user_sessions
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND id <> ?
       AND revoked_at IS NULL`,
    [userId, keepSessionId],
  );
}
//รีเซ็ทรหัสผ่านแบบไม่ตรวจสอบตัวตน (ใช้เพื่อการทดสอบเท่านั้น — ต้องลบก่อนขึ้น production)
export async function revokeAllSessions(userId: number): Promise<void> {
  await db.execute(
    `UPDATE user_sessions
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND revoked_at IS NULL`,
    [userId],
  );
}
//-------------------------------
