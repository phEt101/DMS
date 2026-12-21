import type { Connection } from 'mysql2/promise'

/** Register the car booking screens. Access is granted per department in Settings. */
export async function up(connection: Connection) {
  await connection.query(
    `INSERT INTO permission_modules (name, icon_name, sort_order, is_active)
     VALUES
       ('car_booking_projects', 'FaCarSide', 8, 1),
       ('car_booking_calendar', 'FaCalendarDays', 9, 1),
       ('car_booking_hr_check', 'FaClipboardList', 10, 1),
       ('car_booking_report', 'FaChartColumn', 11, 1),
       ('car_booking_vehicles', 'FaCar', 12, 1)
     ON DUPLICATE KEY UPDATE
       icon_name = VALUES(icon_name),
       sort_order = VALUES(sort_order),
       is_active = 1,
       deleted_at = NULL`,
  )
}
