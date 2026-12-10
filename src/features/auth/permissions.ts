import type { AuthUser } from "./types/auth.types";

export function canViewModule(user: AuthUser, module: string): boolean {
  const isAdmin = Boolean(user.isSystemAdmin);
  const enabled = new Set(user.enabledCompanyModules ?? []);
  const companyHasModule = (name: string) => user.enabledCompanyModules === undefined || enabled.has(name);
  if (isAdmin) {
    if (module === 'modules' || module === 'companies' || module === 'departments' || module === 'roles' || module === 'permissions' || module === 'users' || module === 'activity_logs') return true;
    if (module === 'documents') return [...enabled].some((name) => name.startsWith('documents_'));
    if (module === 'projects') return ['projects', 'projects_cm', 'survey'].some(companyHasModule);
    return companyHasModule(module);
  }
  if (module === "activity_logs") return false;
  if (module === "projects") return user.departmentModules.some((key) => ["projects", "projects_cm", "survey"].includes(key));
  if (module === "documents") return user.departmentModules.some((key) => key.startsWith("documents_") || key === "report");
  if (module === "reports") return user.departmentModules.includes("report");
  return user.departmentModules.includes(module);
}

export function canViewAllDocumentPages(user: AuthUser): boolean {
  return Boolean(user.isSystemAdmin);
}

export function canViewDepartmentModule(user: AuthUser, module: string): boolean {
  const companyEnabled = user.enabledCompanyModules === undefined || user.enabledCompanyModules.includes(module);
  if (!companyEnabled) return false;
  return Boolean(user.isSystemAdmin) || (module !== "activity_logs" && user.departmentModules.includes(module));
}

export function hasPermission(user: AuthUser, permissionName: string): boolean {
  return user.permissions.some((permission) => permission.name === permissionName);
}

export function hasAnyPermission(user: AuthUser, ...permissionNames: string[]): boolean {
  return permissionNames.some((permissionName) => hasPermission(user, permissionName));
}
