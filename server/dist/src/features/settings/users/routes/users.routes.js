import { Router } from "express";
import { asyncHandler, httpError } from "../../../../middleware/errors.js";
import { requireAdminRole, requireAnyDepartmentModule } from "../../../auth/middleware/require-authorization.middleware.js";
import { destroy, index, employeeRoles, memberships, availableUsers, addMembership, patchMembership, systemAdminDirectory, updateSystemAdmin, patch, show, store, } from "../controllers/users.controller.js";
// เขียนข้อมูลพนักงาน: หน้าจอ users ใช้สิทธิ์เดิม ส่วนหน้าจอเอกสารใช้สิทธิ์แยกตามการกระทำ
function requireEmployeeWrite(permissionName, documentPermissionName = permissionName) {
    return (req, _res, next) => {
        const user = req.user;
        if (!user)
            throw httpError(401, "Authentication required");
        if (user.isSystemAdmin)
            return next();
        const hasPermission = (name) => user.permissions.some((permission) => permission.name === name);
        if (user.departmentModules.includes("documents_employees") && hasPermission(documentPermissionName))
            return next();
        if (user.departmentModules.includes("users") && hasPermission(permissionName))
            return next();
        throw httpError(403, "ไม่มีสิทธิ์ดำเนินการนี้");
    };
}
export const usersRouter = Router();
// ดูรายการ/รายละเอียด: แผนกที่เข้าถึงโมดูล users หรือ documents_employees (HR Div.)
usersRouter.use(requireAnyDepartmentModule("users", "documents_employees"));
usersRouter.get("/system-admins", requireAdminRole(), asyncHandler(systemAdminDirectory));
usersRouter.put("/system-admins/:id", requireAdminRole(), asyncHandler(updateSystemAdmin));
usersRouter.get("/directory", requireAdminRole(), asyncHandler(availableUsers));
usersRouter.get("/employee-roles", asyncHandler(employeeRoles));
usersRouter.get("/:id/memberships", asyncHandler(memberships));
usersRouter.post("/:id/memberships", requireAdminRole(), asyncHandler(addMembership));
usersRouter.patch("/:id/memberships/:membershipId", requireAdminRole(), asyncHandler(patchMembership));
usersRouter.get("/", asyncHandler(index));
usersRouter.get("/:id", asyncHandler(show));
usersRouter.post("/", requireEmployeeWrite("สร้างผู้ใช้งาน", "เพิ่มข้อมูลพนักงาน"), asyncHandler(store));
usersRouter.patch("/:id", requireEmployeeWrite("แก้ไขผู้ใช้งาน", "แก้ไขข้อมูลพนักงาน"), asyncHandler(patch));
usersRouter.delete("/:id", requireEmployeeWrite("ลบผู้ใช้งาน"), asyncHandler(destroy));
//# sourceMappingURL=users.routes.js.map