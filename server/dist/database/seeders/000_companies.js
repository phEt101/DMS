const companies = ['Boswell', 'Big money', 'Boswell Digital'];
export async function up(connection) {
    await connection.query(`INSERT INTO companies (name, is_active)
     VALUES ?
     ON DUPLICATE KEY UPDATE is_active = 1, deleted_at = NULL`, [companies.map((name) => [name, 1])]);
}
//# sourceMappingURL=000_companies.js.map