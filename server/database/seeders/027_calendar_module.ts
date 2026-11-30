import type { Connection } from 'mysql2/promise'

export async function up(connection: Connection) {
  await connection.execute(
    `INSERT INTO permission_modules (name, icon_name, sort_order, is_active)
     VALUES ('documents_calendar', 'FaCalendarDays', 8, 1)
     ON DUPLICATE KEY UPDATE icon_name = VALUES(icon_name), sort_order = VALUES(sort_order), is_active = 1, deleted_at = NULL`,
  )

  // The calendar is a shared employee-facing screen; add it to each active
  // department once so admins can further tune visibility in Settings.
  await connection.execute(
    `INSERT IGNORE INTO department_modules (department_id, module_id)
     SELECT departments.id, permission_modules.id
       FROM departments CROSS JOIN permission_modules
      WHERE permission_modules.name = 'documents_calendar'
        AND departments.deleted_at IS NULL AND permission_modules.deleted_at IS NULL`,
  )
}
