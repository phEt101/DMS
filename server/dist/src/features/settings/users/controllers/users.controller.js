import bcrypt from "bcryptjs";
import * as users from "../repositories/users.repository.js";
import { httpError } from "../../../../middleware/errors.js";
import { logActivity } from "../../activity/repositories/activity.repository.js";
import * as membershipRepository from "../repositories/memberships.repository.js";
function collectChanges(current, input) {
    if (!current)
        return [];
    const changes = [];
    const fields = ["firstName", "lastName", "email", "role", "department", "companyId", "phone", "avatarPath", "isActive", "employeeCode", "employmentStartDate", "appointedDate", "sickLeaveDays", "personalLeaveDays", "vacationLeaveDays", "otherLeaveDays", "emailNotificationsEnabled"];
    for (const field of fields) {
        if (!Object.hasOwn(input, field))
            continue;
        const from = field === "isActive" ? Boolean(current[field]) : current[field];
        const to = field === "isActive" ? Boolean(input[field]) : input[field] ?? null;
        if (from !== to)
            changes.push({ field, from, to });
    }
    if (input.password)
        changes.push({ field: "password", changed: true });
    return changes;
}
function positiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
    const number = Number.parseInt(String(value ?? ""), 10);
    return Number.isFinite(number) && number > 0
        ? Math.min(number, maximum)
        : fallback;
}
function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function routeParam(value) {
    if (typeof value !== "string")
        throw httpError(400, "Invalid route parameter");
    return value;
}
function optionalText(input, key, maximum) {
    if (!Object.hasOwn(input, key))
        return undefined;
    if (input[key] === null || input[key] === "")
        return null;
    if (typeof input[key] !== "string")
        throw httpError(400, `${key} must be a string`);
    const value = input[key].trim();
    if (value.length > maximum)
        throw httpError(400, `${key} is too long`);
    return value || null;
}
function optionalDate(input, key) {
    if (!Object.hasOwn(input, key))
        return undefined;
    const value = input[key];
    if (value === null || value === "")
        return null;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        throw httpError(400, `${key} must be an ISO date`);
    return value;
}
function optionalNonNegativeNumber(input, key) {
    if (!Object.hasOwn(input, key))
        return undefined;
    const value = input[key];
    if (value === null || value === "")
        return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || number > 99999)
        throw httpError(400, `${key} must be a non-negative number`);
    return number;
}
function validate(input, { partial = false } = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw httpError(400, "Request body must be an object");
    const body = input;
    const output = {};
    if (!partial || Object.hasOwn(body, "email")) {
        output.email = normalizeEmail(body.email);
        if (!/^[^\s]+@[^\s]+$/.test(output.email) || !output.email.includes("."))
            throw httpError(400, "Valid email is required");
    }
    for (const field of ["firstName", "lastName"]) {
        if (!partial || Object.hasOwn(body, field)) {
            const value = typeof body[field] === "string" ? body[field].trim() : "";
            if (!value)
                throw httpError(400, `${field} is required`);
            if (value.length > 150)
                throw httpError(400, `${field} is too long`);
            output[field] = value;
        }
    }
    if (!partial || Object.hasOwn(body, "companyId")) {
        const companyId = Number(body.companyId);
        if (!Number.isSafeInteger(companyId) || companyId < 1)
            throw httpError(400, "Valid company is required");
        output.companyId = companyId;
    }
    if (!partial || Object.hasOwn(body, "role")) {
        const role = typeof body.role === "string" ? body.role.trim() : "";
        if (!role || role.length > 100)
            throw httpError(400, "Invalid role");
        if (role.toLowerCase() === 'admin')
            throw httpError(400, 'Manage System Admin access separately');
        output.role = role;
    }
    if (!partial || Object.hasOwn(body, "isActive")) {
        if (Object.hasOwn(body, "isActive") && typeof body.isActive !== "boolean")
            throw httpError(400, "isActive must be a boolean");
        output.isActive = body.isActive ?? true;
    }
    const department = optionalText(body, "department", 100);
    const phone = optionalText(body, "phone", 30);
    const avatarPath = optionalText(body, "avatarPath", 255);
    const employeeCode = optionalText(body, "employeeCode", 50);
    if (department !== undefined)
        output.department = department;
    if (phone !== undefined)
        output.phone = phone;
    if (avatarPath !== undefined)
        output.avatarPath = avatarPath;
    if (employeeCode !== undefined)
        output.employeeCode = employeeCode;
    for (const field of ["employmentStartDate", "appointedDate"]) {
        const value = optionalDate(body, field);
        if (value !== undefined)
            output[field] = value;
    }
    for (const field of ["sickLeaveDays", "personalLeaveDays", "vacationLeaveDays", "otherLeaveDays"]) {
        const value = optionalNonNegativeNumber(body, field);
        if (value !== undefined)
            output[field] = value;
    }
    if (Object.hasOwn(body, "emailNotificationsEnabled")) {
        if (typeof body.emailNotificationsEnabled !== "boolean" && body.emailNotificationsEnabled !== null)
            throw httpError(400, "emailNotificationsEnabled must be a boolean or null");
        output.emailNotificationsEnabled = body.emailNotificationsEnabled;
    }
    if (!partial || Object.hasOwn(body, "password")) {
        const password = typeof body.password === "string" ? body.password : "";
        if (!partial && password.length < 8)
            throw httpError(400, "Password must be at least 8 characters");
        if (password && password.length < 8)
            throw httpError(400, "Password must be at least 8 characters");
        if (password)
            output.password = password;
    }
    return output;
}
async function ensureUniqueEmail(email, excludeId = null) {
    if (await users.findByEmail(email, excludeId))
        throw httpError(409, "Email is already in use");
}
export const index = async (req, res) => {
    const page = positiveInteger(req.query.page, 1);
    const limit = positiveInteger(req.query.limit, 20, 100);
    const status = req.query.status === "active" || req.query.status === "inactive"
        ? req.query.status
        : "all";
    const optionalId = (value) => {
        if (value === undefined || value === "" || value === "all")
            return undefined;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed < 1)
            throw httpError(400, "Invalid filter id");
        return parsed;
    };
    const result = await users.findAllForCompany(Number(req.user?.company.id), {
        search: typeof req.query.search === "string" ? req.query.search.trim() : "",
        status,
        role: typeof req.query.role === "string" && req.query.role !== "all" ? req.query.role.trim() : "",
        departmentId: optionalId(req.query.departmentId),
        limit,
        offset: (page - 1) * limit,
        includeSystemAdmins: req.query.includeSystemAdmins === '1' && Boolean(req.user?.isSystemAdmin),
    });
    res.json({
        data: result.rows,
        pagination: {
            page,
            limit,
            total: result.total,
            totalPages: Math.ceil(result.total / limit),
        },
    });
};
export const employeeRoles = async (req, res) => {
    res.json({ data: await users.findActiveRolesForCompany(Number(req.user?.company.id)) });
};
export const memberships = async (req, res) => {
    const userId = routeParam(req.params.id);
    const rows = await membershipRepository.findForUser(userId);
    const visible = req.user?.isSystemAdmin
        ? rows
        : rows.filter((row) => Number(row.companyId) === Number(req.user?.company.id));
    res.json({ data: visible });
};
export const availableUsers = async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search.length < 2)
        throw httpError(400, 'Enter at least two characters to search');
    const data = await users.findAvailableForCompany(Number(req.user?.company.id), search);
    res.json({ data });
};
export const systemAdminDirectory = async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const data = await users.findSystemAdminDirectory(search);
    res.json({ data });
};
export const updateSystemAdmin = async (req, res) => {
    const id = routeParam(req.params.id);
    if (typeof req.body?.isSystemAdmin !== 'boolean')
        throw httpError(400, 'isSystemAdmin must be a boolean');
    await users.setSystemAdmin(id, req.body.isSystemAdmin);
    await logActivity({
        userId: req.user?.id, actorCompanyId: req.user?.company.id, targetCompanyId: req.user?.company.id,
        module: 'users', action: req.body.isSystemAdmin ? 'system_admin_granted' : 'system_admin_revoked',
        entityType: 'user', entityId: id, ipAddress: req.ip,
    });
    res.json({ data: { id: Number(id), isSystemAdmin: req.body.isSystemAdmin } });
};
export const addMembership = async (req, res) => {
    const userId = routeParam(req.params.id);
    const body = (req.body ?? {});
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    if (!role)
        throw httpError(400, 'A company role is required');
    const departmentId = body.departmentId == null || body.departmentId === '' ? null : Number(body.departmentId);
    if (departmentId !== null && (!Number.isSafeInteger(departmentId) || departmentId < 1))
        throw httpError(400, 'Invalid department');
    const employeeCode = optionalText(body, 'employeeCode', 50);
    const employmentStartDate = optionalDate(body, 'employmentStartDate');
    const membershipId = await membershipRepository.add(userId, {
        companyId: Number(req.user?.company.id), role, departmentId,
        employeeCode: employeeCode ?? null,
        employmentStartDate: employmentStartDate ?? null,
    });
    await logActivity({
        userId: req.user?.id, actorCompanyId: req.user?.company.id, targetCompanyId: req.user?.company.id,
        module: 'users', action: 'membership_added', entityType: 'company_membership', entityId: membershipId,
        details: { userId: Number(userId), role, departmentId }, ipAddress: req.ip,
    });
    res.status(201).json({ data: { id: membershipId } });
};
export const patchMembership = async (req, res) => {
    const userId = routeParam(req.params.id);
    const membershipId = Number(req.params.membershipId);
    if (!Number.isSafeInteger(membershipId) || membershipId < 1)
        throw httpError(400, 'Invalid membership id');
    const body = (req.body ?? {});
    const input = {};
    if (Object.hasOwn(body, 'role')) {
        if (typeof body.role !== 'string' || !body.role.trim())
            throw httpError(400, 'Invalid role');
        input.role = body.role.trim();
    }
    if (Object.hasOwn(body, 'departmentId')) {
        const id = body.departmentId == null || body.departmentId === '' ? null : Number(body.departmentId);
        if (id !== null && (!Number.isSafeInteger(id) || id < 1))
            throw httpError(400, 'Invalid department');
        input.departmentId = id;
    }
    for (const field of ['employeeCode']) {
        const value = optionalText(body, field, 50);
        if (value !== undefined)
            input[field] = value;
    }
    for (const field of ['employmentStartDate', 'employmentEndDate']) {
        const value = optionalDate(body, field);
        if (value !== undefined)
            input[field] = value;
    }
    if (Object.hasOwn(body, 'status')) {
        if (!['active', 'suspended', 'ended'].includes(String(body.status)))
            throw httpError(400, 'Invalid membership status');
        input.status = body.status;
    }
    const targetCompanyId = await membershipRepository.patch(userId, membershipId, input);
    await logActivity({
        userId: req.user?.id, actorCompanyId: req.user?.company.id, targetCompanyId,
        module: 'users', action: 'membership_updated', entityType: 'company_membership', entityId: membershipId,
        details: { userId: Number(userId), changes: Object.keys(input) }, ipAddress: req.ip,
    });
    res.json({ data: { id: membershipId, updated: true } });
};
export const show = async (req, res) => {
    const data = await users.findByIdForCompany(routeParam(req.params.id), Number(req.user?.company.id), Boolean(req.user?.isSystemAdmin));
    if (!data)
        throw httpError(404, "User not found");
    res.json({ data });
};
export const store = async (req, res) => {
    const input = validate(req.body);
    if (input.companyId !== Number(req.user?.company.id)) {
        throw httpError(403, "Select the company from the top bar before managing its users");
    }
    if (`${input.firstName} ${input.lastName}`.trim().length > 150)
        throw httpError(400, "Full name is too long");
    await ensureUniqueEmail(input.email);
    const data = await users.create({
        ...input,
        email: input.email,
        name: `${input.firstName} ${input.lastName}`.trim(),
        firstName: input.firstName,
        lastName: input.lastName,
        companyId: input.companyId,
        role: input.role,
        department: input.department ?? null,
        phone: input.phone ?? null,
        avatarPath: input.avatarPath ?? null,
        isActive: input.isActive,
        passwordHash: await bcrypt.hash(input.password, 12),
    });
    await logActivity({
        userId: req.user?.id,
        actorCompanyId: req.user?.company.id,
        targetCompanyId: req.user?.company.id,
        module: "users",
        action: "created",
        entityType: "user",
        entityId: data?.id,
        details: { name: data?.name ?? input.name, email: data?.email ?? input.email },
        ipAddress: req.ip,
    });
    res.status(201).json({ data });
};
export const patch = async (req, res) => {
    const id = routeParam(req.params.id);
    const current = await users.findByIdForCompany(id, Number(req.user?.company.id), Boolean(req.user?.isSystemAdmin));
    if (!current)
        throw httpError(404, "User not found");
    const input = validate(req.body, { partial: true });
    if (input.companyId !== undefined && input.companyId !== current.companyId) {
        throw httpError(400, "Use company membership management to add a user to another company");
    }
    if (input.firstName !== undefined || input.lastName !== undefined) {
        input.name = `${input.firstName ?? current.firstName} ${input.lastName ?? current.lastName}`.trim();
        if (input.name.length > 150)
            throw httpError(400, "Full name is too long");
    }
    if (!req.user?.isSystemAdmin &&
        current.role.trim().toLowerCase() === "admin" &&
        input.email !== undefined &&
        input.email !== normalizeEmail(current.email)) {
        throw httpError(403, "ไม่มีสิทธิ์แก้ไขอีเมลของ admin");
    }
    const changes = collectChanges(current, input);
    if (input.email)
        await ensureUniqueEmail(input.email, id);
    if (input.password) {
        input.passwordHash = await bcrypt.hash(input.password, 12);
        delete input.password;
    }
    const data = await users.updateForCompany(id, Number(req.user?.company.id), input, Boolean(req.user?.isSystemAdmin));
    if (changes.length > 0) {
        const statusChange = changes.length === 1 && changes[0]?.field === "isActive";
        await logActivity({
            userId: req.user?.id,
            actorCompanyId: req.user?.company.id,
            targetCompanyId: req.user?.company.id,
            module: "users",
            action: statusChange
                ? Boolean(changes[0]?.to) ? "activated" : "deactivated"
                : "updated",
            entityType: "user",
            entityId: id,
            details: {
                name: data?.name ?? current.name,
                email: data?.email ?? current.email,
                changes,
            },
            ipAddress: req.ip,
        });
    }
    res.json({ data });
};
export const destroy = async (req, res) => {
    const id = routeParam(req.params.id);
    const current = await users.findByIdForCompany(id, Number(req.user?.company.id), Boolean(req.user?.isSystemAdmin));
    if (!current)
        throw httpError(404, "User not found");
    const memberships = await membershipRepository.findForUser(id);
    const membership = memberships.find((row) => Number(row.companyId) === Number(req.user?.company.id));
    if (!membership) {
        await users.deleteSystemAdminAccount(id, req.user?.id);
        await logActivity({
            userId: req.user?.id, actorCompanyId: req.user?.company.id, targetCompanyId: req.user?.company.id,
            module: "users",
            action: "deleted",
            entityType: "user",
            entityId: id,
            details: { name: current.name, email: current.email },
            ipAddress: req.ip,
        });
        res.status(204).end();
        return;
    }
    const membershipId = await membershipRepository.endForCompany(id, Number(req.user?.company.id));
    await logActivity({
        userId: req.user?.id, actorCompanyId: req.user?.company.id, targetCompanyId: req.user?.company.id,
        module: "users",
        action: "membership_ended",
        entityType: "company_membership",
        entityId: membershipId,
        details: { name: current.name, email: current.email },
        ipAddress: req.ip,
    });
    res.status(204).end();
};
//# sourceMappingURL=users.controller.js.map