import { httpError } from '../../../middleware/errors.js';
export function requireAnyDepartmentModule(...moduleNames) {
    const allowedModules = new Set(moduleNames);
    return (req, _res, next) => {
        if (!req.user)
            throw httpError(401, 'Authentication required');
        if (req.user.isSystemAdmin)
            return next();
        const allowed = req.user.departmentModules.some((moduleName) => allowedModules.has(moduleName));
        if (!allowed)
            throw httpError(403, 'ไม่มีสิทธิ์เข้าถึงโมดูลนี้');
        next();
    };
}
export function requireDepartmentModule(moduleName) {
    return requireAnyDepartmentModule(moduleName);
}
export function requireAdminRole() {
    return (req, _res, next) => {
        if (!req.user)
            throw httpError(401, 'Authentication required');
        if (!req.user.isSystemAdmin)
            throw httpError(403, 'ไม่มีสิทธิ์เข้าถึงโมดูลนี้');
        next();
    };
}
export function requirePermission(permissionName) {
    return (req, _res, next) => {
        if (!req.user)
            throw httpError(401, 'Authentication required');
        const allowed = req.user.permissions.some((permission) => permission.name === permissionName);
        if (!allowed)
            throw httpError(403, 'ไม่มีสิทธิ์ดำเนินการนี้');
        next();
    };
}
//# sourceMappingURL=require-authorization.middleware.js.map