-- Additive multi-company foundation. Legacy user/company columns remain during
-- the compatibility period so existing records and rollback paths are retained.

SET @mc_department_index_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'departments'
             AND index_name = 'departments_company_id_unique'),
  'SELECT 1',
  'ALTER TABLE departments ADD UNIQUE KEY departments_company_id_unique (company_id, id)'
);
PREPARE mc_department_index_stmt FROM @mc_department_index_sql;
EXECUTE mc_department_index_stmt;
DEALLOCATE PREPARE mc_department_index_stmt;

CREATE TABLE IF NOT EXISTS company_users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  membership_status ENUM('active', 'suspended', 'ended') NOT NULL DEFAULT 'active',
  department_id BIGINT UNSIGNED NULL,
  employee_code VARCHAR(50) NULL,
  employment_start_date DATE NULL,
  employment_end_date DATE NULL,
  appointed_date DATE NULL,
  sick_leave_days DECIMAL(7,2) NULL,
  personal_leave_days DECIMAL(7,2) NULL,
  vacation_leave_days DECIMAL(7,2) NULL,
  other_leave_days DECIMAL(7,2) NULL,
  email_notifications_enabled BOOLEAN NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY company_users_company_user_unique (company_id, user_id),
  UNIQUE KEY company_users_company_id_unique (company_id, id),
  UNIQUE KEY company_users_employee_code_unique (company_id, employee_code),
  KEY company_users_user_status_index (user_id, membership_status, company_id),
  KEY company_users_company_status_department_index (company_id, membership_status, department_id),
  CONSTRAINT company_users_company_fk FOREIGN KEY (company_id) REFERENCES companies (id),
  CONSTRAINT company_users_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT company_users_department_fk FOREIGN KEY (company_id, department_id)
    REFERENCES departments (company_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Earlier development attempts briefly included this field. Remove it if the
-- migration partially ran before failing; employee data has no position field.
SET @mc_remove_position_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'company_users'
             AND column_name = 'position'),
  'ALTER TABLE company_users DROP COLUMN position',
  'SELECT 1'
);
PREPARE mc_remove_position_stmt FROM @mc_remove_position_sql;
EXECUTE mc_remove_position_stmt;
DEALLOCATE PREPARE mc_remove_position_stmt;

