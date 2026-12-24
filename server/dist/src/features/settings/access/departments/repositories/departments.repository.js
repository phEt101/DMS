import { db } from '../../../../../config/database.js';
import { httpError } from '../../../../../middleware/errors.js';
async function attachModules(rows) {
    if (!rows.length)
        return rows;
    const [links] = await db.query(`SELECT department_id AS departmentId, module_id AS moduleId FROM department_modules
     WHERE department_id IN (${rows.map(() => '?').join(',')})`, rows.map((row) => row.id));
    const byDepartment = new Map();
    for (const link of links)
        byDepartment.set(link.departmentId, [...(byDepartment.get(link.departmentId) ?? []), link.moduleId]);
    return rows.map((row) => ({ ...row, moduleIds: byDepartment.get(row.id) ?? [] }));
}
export async function findAll(companyId) {
    const companyFilter = companyId === undefined ? '' : ' AND departments.company_id = ?';
    const values = companyId === undefined ? [] : [companyId];
    const [rows] = await db.query(`SELECT departments.id, departments.company_id AS companyId, companies.name AS company, departments.name,
            departments.is_active AS isActive,
            COUNT(cu.id) AS userCount
     FROM departments
     INNER JOIN companies ON companies.id = departments.company_id
     LEFT JOIN company_users cu ON cu.department_id = departments.id AND cu.company_id = departments.company_id
          AND cu.membership_status = 'active'
     LEFT JOIN users ON users.id = cu.user_id AND users.deleted_at IS NULL
     WHERE departments.deleted_at IS NULL${companyFilter}
     GROUP BY departments.id, companies.name
     ORDER BY companies.name, departments.name`, values);
    return attachModules(rows);
}
export async function findById(id, companyId) {
    const companyFilter = companyId === undefined ? '' : ' AND departments.company_id = ?';
    const values = companyId === undefined ? [id] : [id, companyId];
    const [rows] = await db.query(`SELECT departments.id, departments.company_id AS companyId, companies.name AS company,
            departments.name, departments.is_active AS isActive, 0 AS userCount
     FROM departments INNER JOIN companies ON companies.id = departments.company_id
     WHERE departments.id = ? AND departments.deleted_at IS NULL${companyFilter} LIMIT 1`, values);
    return (await attachModules(rows))[0] ?? null;
}
export async function findDuplicate(companyId, name, excludeId) {
    const values = [companyId, name];
    let sql = 'SELECT id FROM departments WHERE deleted_at IS NULL AND company_id = ? AND name = ?';
    if (excludeId) {
        sql += ' AND id <> ?';
        values.push(excludeId);
    }
    const [rows] = await db.query(`${sql} LIMIT 1`, values);
    return rows.length > 0;
}
export async function create(input) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [companyRows] = await connection.execute('SELECT id FROM companies WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1', [input.companyId]);
        if (!companyRows[0])
            throw httpError(400, 'Invalid company');
        const [result] = await connection.execute('INSERT INTO departments (company_id, name, is_active) VALUES (?, ?, ?)', [input.companyId, input.name, input.isActive]);
        for (const moduleId of input.moduleIds)
            await connection.execute('INSERT INTO department_modules (department_id, module_id) VALUES (?, ?)', [result.insertId, moduleId]);
        await connection.commit();
        return findById(String(result.insertId));
    }
    catch (error) {
        await connection.rollback();
        throw error;
    }
    finally {
        connection.release();
    }
}
export async function update(id, input) {
    const columns = {
        companyId: 'company_id', name: 'name', isActive: 'is_active',
    };
    const { moduleIds, ...fields } = input;
    const entries = Object.entries(fields);
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        if (input.companyId !== undefined) {
            const [companyRows] = await connection.execute('SELECT id FROM companies WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1', [input.companyId]);
            if (!companyRows[0])
                throw httpError(400, 'Invalid company');
            const [userRows] = await connection.execute('SELECT id FROM users WHERE department_id = ? AND company_id <> ? AND deleted_at IS NULL LIMIT 1', [id, input.companyId]);
            if (userRows[0])
                throw httpError(409, 'Department has users from another company');
        }
        if (entries.length)
            await connection.execute(`UPDATE departments SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ? AND deleted_at IS NULL`, [...entries.map(([, value]) => value ?? null), id]);
        if (moduleIds) {
            await connection.execute('DELETE FROM department_modules WHERE department_id = ?', [id]);
            for (const moduleId of moduleIds)
                await connection.execute('INSERT INTO department_modules (department_id, module_id) VALUES (?, ?)', [id, moduleId]);
        }
        await connection.commit();
    }
    catch (error) {
        await connection.rollback();
        throw error;
    }
    finally {
        connection.release();
    }
    return findById(id);
}
export async function setModulesForDepartments(companyId, departmentIds, moduleIds, enabled) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [companyRows] = await connection.execute('SELECT id, name FROM companies WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE', [companyId]);
        const company = companyRows[0];
        if (!company)
            throw httpError(404, 'Company not found');
        const [moduleRows] = await connection.execute(`SELECT id, name FROM permission_modules
        WHERE id IN (${moduleIds.map(() => '?').join(',')})
          AND is_active = 1 AND deleted_at IS NULL FOR UPDATE`, moduleIds);
        if (moduleRows.length !== moduleIds.length)
            throw httpError(404, 'Permission module not found');
        if (moduleRows.some((module) => module.name === 'activity_logs')) {
            throw httpError(400, 'Activity logs are restricted to administrators');
        }
        const [departmentRows] = await connection.execute(`SELECT id, name FROM departments
        WHERE company_id = ? AND id IN (${departmentIds.map(() => '?').join(',')})
          AND deleted_at IS NULL FOR UPDATE`, [companyId, ...departmentIds]);
        if (departmentRows.length !== departmentIds.length) {
            throw httpError(404, 'One or more departments were not found in this company');
        }
        if (enabled) {
            await connection.execute(`INSERT IGNORE INTO department_modules (department_id, module_id)
         SELECT departments.id, permission_modules.id
           FROM departments CROSS JOIN permission_modules
          WHERE departments.company_id = ?
            AND departments.id IN (${departmentIds.map(() => '?').join(',')})
            AND permission_modules.id IN (${moduleIds.map(() => '?').join(',')})
            AND departments.deleted_at IS NULL
            AND permission_modules.is_active = 1 AND permission_modules.deleted_at IS NULL`, [companyId, ...departmentIds, ...moduleIds]);
        }
        else {
            await connection.execute(`DELETE department_modules
           FROM department_modules
           JOIN departments ON departments.id = department_modules.department_id
          WHERE departments.company_id = ? AND departments.deleted_at IS NULL
            AND departments.id IN (${departmentIds.map(() => '?').join(',')})
            AND department_modules.module_id IN (${moduleIds.map(() => '?').join(',')})`, [companyId, ...departmentIds, ...moduleIds]);
        }
        await connection.commit();
        return {
            companyId,
            companyName: company.name,
            departmentCount: departmentRows.length,
            departmentNames: departmentRows.map((department) => department.name),
            moduleCount: moduleRows.length,
            moduleNames: moduleRows.map((module) => module.name),
            enabled,
        };
    }
    catch (error) {
        await connection.rollback();
        throw error;
    }
    finally {
        connection.release();
    }
}
export async function softDelete(id) {
    const [result] = await db.execute(`UPDATE departments SET is_active = 0, deleted_at = CURRENT_TIMESTAMP
     WHERE id = ? AND deleted_at IS NULL`, [id]);
    return result.affectedRows > 0;
}
//# sourceMappingURL=departments.repository.js.map