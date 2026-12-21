import type { Connection } from 'mysql2/promise'

/**
 * Permission that controls who may open (create) a car booking project.
 * Granted by default to the `manager` role; other people can be granted it
 * individually in Settings > Users (per-user permission override) or via roles.
 */
export async function up(connection: Connection) {
  await connection.execute(
    `INSERT INTO permissions (name, module_id)
     SELECT 'เปิดโครงการจองรถ', pm.id
       FROM permission_modules pm
      WHERE pm.name = 'car_booking_projects' AND pm.deleted_at IS NULL
     ON DUPLICATE KEY UPDATE module_id = VALUES(module_id), is_active = 1, deleted_at = NULL`,
  )
  await connection.execute(
    `INSERT IGNORE INTO role_permissions (role_id, permission_id)
     SELECT r.id, p.id
       FROM roles r
       JOIN permissions p ON p.name = 'เปิดโครงการจองรถ' AND p.deleted_at IS NULL
      WHERE LOWER(TRIM(r.name)) = 'manager' AND r.deleted_at IS NULL`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_role_permissions (company_id, company_role_id, permission_id)
     SELECT cr.company_id, cr.id, p.id
       FROM company_roles cr
       JOIN permissions p ON p.name = 'เปิดโครงการจองรถ' AND p.deleted_at IS NULL
      WHERE LOWER(TRIM(cr.name)) = 'manager' AND cr.deleted_at IS NULL`,
  )
}
