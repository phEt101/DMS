import { Router } from "express";
import { asyncHandler } from "../../../../middleware/errors.js";
import { requireDepartmentModule } from "../../../auth/middleware/require-authorization.middleware.js";
import * as controller from "../controllers/user-access.controller.js";
// สิทธิ์รายบุคคล — mount ที่ /users/:id/access (ผ่าน usersRouter)
export const userAccessRouter = Router();
// This router is mounted before usersRouter at the same `/users` prefix.
// Scope the users-module guard to access-management endpoints so it does not
// reject employee-list requests that are authorized by documents_employees.
userAccessRouter.get("/:id/access", requireDepartmentModule("users"), asyncHandler(controller.showAccess));
userAccessRouter.put("/:id/access", requireDepartmentModule("users"), asyncHandler(controller.updateAccess));
//# sourceMappingURL=user-access.routes.js.map