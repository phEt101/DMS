import { httpError } from '../../../../../middleware/errors.js';
import * as departments from '../repositories/departments.repository.js';
import { logActivity } from '../../../activity/repositories/activity.repository.js';
function id(value) {
    if (typeof value !== 'string')
        throw httpError(400, 'Invalid department id');
    return value;
}
const has = (input, field) => Object.hasOwn(input, field);
function readCompanyId(value) {
    const companyId = Number(value);
    if (!Number.isSafeInteger(companyId) || companyId < 1)
        throw httpError(400, 'Valid company is required');
    return companyId;
}
function readName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || name.length > 150)
        throw httpError(400, 'Valid department name is required');
    return name;
}
function readModuleIds(value) {
    if (!Array.isArray(value) || value.some((moduleId) => !Number.isSafeInteger(moduleId) || Number(moduleId) < 1)) {
        throw httpError(400, 'moduleIds must contain positive integers');
    }
    return [...new Set(value.map(Number))];
}
function readPositiveIds(value, field) {
    if (!Array.isArray(value) || value.length === 0 || value.some((id) => !Number.isSafeInteger(id) || Number(id) < 1)) {
        throw httpError(400, `${field} must contain positive integers`);
    }
    return [...new Set(value.map(Number))];
}
function validate(body, partial = false) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
        throw httpError(400, 'Request body must be an object');
    const input = body;
    const output = {};
    if (!partial || has(input, 'companyId'))
        output.companyId = readCompanyId(input.companyId);
    if (!partial || has(input, 'name'))
        output.name = readName(input.name);
    if (has(input, 'isActive')) {
        if (typeof input.isActive !== 'boolean')
            throw httpError(400, 'isActive must be a boolean');
        output.isActive = input.isActive;
    }
    else if (!partial)
        output.isActive = true;
    if (has(input, 'moduleIds'))
        output.moduleIds = readModuleIds(input.moduleIds);
    else if (!partial)
        output.moduleIds = [];
    return output;
}
function comparableValue(field, value) {
    if (field === 'isActive')
        return Boolean(value);
    if (field === 'moduleIds')
        return [...(value ?? [])].sort((left, right) => left - right).join(',');
    return value;
}
function collectChanges(current, input) {
    return Object.keys(input).flatMap((field) => {
        const from = comparableValue(field, current[field]);
        const to = comparableValue(field, input[field]);
        return from === to ? [] : [{ field, from, to }];
    });
}
function updateAction(changes) {
    const statusChange = changes.length === 1 && changes[0]?.field === 'isActive';
    if (!statusChange)
        return 'updated';
    return changes[0]?.to ? 'activated' : 'deactivated';
}
export const index = async (req, res) => {
    res.json({ data: await departments.findAll(req.user?.company.id) });
};
export const store = async (req, res) => {
    const input = validate(req.body);
    if (req.user?.isSystemAdmin && input.companyId !== req.user.company.id) {
        throw httpError(403, 'Select the company from the top bar before managing its departments');
    }
    if (await departments.findDuplicate(input.companyId, input.name))
        throw httpError(409, 'Department name already exists in this company');
    const data = await departments.create(input);
    await logActivity({
        userId: req.user?.id,
        module: 'departments',
        action: 'created',
        entityType: 'department',
        entityId: data?.id,
        details: { name: data?.name ?? input.name },
        ipAddress: req.ip,
    });
    res.status(201).json({ data });
};
export const patch = async (req, res) => {
    const departmentId = id(req.params.id);
    const isAdmin = Boolean(req.user?.isSystemAdmin);
    const current = await departments.findById(departmentId, isAdmin ? req.user?.company.id : undefined);
    if (!current)
        throw httpError(404, 'Department not found');
    const input = validate(req.body, true);
    if (isAdmin && input.companyId !== undefined && input.companyId !== req.user?.company.id) {
        throw httpError(403, 'Select the company from the top bar before managing its departments');
    }
    const changes = collectChanges(current, input);
    if (await departments.findDuplicate(input.companyId ?? current.companyId, input.name ?? current.name, departmentId))
        throw httpError(409, 'Department name already exists in this company');
    const data = await departments.update(departmentId, input);
    if (changes.length > 0) {
        await logActivity({
            userId: req.user?.id,
            module: 'departments',
            action: updateAction(changes),
            entityType: 'department',
            entityId: departmentId,
            details: { name: data?.name ?? current.name, changes },
            ipAddress: req.ip,
        });
    }
    res.json({ data });
};
export const setModulesForDepartments = async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw httpError(400, 'Request body must be an object');
    }
    const input = req.body;
    const companyId = readCompanyId(input.companyId);
    const departmentIds = readPositiveIds(input.departmentIds, 'departmentIds');
    const moduleIds = readPositiveIds(input.moduleIds, 'moduleIds');
    if (typeof input.enabled !== 'boolean')
        throw httpError(400, 'enabled must be a boolean');
    if (req.user?.isSystemAdmin && companyId !== req.user.company.id) {
        throw httpError(403, 'Select the company from the top bar before managing its departments');
    }
    const data = await departments.setModulesForDepartments(companyId, departmentIds, moduleIds, input.enabled);
    await logActivity({
        userId: req.user?.id,
        module: 'departments',
        action: 'bulk_module_access_updated',
        entityType: 'department_module',
        details: {
            companyId: data.companyId,
            companyName: data.companyName,
            departmentNames: data.departmentNames,
            moduleNames: data.moduleNames,
            enabled: data.enabled,
            departmentCount: data.departmentCount,
            moduleCount: data.moduleCount,
        },
        ipAddress: req.ip,
    });
    res.json({ data });
};
export const destroy = async (req, res) => {
    const departmentId = id(req.params.id);
    const isAdmin = Boolean(req.user?.isSystemAdmin);
    const current = await departments.findById(departmentId, isAdmin ? req.user?.company.id : undefined);
    if (!current || !(await departments.softDelete(departmentId)))
        throw httpError(404, 'Department not found');
    await logActivity({
        userId: req.user?.id,
        module: 'departments',
        action: 'deleted',
        entityType: 'department',
        entityId: departmentId,
        details: { name: current.name },
        ipAddress: req.ip,
    });
    res.status(204).end();
};
//# sourceMappingURL=departments.controller.js.map