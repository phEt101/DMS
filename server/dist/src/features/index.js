import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { authRouter } from "./auth/routes/auth.routes.js";
import { saleActivityRouter } from "./sale_activity/routes.js";
import { carBookingRouter } from "./car_booking/routes.js";
import { activityRouter } from "./settings/activity/routes/activity.routes.js";
import { sessionsRouter } from "./settings/sessions/routes/sessions.routes.js";
import { dashboardRouter } from "./dashboard/routes/dashboard.routes.js";
import { projectsRouter } from "./projects/routes/projects.routes.js";
import { projectTypesRouter } from "./projects/routes/project-types.routes.js";
import { healthRouter } from "./health/routes/health.routes.js";
import { reportsRouter } from "./reports/routes/reports.routes.js";
import { rolesRouter } from "./settings/access/roles/routes/roles.routes.js";
import { usersRouter } from "./settings/users/routes/users.routes.js";
import { userAccessRouter } from "./settings/users/routes/user-access.routes.js";
import { avatarsRouter, avatarUserRouter } from "./settings/users/routes/avatar.routes.js";
import { departmentsRouter } from "./settings/access/departments/routes/departments.routes.js";
import { companiesRouter } from "./settings/access/companies/routes/companies.routes.js";
import { permissionsRouter } from "./settings/access/permissions/routes/permissions.routes.js";
import { modulesRouter } from "./settings/access/modules/routes/modules.routes.js";
import { postalCodesRouter } from "./postal-codes/routes/postal-codes.routes.js";
import { surveysRouter } from "./projects/survey/routes/surveys.routes.js";
import { employeeRequestsRouter } from "./employee requests/routes/employee-requests.routes.js";
import { payslipsRouter } from "./payslips/routes/payslips.routes.js";
import { announcementsRouter } from "./announcements/routes/announcements.routes.js";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth } from "./auth/middleware/require-auth.middleware.js";
import { emailApprovalRouter } from './email/routes/email-approval.routes.js';
import { notificationRealtimeRouter } from "./realtime/notification.routes.js";
import { lineRouter } from './line/routes/line.routes.js';
export const apiRouter = Router();
apiRouter.use("/health", healthRouter);
// โลโก้บริษัท (public — ไม่ต้องล็อกอิน เพราะต้องแสดงใน sidebar/login ได้ทันที)
const packagedBrandingDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../database/files/Logo");
const sourceBrandingDir = path.resolve(process.cwd(), "database/files/Logo");
const brandingDir = fs.existsSync(packagedBrandingDir) ? packagedBrandingDir : sourceBrandingDir;
apiRouter.get("/branding/:file", (req, res) => {
    const name = path.basename(String(req.params.file));
    if (!/^[A-Za-z0-9._-]+\.(svg|png|jpg|jpeg|webp)$/i.test(name))
        return res.status(400).json({ error: "invalid file" });
    const resolved = path.resolve(brandingDir, name);
    if (!resolved.startsWith(brandingDir + path.sep) || !fs.existsSync(resolved))
        return res.status(404).json({ error: "not found" });
    const mime = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
    res.setHeader("Content-Type", mime[path.extname(resolved).toLowerCase()] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.sendFile(resolved);
});
apiRouter.use("/auth", authRouter);
// One-time email approvals use bearer tokens in POST bodies and do not require a DMS session.
apiRouter.use('/email-approval', emailApprovalRouter);
// LINE webhook is public to LINE, but every request is authenticated by its
// X-Line-Signature header inside the route. It must stay before requireAuth.
apiRouter.use('/line', lineRouter);
apiRouter.use(asyncHandler(requireAuth));
apiRouter.use("/realtime", notificationRealtimeRouter);
// Keep the legacy endpoint as an alias so existing clients continue to work.
apiRouter.use('/sale-activity', saleActivityRouter);
apiRouter.use('/sele-activity', saleActivityRouter);
apiRouter.use('/car-bookings', carBookingRouter);
apiRouter.use("/project-types", projectTypesRouter);
apiRouter.use("/postal-codes", postalCodesRouter);
apiRouter.use("/surveys", surveysRouter);
apiRouter.use("/employee-requests", employeeRequestsRouter);
apiRouter.use("/payslips", payslipsRouter);
apiRouter.use("/announcements", announcementsRouter);
apiRouter.use("/projects", projectsRouter);
apiRouter.use("/users", userAccessRouter);
apiRouter.use("/users", usersRouter);
apiRouter.use("/users", avatarUserRouter);
apiRouter.use("/avatars", avatarsRouter);
apiRouter.use("/roles", rolesRouter);
apiRouter.use("/departments", departmentsRouter);
apiRouter.use("/companies", companiesRouter);
apiRouter.use("/permissions/modules", modulesRouter);
apiRouter.use("/permissions", permissionsRouter);
apiRouter.use("/activity", activityRouter);
apiRouter.use("/sessions", sessionsRouter);
apiRouter.use("/dashboard", dashboardRouter);
apiRouter.use("/reports", reportsRouter);
//# sourceMappingURL=index.js.map