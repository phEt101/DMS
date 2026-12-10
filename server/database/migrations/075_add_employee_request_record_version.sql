-- เพิ่ม version สำหรับป้องกันการแก้ไขคำขอชนกัน
-- แยกจาก migration 031 เพราะ 031 เป็น migration เก่าที่อาจถูกรันไปแล้ว
-- ตรวจสอบก่อนเพิ่มเพื่อรองรับฐานข้อมูลที่มีคอลัมน์นี้อยู่แล้ว
SET @ddl_noop := 'SELECT 1';
SET @has_employee_request_record_version := (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'employee_requests'
    AND column_name = 'record_version'
);
SET @ddl_employee_request_record_version := IF(
  @has_employee_request_record_version = 0,
  'ALTER TABLE employee_requests ADD COLUMN record_version INT UNSIGNED NOT NULL DEFAULT 1 COMMENT ''Optimistic-lock version of the current request'' AFTER updated_at',
  @ddl_noop
);
PREPARE stmt_employee_request_record_version FROM @ddl_employee_request_record_version;
EXECUTE stmt_employee_request_record_version;
DEALLOCATE PREPARE stmt_employee_request_record_version;
