import { roles } from './access-control-data.js';
export async function up(connection) {
    await connection.query(`INSERT INTO roles (name, description, is_active)
     VALUES ?
     ON DUPLICATE KEY UPDATE
       description = VALUES(description), is_active = 1,
       deleted_at = NULL`, [roles.map(([name, description]) => [name, description, 1])]);
}
//# sourceMappingURL=001_roles.js.map