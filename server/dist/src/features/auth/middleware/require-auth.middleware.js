import { httpError } from "../../../middleware/errors.js";
import * as authRepository from "../repositories/auth.repository.js";
import { avatarUrlOf } from "../../settings/users/middleware/avatar-upload.middleware.js";
import { hashSessionToken, SESSION_COOKIE_NAME, } from "../services/auth.service.js";
import { resolveCompanyContext } from "../services/company-context.service.js";
const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000;
export const requireAuth = async (req, _res, next) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw httpError(401, "Authentication required");
    }
    const tokenHash = hashSessionToken(token);
    const session = await authRepository.findSessionByTokenHash(tokenHash);
    const isAuthenticated = session !== null &&
        Boolean(session.userIsActive) &&
        Boolean(session.roleIsActive);
    if (!isAuthenticated || session === null) {
        throw httpError(401, "Invalid or expired session");
    }
    const managementCompanyHeader = req.get("X-Management-Company-Id");
    const managementCompanyQuery = req.query.__companyContext;
    const requestedCompanyId = managementCompanyHeader !== undefined
        ? Number(managementCompanyHeader)
        : managementCompanyQuery !== undefined ? Number(managementCompanyQuery) : session.companyId;
    if (!Number.isSafeInteger(requestedCompanyId) || requestedCompanyId < 1)
        throw httpError(400, "Invalid company context");
    const context = await resolveCompanyContext({
        userId: Number(session.userId),
        legacyCompanyId: Number(session.companyId),
        legacyCompanyName: session.companyName,
        legacyCompanyLogoUrl: session.companyLogoUrl,
        legacyDepartmentId: session.departmentId === null ? null : Number(session.departmentId),
        legacyDepartmentName: session.departmentName,
        legacyRoleId: Number(session.roleId),
        legacyRoleName: session.roleName,
    }, { requestedCompanyId, strict: true });
    const requiredModules = modulesForPath(req.path, req.method, req.query.awaiting === 'me');
    if (requiredModules?.length && !requiredModules.includes('modules')) {
        const sharedDocumentDetail = /^\/employee-requests\/\d+(?:\/(?:medical-certificate|supporting-documents))?$/.test(req.path);
        const isAdminSettingsRoute = context.isSystemAdmin && ['/companies', '/departments', '/roles', '/permissions', '/permissions/modules'].some((prefix) => req.path.startsWith(prefix));
        const companyModulesToCheck = sharedDocumentDetail ? ['documents', 'documents_pending'] : requiredModules;
        const companyModuleEnabled = (await Promise.all(companyModulesToCheck.map((name) => authRepository.isCompanyModuleEnabled(requestedCompanyId, name)))).some(Boolean);
        if (!isAdminSettingsRoute && !context.isSystemAdmin && !companyModuleEnabled) {
            throw httpError(403, "This module is disabled for the selected company");
        }
        const hasDocumentAccess = context.departmentModules.includes('documents') || context.departmentModules.includes('documents_pending');
        const departmentModuleAllowed = requiredModules.some((name) => context.departmentModules.includes(name));
        if (!context.isSystemAdmin && !(sharedDocumentDetail ? hasDocumentAccess : departmentModuleAllowed)) {
            throw httpError(403, "Module access is not assigned for this company");
        }
    }
    req.user = {
        id: session.userId,
        email: session.email,
        name: session.name,
        avatarUrl: avatarUrlOf(session.avatarPath),
        ...context,
    };
    req.sessionId = session.sessionId;
    req.sessionExpiresAt = session.expiresAt;
    const shouldUpdateLastUsed = session.lastUsedAt === null ||
        Date.now() - session.lastUsedAt.getTime() >=
            LAST_USED_UPDATE_INTERVAL_MS;
    if (shouldUpdateLastUsed) {
        await authRepository.updateSessionLastUsed(session.sessionId);
    }
    next();
};
function modulesForPath(path, method, awaitingMe = false) {
    if (path.startsWith("/employee-requests")) {
        if (path.includes("/summary"))
            return ["dashboard"];
        if (path.includes("/flow-rules"))
            return ["documents_flow_rules"];
        if (path.includes("/policy-years"))
            return method === 'GET'
                ? ["documents", "documents_pending", "documents_ledger", "documents_employees", "documents_calendar", "documents_policy"]
                : ["documents_policy"];
        if (path.includes("/policy"))
            return method === 'GET'
                ? ["documents", "documents_pending", "documents_ledger", "documents_employees", "documents_calendar", "documents_policy"]
                : ["documents_policy"];
        if (path.includes("/notifications"))
            return ["documents_notifications"];
        if (path.includes("/badges"))
            return ["documents_notifications", "documents", "documents_pending", "documents_ledger", "documents_employees", "documents_policy", "documents_flow_rules"];
        if (path.includes("/people"))
            return ["documents_employees", "documents_ledger"];
        if (path.includes("/signature/me"))
            return ["documents", "documents_pending"];
        if (/\/(approve|reject)(\/|$)/.test(path))
            return ["documents_pending"];
        if (path === "/employee-requests" || path === "/employee-requests/")
            return [awaitingMe ? "documents_pending" : "documents"];
        if (path.includes("/outing-report"))
            return ["report"];
        return ["documents"];
    }
    if (path.startsWith("/payslips")) {
        // การแจ้งเตือนใบรับรองภาษีของตัวเอง — ใช้โมดูลแจ้งเตือน ไม่บังคับโมดูลสลิปเงินเดือน
        if (path.startsWith("/payslips/tax-certificates/notifications"))
            return ["documents_notifications"];
        return ["documents_payslips"];
    }
    if (path.startsWith("/car-bookings")) {
        const all = ["car_booking_calendar", "car_booking_projects", "car_booking_hr_check", "car_booking_report", "car_booking_vehicles"];
        if (path.includes("/hr/"))
            return ["car_booking_hr_check"];
        if (path.startsWith("/car-bookings/projects"))
            return method === "GET" ? all : ["car_booking_projects"];
        if (path.startsWith("/car-bookings/vehicles"))
            return method === "GET" ? all : ["car_booking_vehicles"];
        return all;
    }
    if (path.startsWith("/announcements"))
        return ["announcements"];
    if (path.startsWith("/surveys"))
        return ["survey"];
    if (path.startsWith("/projects/cm"))
        return ["projects_cm"];
    if (path.startsWith("/projects") || path.startsWith("/project-types"))
        return ["projects"];
    if (path.startsWith("/reports"))
        return ["report"];
    if (path.startsWith("/dashboard"))
        return ["dashboard"];
    if (path.startsWith("/users")) {
        if (/\/(?:access|memberships)(?:\/|$)/.test(path) || /\/(?:directory|system-admins)(?:\/|$)/.test(path))
            return ["users"];
        return ["users", "documents_employees"];
    }
    if (path.startsWith("/departments"))
        return method === 'GET' ? ["departments", "users", "documents_employees"] : ["departments"];
    if (path.startsWith("/roles"))
        return ["roles"];
    if (path.startsWith("/companies"))
        return ["companies"];
    if (path.startsWith("/permissions/modules"))
        return ["modules"];
    if (path.startsWith("/permissions"))
        return ["permissions"];
    return null;
}
//# sourceMappingURL=require-auth.middleware.js.map