CREATE TABLE IF NOT EXISTS company_roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  source_role_id BIGINT UNSIGNED NULL,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(500) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  UNIQUE KEY company_roles_company_name_unique (company_id, name),
  UNIQUE KEY company_roles_company_id_unique (company_id, id),
  KEY company_roles_source_role_index (source_role_id),
  CONSTRAINT company_roles_company_fk FOREIGN KEY (company_id) REFERENCES companies (id),
  CONSTRAINT company_roles_source_role_fk FOREIGN KEY (source_role_id) REFERENCES roles (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_user_roles (
  company_id BIGINT UNSIGNED NOT NULL,
  company_user_id BIGINT UNSIGNED NOT NULL,
  company_role_id BIGINT UNSIGNED NOT NULL,
  assigned_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (company_user_id, company_role_id),
  KEY company_user_roles_company_role_index (company_id, company_role_id),
  CONSTRAINT company_user_roles_membership_fk FOREIGN KEY (company_id, company_user_id)
    REFERENCES company_users (company_id, id) ON DELETE CASCADE,
  CONSTRAINT company_user_roles_role_fk FOREIGN KEY (company_id, company_role_id)
    REFERENCES company_roles (company_id, id) ON DELETE CASCADE,
  CONSTRAINT company_user_roles_assigned_by_fk FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_role_permissions (
  company_id BIGINT UNSIGNED NOT NULL,
  company_role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (company_role_id, permission_id),
  KEY company_role_permissions_company_permission_index (company_id, permission_id),
  CONSTRAINT company_role_permissions_role_fk FOREIGN KEY (company_id, company_role_id)
    REFERENCES company_roles (company_id, id) ON DELETE CASCADE,
  CONSTRAINT company_role_permissions_permission_fk FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role_key VARCHAR(80) NOT NULL,
  assigned_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_key),
  KEY system_user_roles_role_index (role_key),
  CONSTRAINT system_user_roles_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT system_user_roles_assigned_by_fk FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_user_module_overrides (
  company_id BIGINT UNSIGNED NOT NULL,
  company_user_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  effect ENUM('grant', 'deny') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_user_id, module_id),
  KEY company_user_module_overrides_company_module_index (company_id, module_id),
  CONSTRAINT company_user_module_overrides_membership_fk FOREIGN KEY (company_id, company_user_id)
    REFERENCES company_users (company_id, id) ON DELETE CASCADE,
  CONSTRAINT company_user_module_overrides_module_fk FOREIGN KEY (module_id) REFERENCES permission_modules (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_user_permission_overrides (
  company_id BIGINT UNSIGNED NOT NULL,
  company_user_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  effect ENUM('grant', 'deny') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_user_id, permission_id),
  KEY company_user_permission_overrides_company_permission_index (company_id, permission_id),
  CONSTRAINT company_user_permission_overrides_membership_fk FOREIGN KEY (company_id, company_user_id)
    REFERENCES company_users (company_id, id) ON DELETE CASCADE,
  CONSTRAINT company_user_permission_overrides_permission_fk FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_modules (
  company_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id, module_id),
  KEY company_modules_module_enabled_index (module_id, is_enabled),
  CONSTRAINT company_modules_company_fk FOREIGN KEY (company_id) REFERENCES companies (id),
  CONSTRAINT company_modules_module_fk FOREIGN KEY (module_id) REFERENCES permission_modules (id),
  CONSTRAINT company_modules_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A delegation grants only the selected module/permission within the target
-- company and date window. It deliberately does not create a company membership.
CREATE TABLE IF NOT EXISTS cross_company_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  source_company_id BIGINT UNSIGNED NULL,
  target_company_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NULL,
  action ENUM('view', 'create', 'update', 'manage') NOT NULL DEFAULT 'view',
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NULL,
  status ENUM('active', 'revoked', 'expired') NOT NULL DEFAULT 'active',
  assigned_by BIGINT UNSIGNED NOT NULL,
  revoked_by BIGINT UNSIGNED NULL,
  revoked_at DATETIME NULL,
  reason VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY cross_assignments_user_target_status_index (user_id, target_company_id, status, starts_at, ends_at),
  KEY cross_assignments_target_module_status_index (target_company_id, module_id, status),
  CONSTRAINT cross_assignments_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT cross_assignments_source_company_fk FOREIGN KEY (source_company_id) REFERENCES companies (id),
  CONSTRAINT cross_assignments_target_company_fk FOREIGN KEY (target_company_id) REFERENCES companies (id),
  CONSTRAINT cross_assignments_module_fk FOREIGN KEY (module_id) REFERENCES permission_modules (id),
  CONSTRAINT cross_assignments_permission_fk FOREIGN KEY (permission_id) REFERENCES permissions (id),
  CONSTRAINT cross_assignments_assigned_by_fk FOREIGN KEY (assigned_by) REFERENCES users (id),
  CONSTRAINT cross_assignments_revoked_by_fk FOREIGN KEY (revoked_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS approval_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  approval_stage ENUM('manager', 'hr', 'executive') NOT NULL,
  document_kind VARCHAR(20) NOT NULL DEFAULT 'all',
  department_id BIGINT UNSIGNED NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from DATE NULL,
  effective_to DATE NULL,
  assigned_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY approval_assignments_company_stage_active_index (company_id, module_id, approval_stage, is_active),
  KEY approval_assignments_user_company_index (user_id, company_id, is_active),
  CONSTRAINT approval_assignments_company_fk FOREIGN KEY (company_id) REFERENCES companies (id),
  CONSTRAINT approval_assignments_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT approval_assignments_module_fk FOREIGN KEY (module_id) REFERENCES permission_modules (id),
  CONSTRAINT approval_assignments_department_fk FOREIGN KEY (company_id, department_id)
    REFERENCES departments (company_id, id),
  CONSTRAINT approval_assignments_assigned_by_fk FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @mc_actor_company_column_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'activity_logs' AND column_name = 'actor_company_id'),
  'SELECT 1',
  'ALTER TABLE activity_logs ADD COLUMN actor_company_id BIGINT UNSIGNED NULL AFTER user_id'
);
PREPARE mc_actor_company_column_stmt FROM @mc_actor_company_column_sql;
EXECUTE mc_actor_company_column_stmt;
DEALLOCATE PREPARE mc_actor_company_column_stmt;

SET @mc_target_company_column_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'activity_logs' AND column_name = 'target_company_id'),
  'SELECT 1',
  'ALTER TABLE activity_logs ADD COLUMN target_company_id BIGINT UNSIGNED NULL AFTER actor_company_id'
);
PREPARE mc_target_company_column_stmt FROM @mc_target_company_column_sql;
EXECUTE mc_target_company_column_stmt;
DEALLOCATE PREPARE mc_target_company_column_stmt;

