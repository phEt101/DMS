-- Register the document calendar as a configurable department module.
INSERT INTO permission_modules (name, icon_name, sort_order, is_active)
VALUES ('documents_calendar', 'FaCalendarDays', 8, 1)
ON DUPLICATE KEY UPDATE
  icon_name = VALUES(icon_name),
  is_active = 1,
  deleted_at = NULL;

-- Make Calendar available to existing departments by default. Admins can
-- change visibility later from Settings → Department management.
INSERT IGNORE INTO department_modules (department_id, module_id)
SELECT departments.id, permission_modules.id
FROM departments
CROSS JOIN permission_modules
WHERE permission_modules.name = 'documents_calendar'
  AND departments.deleted_at IS NULL
  AND permission_modules.deleted_at IS NULL;
