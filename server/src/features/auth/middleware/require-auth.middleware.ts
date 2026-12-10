import type { RequestHandler } from "express";

import { httpError } from "../../../middleware/errors.js";
import * as authRepository from "../repositories/auth.repository.js";
import { avatarUrlOf } from "../../settings/users/middleware/avatar-upload.middleware.js";
import {
  hashSessionToken,
  SESSION_COOKIE_NAME,
} from "../services/auth.service.js";

const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export const requireAuth: RequestHandler = async (
  req,
  _res,
  next,
) => {
  const token: unknown =
    req.cookies?.[SESSION_COOKIE_NAME];

  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  ) {
    throw httpError(401, "Authentication required");
  }

  const tokenHash = hashSessionToken(token);

  const session =
    await authRepository.findSessionByTokenHash(tokenHash);

  const isAuthenticated =
    session !== null &&
    Boolean(session.userIsActive) &&
    Boolean(session.roleIsActive);

  if (!isAuthenticated) {
    throw httpError(401, "Invalid or expired session");
  }

  const systemAdmin = await authRepository.isSystemAdmin(session.userId);
  const managementCompanyHeader = req.get("X-Management-Company-Id");
  const managementCompanyQuery = req.query.__companyContext;
  const requestedCompanyId = managementCompanyHeader !== undefined
    ? Number(managementCompanyHeader)
    : managementCompanyQuery !== undefined ? Number(managementCompanyQuery) : session.companyId;
  if (!Number.isSafeInteger(requestedCompanyId) || requestedCompanyId < 1) throw httpError(400, "Invalid company context");
  const selectedCompany = await authRepository.findActiveCompanyById(requestedCompanyId);
  if (!selectedCompany) throw httpError(403, "Company is inactive or unavailable");

  const memberships = await authRepository.findCompanyMemberships(session.userId);
  const membership = memberships.find((item) => Number(item.companyId) === requestedCompanyId) ?? null;
  const assignment = membership || systemAdmin
    ? null
    : await authRepository.findActiveCrossCompanyAccess(session.userId, requestedCompanyId);
  if (!membership && !systemAdmin && !assignment) throw httpError(403, "Active membership or assignment required");

  const permissions = membership
    ? await authRepository.findCompanyPermissions(Number(membership.companyUserId))
    : systemAdmin
      ? await authRepository.findEffectivePermissionsByUserId(session.roleId, session.userId)
      : assignment!.permissions;
  const departmentModules = membership
    ? await authRepository.findCompanyModuleNames(Number(membership.companyUserId), membership.departmentId)
    : systemAdmin
      ? await authRepository.findEffectiveModuleNames(session.departmentId, session.userId)
      : assignment!.modules;
  const enabledCompanyModules = await authRepository.findEnabledCompanyModuleNames(requestedCompanyId);

  const requiredModules = modulesForPath(req.path, req.method, req.query.awaiting === 'me');
  if (requiredModules?.length && !requiredModules.includes('modules')) {
    const sharedDocumentDetail = /^\/employee-requests\/\d+(?:\/(?:medical-certificate|supporting-documents))?$/.test(req.path)
    const isAdminSettingsRoute = systemAdmin && ['/companies', '/departments', '/roles', '/permissions', '/permissions/modules'].some((prefix) => req.path.startsWith(prefix));
    const companyModulesToCheck = sharedDocumentDetail ? ['documents', 'documents_pending'] : requiredModules
    const companyModuleEnabled = (await Promise.all(companyModulesToCheck.map((name) => authRepository.isCompanyModuleEnabled(requestedCompanyId, name)))).some(Boolean)
    if (!isAdminSettingsRoute && !companyModuleEnabled) {
      throw httpError(403, "This module is disabled for the selected company");
    }
    const hasDocumentAccess = departmentModules.includes('documents') || departmentModules.includes('documents_pending')
    const departmentModuleAllowed = requiredModules.some((name) => departmentModules.includes(name))
    if (!systemAdmin && !(sharedDocumentDetail ? hasDocumentAccess : departmentModuleAllowed)) {
      throw httpError(403, "Module access is not assigned for this company");
    }
  }

  const assignedCompanies = systemAdmin ? await authRepository.findAllActiveCompanies() : await authRepository.findAssignedCompanies(session.userId);
  const availableCompanies = systemAdmin
    ? assignedCompanies.map((company) => ({ id: Number(company.id), name: company.name, logoUrl: company.logoUrl }))
    : [
      ...memberships.map((company) => ({ id: Number(company.companyId), name: company.companyName, logoUrl: company.companyLogoUrl })),
      ...assignedCompanies
        .filter((company) => !memberships.some((item) => Number(item.companyId) === Number(company.id)))
        .map((company) => ({ id: Number(company.id), name: company.name, logoUrl: company.logoUrl })),
    ];

  req.user = {
    id: session.userId,
    email: session.email,
    name: session.name,
    avatarUrl: avatarUrlOf(session.avatarPath),
    isSystemAdmin: systemAdmin,
    companyUserId: membership ? Number(membership.companyUserId) : null,
    companyContextType: membership ? "membership" : systemAdmin ? "system" : "assignment",
    availableCompanies,
    company: { id: selectedCompany.id, name: selectedCompany.name, logoUrl: selectedCompany.logoUrl },
    department: membership?.departmentName ?? (systemAdmin ? session.departmentName : null),
    departmentModules,
    enabledCompanyModules,
    role: {
      id: membership?.roleIds ? Number(membership.roleIds.split(",")[0]) : systemAdmin ? session.roleId : 0,
      name: membership?.roleNames?.split(",")[0] ?? (systemAdmin ? session.roleName : "delegated"),
    },
    permissions,
  };

  req.sessionId = session.sessionId;

  const shouldUpdateLastUsed =
    session.lastUsedAt === null ||
    Date.now() - session.lastUsedAt.getTime() >=
      LAST_USED_UPDATE_INTERVAL_MS;

  if (shouldUpdateLastUsed) {
    await authRepository.updateSessionLastUsed(
      session.sessionId,
    );
  }

  next();
};

