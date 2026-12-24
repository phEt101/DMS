import { db } from '../../../../../config/database.js';
export async function findAll() {
    const [rows] = await db.query(`SELECT companies.id, companies.name, companies.logo_url AS logoUrl,
            companies.is_active AS isActive, COUNT(users.id) AS userCount
     FROM companies
     LEFT JOIN users ON users.company_id = companies.id AND users.deleted_at IS NULL
     WHERE companies.deleted_at IS NULL
     GROUP BY companies.id ORDER BY companies.name`);
    return rows;
}
export async function findById(id) {
    const [rows] = await db.query(`SELECT id, name, logo_url AS logoUrl, is_active AS isActive, 0 AS userCount
     FROM companies WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [id]);
    return rows[0] ?? null;
}
export async function findDuplicate(name, excludeId) {
    const values = [name];
    let sql = 'SELECT id FROM companies WHERE deleted_at IS NULL AND name = ?';
    if (excludeId) {
        sql += ' AND id <> ?';
        values.push(excludeId);
    }
    const [rows] = await db.query(`${sql} LIMIT 1`, values);
    return rows.length > 0;
}
export async function create(input) {
    const [result] = await db.execute('INSERT INTO companies (name, logo_url, is_active) VALUES (?, ?, ?)', [input.name, input.logoUrl, input.isActive]);
    await db.execute(`INSERT IGNORE INTO company_modules (company_id, module_id, is_enabled)
     SELECT ?, id, 1 FROM permission_modules WHERE is_active = 1 AND deleted_at IS NULL`, [result.insertId]);
    return findById(String(result.insertId));
}
export async function update(id, input) {
    const columns = { name: 'name', logoUrl: 'logo_url', isActive: 'is_active' };
    const entries = Object.entries(input);
    if (entries.length)
        await db.execute(`UPDATE companies SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ? AND deleted_at IS NULL`, [...entries.map(([, value]) => value ?? null), id]);
    return findById(id);
}
export async function softDelete(id) {
    const [result] = await db.execute(`UPDATE companies SET is_active = 0, deleted_at = CURRENT_TIMESTAMP
     WHERE id = ? AND deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM users WHERE users.company_id = companies.id AND users.deleted_at IS NULL)`, [id]);
    return result.affectedRows > 0;
}
//# sourceMappingURL=companies.repository.js.map