SET @mc_activity_index_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'activity_logs'
             AND index_name = 'activity_target_company_created_at_index'),
  'SELECT 1',
  'ALTER TABLE activity_logs ADD KEY activity_target_company_created_at_index (target_company_id, created_at)'
);
PREPARE mc_activity_index_stmt FROM @mc_activity_index_sql;
EXECUTE mc_activity_index_stmt;
DEALLOCATE PREPARE mc_activity_index_stmt;

SET @mc_actor_company_fk_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints
           WHERE constraint_schema = DATABASE() AND table_name = 'activity_logs'
             AND constraint_name = 'activity_actor_company_fk'),
  'SELECT 1',
  'ALTER TABLE activity_logs ADD CONSTRAINT activity_actor_company_fk FOREIGN KEY (actor_company_id) REFERENCES companies (id) ON DELETE SET NULL'
);
PREPARE mc_actor_company_fk_stmt FROM @mc_actor_company_fk_sql;
EXECUTE mc_actor_company_fk_stmt;
DEALLOCATE PREPARE mc_actor_company_fk_stmt;

SET @mc_target_company_fk_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints
           WHERE constraint_schema = DATABASE() AND table_name = 'activity_logs'
             AND constraint_name = 'activity_target_company_fk'),
  'SELECT 1',
  'ALTER TABLE activity_logs ADD CONSTRAINT activity_target_company_fk FOREIGN KEY (target_company_id) REFERENCES companies (id) ON DELETE SET NULL'
);
PREPARE mc_target_company_fk_stmt FROM @mc_target_company_fk_sql;
EXECUTE mc_target_company_fk_stmt;
DEALLOCATE PREPARE mc_target_company_fk_stmt;

-- A person can receive a separate payroll record from each company.
SET @mc_payslip_fk_index_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'payslips'
             AND index_name = 'payslips_user_id_index'),
  'SELECT 1',
  'ALTER TABLE payslips ADD KEY payslips_user_id_index (user_id)'
);
PREPARE mc_payslip_fk_index_stmt FROM @mc_payslip_fk_index_sql;
EXECUTE mc_payslip_fk_index_stmt;
DEALLOCATE PREPARE mc_payslip_fk_index_stmt;

SET @mc_payslip_unique_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'payslips'
             AND index_name = 'payslips_company_user_period_unique'),
  'SELECT 1',
  IF(EXISTS (SELECT 1 FROM information_schema.statistics
              WHERE table_schema = DATABASE() AND table_name = 'payslips'
                AND index_name = 'payslips_user_period_unique'),
    'ALTER TABLE payslips DROP INDEX payslips_user_period_unique, ADD UNIQUE KEY payslips_company_user_period_unique (company_id, user_id, period_year, period_month)',
    'ALTER TABLE payslips ADD UNIQUE KEY payslips_company_user_period_unique (company_id, user_id, period_year, period_month)')
);
PREPARE mc_payslip_unique_stmt FROM @mc_payslip_unique_sql;
EXECUTE mc_payslip_unique_stmt;
DEALLOCATE PREPARE mc_payslip_unique_stmt;

SET @mc_tax_fk_index_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'tax_certificates'
             AND index_name = 'tax_certificates_user_id_index'),
  'SELECT 1',
  'ALTER TABLE tax_certificates ADD KEY tax_certificates_user_id_index (user_id)'
);
PREPARE mc_tax_fk_index_stmt FROM @mc_tax_fk_index_sql;
EXECUTE mc_tax_fk_index_stmt;
DEALLOCATE PREPARE mc_tax_fk_index_stmt;

SET @mc_tax_unique_sql = IF(
  EXISTS (SELECT 1 FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'tax_certificates'
             AND index_name = 'tax_certificates_company_user_year_unique'),
  'SELECT 1',
  IF(EXISTS (SELECT 1 FROM information_schema.statistics
              WHERE table_schema = DATABASE() AND table_name = 'tax_certificates'
                AND index_name = 'tax_certificates_user_year_unique'),
    'ALTER TABLE tax_certificates DROP INDEX tax_certificates_user_year_unique, ADD UNIQUE KEY tax_certificates_company_user_year_unique (company_id, user_id, tax_year)',
    'ALTER TABLE tax_certificates ADD UNIQUE KEY tax_certificates_company_user_year_unique (company_id, user_id, tax_year)')
);
PREPARE mc_tax_unique_stmt FROM @mc_tax_unique_sql;
EXECUTE mc_tax_unique_stmt;
DEALLOCATE PREPARE mc_tax_unique_stmt;

