import type { Connection } from 'mysql2/promise'

/** Register the separate SALE activity screens. */
export async function up(connection: Connection) {
  await connection.query(
    `INSERT INTO permission_modules (name, icon_name, sort_order, is_active)
     VALUES
       ('sale_activity_create', 'FaWaveSquare', 5, 1),
       ('sale_activity_pending', 'FaClock', 6, 1),
       ('sale_activity_report', 'FaChartColumn', 7, 1)
     ON DUPLICATE KEY UPDATE
       icon_name = VALUES(icon_name),
       sort_order = VALUES(sort_order),
       is_active = 1,
       deleted_at = NULL`,
  )
}