function modulesForPath(path: string, method: string, awaitingMe = false): string[] | null {
  if (path.startsWith("/employee-requests")) {
    if (path.includes("/summary")) return ["dashboard"];
    if (path.includes("/flow-rules")) return ["documents_flow_rules"];
    if (path.includes("/policy-years")) return method === 'GET'
      ? ["documents", "documents_pending", "documents_ledger", "documents_employees", "documents_calendar", "documents_policy"]
      : ["documents_policy"];
    if (path.includes("/policy")) return method === 'GET'
      ? ["documents", "documents_pending", "documents_ledger", "documents_employees", "documents_calendar", "documents_policy"]
      : ["documents_policy"];
    if (path.includes("/notifications")) return ["documents_notifications"];
    if (path.includes("/badges")) return ["documents_notifications", "documents", "documents_pending", "documents_ledger", "documents_employees", "documents_policy", "documents_flow_rules"];
    if (path.includes("/people")) return ["documents_employees", "documents_ledger"];
    if (path.includes("/signature/me")) return ["documents", "documents_pending"];
    if (/\/(approve|reject)(\/|$)/.test(path)) return ["documents_pending"];
    if (path === "/employee-requests" || path === "/employee-requests/") return [awaitingMe ? "documents_pending" : "documents"];
    if (path.includes("/outing-report")) return ["report"];
    return ["documents"];
  }
  if (path.startsWith("/payslips")) return ["documents_payslips"];
  if (path.startsWith("/announcements")) return ["announcements"];
  if (path.startsWith("/surveys")) return ["survey"];
  if (path.startsWith("/projects/cm")) return ["projects_cm"];
  if (path.startsWith("/projects") || path.startsWith("/project-types")) return ["projects"];
  if (path.startsWith("/reports")) return ["report"];
  if (path.startsWith("/dashboard")) return ["dashboard"];
  if (path.startsWith("/users")) {
    if (/\/(?:access|memberships)(?:\/|$)/.test(path) || /\/(?:directory|system-admins)(?:\/|$)/.test(path)) return ["users"];
    return ["users", "documents_employees"];
  }
  if (path.startsWith("/departments")) return method === 'GET' ? ["departments", "users", "documents_employees"] : ["departments"];
  if (path.startsWith("/roles")) return ["roles"];
  if (path.startsWith("/companies")) return ["companies"];
  if (path.startsWith("/permissions/modules")) return ["modules"];
  if (path.startsWith("/permissions")) return ["permissions"];
  return null;
}
