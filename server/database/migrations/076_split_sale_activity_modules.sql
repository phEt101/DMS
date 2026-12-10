-- แยกสิทธิ์เมนู SALE เดิมออกเป็น สร้างรายการ / รออนุมัติ / รายงาน
-- คัดลอกสิทธิ์ของโมดูลเดิมก่อนปิดใช้งาน เพื่อไม่ให้สิทธิ์ของแผนกเดิมหาย
INSERT INTO permission_modules (name, icon_name, sort_order, is_active)
VALUES
  ('sale_activity_create', 'FaWaveSquare', 5, 1),
  ('sale_activity_pending', 'FaClock', 6, 1),
  ('sale_activity_report', 'FaChartColumn', 7, 1)
ON DUPLICATE KEY UPDATE
  icon_name = VALUES(icon_name),
  sort_order = VALUES(sort_order),
  is_active = 1,
  deleted_at = NULL;

INSERT IGNORE INTO department_modules (department_id, module_id)
SELECT old_dm.department_id, new_module.id
  FROM department_modules old_dm
  JOIN permission_modules old_module
    ON old_module.id = old_dm.module_id
   AND old_module.name = 'sale_activity'
  CROSS JOIN permission_modules new_module
 WHERE new_module.name IN ('sale_activity_create', 'sale_activity_pending', 'sale_activity_report')
   AND new_module.deleted_at IS NULL;

DELETE old_dm
  FROM department_modules old_dm
  JOIN permission_modules old_module ON old_module.id = old_dm.module_id
 WHERE old_module.name = 'sale_activity';

UPDATE permission_modules
   SET is_active = 0,
       deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP)
 WHERE name = 'sale_activity';
