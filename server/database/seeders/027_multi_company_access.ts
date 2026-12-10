import type { Connection } from 'mysql2/promise'

// Run after all access-control seeders so the multi-company copies include the
// final roles, permissions, and department-module grants.
export async function up(connection: Connection) {
  await connection.execute(
    `INSERT IGNORE INTO company_users (
       company_id, user_id, membership_status, department_id, employee_code,
       employment_start_date, appointed_date, sick_leave_days, personal_leave_days,
       vacation_leave_days, other_leave_days, email_notifications_enabled
     )
     SELECT u.company_id, u.id,
            IF(u.is_active = 1 AND u.deleted_at IS NULL, 'active', 'ended'),
            u.department_id, e.employee_code, e.employment_start_date, e.appointed_date,
            e.sick_leave_days, e.personal_leave_days, e.vacation_leave_days,
            e.other_leave_days, e.email_notifications_enabled
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN employees e ON e.user_id = u.id
      WHERE LOWER(TRIM(r.name)) <> 'admin'`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_roles (company_id, source_role_id, name, description, is_active)
     SELECT c.id, r.id, r.name, r.description, r.is_active
       FROM companies c CROSS JOIN roles r
      WHERE r.deleted_at IS NULL AND LOWER(TRIM(r.name)) <> 'admin'`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_role_permissions (company_id, company_role_id, permission_id)
     SELECT cr.company_id, cr.id, rp.permission_id
       FROM company_roles cr JOIN role_permissions rp ON rp.role_id = cr.source_role_id`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_user_roles (company_id, company_user_id, company_role_id)
     SELECT cu.company_id, cu.id, cr.id
       FROM company_users cu
       JOIN users u ON u.id = cu.user_id
       JOIN company_roles cr ON cr.company_id = cu.company_id AND cr.source_role_id = u.role_id
       JOIN roles r ON r.id = u.role_id
      WHERE LOWER(TRIM(r.name)) <> 'admin'`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_modules (company_id, module_id, is_enabled)
     SELECT c.id, pm.id, 1 FROM companies c CROSS JOIN permission_modules pm
      WHERE pm.is_active = 1 AND pm.deleted_at IS NULL`,
  )
  await connection.execute(
    `INSERT IGNORE INTO department_modules (department_id, module_id)
     SELECT d.id, pm.id FROM departments d CROSS JOIN permission_modules pm
      WHERE LOWER(TRIM(d.name)) = 'hr div.' AND d.deleted_at IS NULL
        AND pm.name IN ('users', 'documents', 'documents_pending', 'documents_ledger',
          'documents_employees', 'documents_policy', 'documents_flow_rules',
          'documents_notifications', 'documents_payslips', 'report')
        AND pm.is_active = 1 AND pm.deleted_at IS NULL`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_user_module_overrides (company_id, company_user_id, module_id, effect)
     SELECT cu.company_id, cu.id, o.module_id, o.effect
       FROM user_module_overrides o
       JOIN company_users cu ON cu.user_id = o.user_id
       JOIN users u ON u.id = cu.user_id AND u.company_id = cu.company_id`,
  )
  await connection.execute(
    `INSERT IGNORE INTO company_user_permission_overrides (company_id, company_user_id, permission_id, effect)
     SELECT cu.company_id, cu.id, o.permission_id, o.effect
       FROM user_permission_overrides o
       JOIN company_users cu ON cu.user_id = o.user_id
       JOIN users u ON u.id = cu.user_id AND u.company_id = cu.company_id`,
  )
}