-- Backfill one membership for each user's current legacy company. Keep all
-- legacy columns and rows unchanged for compatibility and rollback.
INSERT IGNORE INTO company_users (
  company_id, user_id, membership_status, department_id, employee_code,
  employment_start_date, appointed_date, sick_leave_days, personal_leave_days,
  vacation_leave_days, other_leave_days, email_notifications_enabled
)
SELECT u.company_id, u.id, IF(u.is_active = 1 AND u.deleted_at IS NULL, 'active', 'ended'),
       u.department_id, e.employee_code, e.employment_start_date, e.appointed_date,
       e.sick_leave_days, e.personal_leave_days, e.vacation_leave_days,
       e.other_leave_days, e.email_notifications_enabled
  FROM users u
  JOIN roles legacy_role ON legacy_role.id = u.role_id
  LEFT JOIN employees e ON e.user_id = u.id
 WHERE LOWER(TRIM(legacy_role.name)) <> 'admin';

INSERT IGNORE INTO company_roles (company_id, source_role_id, name, description, is_active)
SELECT c.id, r.id, r.name, r.description, r.is_active
  FROM companies c CROSS JOIN roles r
 WHERE r.deleted_at IS NULL AND LOWER(TRIM(r.name)) <> 'admin';

INSERT IGNORE INTO company_role_permissions (company_id, company_role_id, permission_id)
SELECT cr.company_id, cr.id, rp.permission_id
  FROM company_roles cr JOIN role_permissions rp ON rp.role_id = cr.source_role_id;

INSERT IGNORE INTO company_user_roles (company_id, company_user_id, company_role_id)
SELECT cu.company_id, cu.id, cr.id
  FROM company_users cu
  JOIN users u ON u.id = cu.user_id
  JOIN company_roles cr ON cr.company_id = cu.company_id AND cr.source_role_id = u.role_id
  JOIN roles r ON r.id = u.role_id
 WHERE LOWER(TRIM(r.name)) <> 'admin';

INSERT IGNORE INTO company_user_module_overrides (company_id, company_user_id, module_id, effect)
SELECT cu.company_id, cu.id, o.module_id, o.effect
  FROM user_module_overrides o
  JOIN company_users cu ON cu.user_id = o.user_id
  JOIN users u ON u.id = cu.user_id AND u.company_id = cu.company_id;

INSERT IGNORE INTO company_user_permission_overrides (company_id, company_user_id, permission_id, effect)
SELECT cu.company_id, cu.id, o.permission_id, o.effect
  FROM user_permission_overrides o
  JOIN company_users cu ON cu.user_id = o.user_id
  JOIN users u ON u.id = cu.user_id AND u.company_id = cu.company_id;

INSERT IGNORE INTO company_modules (company_id, module_id, is_enabled)
SELECT c.id, m.id, 1 FROM companies c CROSS JOIN permission_modules m
 WHERE m.deleted_at IS NULL;

-- Only the agreed bootstrap account receives the initial system role. Existing
-- legacy admin accounts are not promoted by this migration.
INSERT IGNORE INTO system_user_roles (user_id, role_key)
SELECT id, 'system_admin' FROM users
 WHERE email = 'admin@boswell.co.th' AND deleted_at IS NULL;

INSERT IGNORE INTO approval_assignments (
  company_id, user_id, module_id, approval_stage, document_kind, department_id, is_active
)
SELECT fr.company_id, targets.user_id, pm.id, targets.approval_stage,
       fr.kind, fr.department_id, fr.is_active
  FROM document_flow_rules fr
  JOIN permission_modules pm ON pm.name = 'documents'
  JOIN (
    SELECT id, company_id, manager_user_id AS user_id, 'manager' AS approval_stage
      FROM document_flow_rules WHERE manager_user_id IS NOT NULL
    UNION ALL
    SELECT id, company_id, executive_user_id AS user_id, 'executive' AS approval_stage
      FROM document_flow_rules WHERE executive_user_id IS NOT NULL
  ) targets ON targets.id = fr.id AND targets.company_id = fr.company_id;

-- Expose company scope to leave quota queries now that one user may have
-- requests in several companies.
CREATE OR REPLACE VIEW v_leave_usage AS
SELECT
  d.company_id,
  d.employee_user_id,
  d.start_date,
  lt.code AS leave_type_code,
  lt.balance_bucket,
  CASE WHEN d.status = 'approved' THEN COALESCE(d.days, 0) ELSE 0 END AS used_approved,
  CASE WHEN d.status IN ('pending_mgr','pending_exec','pending_hr','approved') THEN COALESCE(d.days, 0) ELSE 0 END AS used_reserved
FROM employee_requests d
JOIN employee_request_leave_details dl ON dl.request_id = d.id
JOIN leave_types lt ON lt.id = dl.leave_type_id
WHERE d.kind = 'leave';

-- Historical activity rows have no reliable company context in the legacy
-- schema. Leave the new columns NULL instead of guessing ownership.
