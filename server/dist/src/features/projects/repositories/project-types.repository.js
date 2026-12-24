import { db } from '../../../config/database.js';
export async function getActiveTypes() {
    const [rows] = await db.query(`SELECT
       id,
       name,
       slug,
       department_id AS departmentId,
       is_active AS isActive,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM project_types
     WHERE is_deleted = 0
       AND is_active = 1
     ORDER BY id ASC`);
    return rows;
}
//# sourceMappingURL=project-types.repository.js.map