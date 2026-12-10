import type { Connection } from 'mysql2/promise'

/** Grant each SALE activity screen to the requested departments. Admin users bypass department modules. */
export async function up(connection: Connection) {
  await connection.execute(
    `INSERT IGNORE INTO department_modules (department_id, module_id)
     SELECT d.id, m.id
       FROM departments d
       CROSS JOIN permission_modules m
      WHERE d.name IN ('Sales Div.', 'Deputy Managing Director')
        AND m.name IN ('sale_activity_create', 'sale_activity_pending', 'sale_activity_report')
        AND d.deleted_at IS NULL
        AND m.deleted_at IS NULL`,
  )
}
