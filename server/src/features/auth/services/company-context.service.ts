import { httpError } from "../../../middleware/errors.js";
import * as authRepository from "../repositories/auth.repository.js";

export interface CompanyContextIdentity {
  userId: number;
  legacyCompanyId: number;
  legacyCompanyName: string;
  legacyCompanyLogoUrl: string | null;
  legacyDepartmentId: number | null;
  legacyDepartmentName: string | null;
  legacyRoleId: number;
  legacyRoleName: string;
}

export interface CompanyContext {
  isSystemAdmin: boolean;
  companyUserId: number | null;
  companyContextType: "membership" | "assignment" | "system";
  availableCompanies: Array<{ id: number; name: string; logoUrl: string | null }>;
  company: { id: number; name: string; logoUrl: string | null };
  department: string | null;
  departmentModules: string[];
  enabledCompanyModules: string[];
  role: { id: number; name: string };
  permissions: Array<{
    id: number;
    name: string;
    module: string;
    moduleIconName: string | null;
    moduleSortOrder: number;
  }>;
}

/**
 * Single source of truth for "which company is the user acting in, and what may they do there".
 * `strict` = per-request mode: the company must be active and the user needs a membership,
 * a cross-company assignment, or system-admin. Non-strict = login mode: legacy user columns
 * are used as fallback so legacy-only accounts can still sign in (their next API call will
 * still be rejected by strict mode).
 */
export async function resolveCompanyContext(
  identity: CompanyContextIdentity,
  options: { requestedCompanyId: number; strict: boolean },
): Promise<CompanyContext> {
  const { requestedCompanyId, strict } = options;
  const isSystemAdmin = await authRepository.isSystemAdmin(identity.userId);

  let selectedCompany: CompanyContext["company"] | null = null;
  if (strict) {
    const company = await authRepository.findActiveCompanyById(requestedCompanyId);
    if (!company) throw httpError(403, "Company is inactive or unavailable");
    selectedCompany = { id: Number(company.id), name: company.name, logoUrl: company.logoUrl };
  }

  const memberships = await authRepository.findCompanyMemberships(identity.userId);
  const membership = memberships.find((item) => Number(item.companyId) === requestedCompanyId) ?? null;
  const assignment = membership || isSystemAdmin
    ? null
    : await authRepository.findActiveCrossCompanyAccess(identity.userId, requestedCompanyId);
  if (strict && !membership && !isSystemAdmin && !assignment) {
    throw httpError(403, "Active membership or assignment required");
  }

  const permissions = membership
    ? await authRepository.findCompanyPermissions(Number(membership.companyUserId))
    : assignment
      ? assignment.permissions
      : await authRepository.findEffectivePermissionsByUserId(identity.legacyRoleId, identity.userId);

  const departmentModules = membership
    ? await authRepository.findCompanyModuleNames(Number(membership.companyUserId), membership.departmentId)
    : assignment
      ? assignment.modules
      : await authRepository.findEffectiveModuleNames(identity.legacyDepartmentId, identity.userId);

  const [enabledCompanyModules, scopedCompanies] = await Promise.all([
    authRepository.findEnabledCompanyModuleNames(requestedCompanyId),
    isSystemAdmin ? authRepository.findAllActiveCompanies() : authRepository.findAssignedCompanies(identity.userId),
  ]);

  const availableCompanies = isSystemAdmin
    ? scopedCompanies.map((item) => ({ id: Number(item.id), name: item.name, logoUrl: item.logoUrl }))
    : [
      ...memberships.map((item) => ({
        id: Number(item.companyId), name: item.companyName, logoUrl: item.companyLogoUrl,
      })),
      ...scopedCompanies
        .filter((item) => !memberships.some((membershipItem) => Number(membershipItem.companyId) === Number(item.id)))
        .map((item) => ({ id: Number(item.id), name: item.name, logoUrl: item.logoUrl })),
    ];

  return {
    isSystemAdmin,
    companyUserId: membership ? Number(membership.companyUserId) : null,
    companyContextType: membership ? "membership" : isSystemAdmin ? "system" : assignment ? "assignment" : "membership",
    availableCompanies,
    company: selectedCompany ?? (membership
      ? { id: Number(membership.companyId), name: membership.companyName, logoUrl: membership.companyLogoUrl }
      : { id: identity.legacyCompanyId, name: identity.legacyCompanyName, logoUrl: identity.legacyCompanyLogoUrl }),
    department: membership ? membership.departmentName : assignment ? null : identity.legacyDepartmentName,
    departmentModules,
    enabledCompanyModules,
    role: membership
      ? {
        id: membership.roleIds ? Number(membership.roleIds.split(",")[0]) : identity.legacyRoleId,
        name: membership.roleNames?.split(",")[0] ?? identity.legacyRoleName,
      }
      : assignment
        ? { id: 0, name: "delegated" }
        : { id: identity.legacyRoleId, name: identity.legacyRoleName },
    permissions,
  };
}
