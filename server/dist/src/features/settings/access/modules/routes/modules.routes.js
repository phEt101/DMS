import { Router } from 'express';
import { asyncHandler } from '../../../../../middleware/errors.js';
import { requireAdminRole, requireAnyDepartmentModule, requireDepartmentModule, requirePermission } from '../../../../auth/middleware/require-authorization.middleware.js';
import * as controller from '../controllers/modules.controller.js';
export const modulesRouter = Router();
modulesRouter.get("/icons", asyncHandler(controller.iconIndex));
modulesRouter.get("/companies/:companyId", requireAdminRole(), asyncHandler(controller.companyIndex));
modulesRouter.put("/companies/:companyId/:moduleId", requireAdminRole(), asyncHandler(controller.updateCompanyModule));
modulesRouter.get("/", requireAnyDepartmentModule("modules", "permissions", "departments"), asyncHandler(controller.index));
modulesRouter.post("/", requireDepartmentModule("modules"), requirePermission("เพิ่มโมดูล"), asyncHandler(controller.store));
modulesRouter.put("/order", requireDepartmentModule("modules"), requirePermission("แก้ไขโมดูล"), asyncHandler(controller.reorder));
modulesRouter.patch("/:id", requireDepartmentModule("modules"), requirePermission("แก้ไขโมดูล"), asyncHandler(controller.patch));
modulesRouter.delete("/:id", requireDepartmentModule("modules"), requirePermission("ลบโมดูล"), asyncHandler(controller.destroy));
//# sourceMappingURL=modules.routes.js.map