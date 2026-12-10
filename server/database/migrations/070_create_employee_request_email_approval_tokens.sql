ALTER TABLE employee_request_notifications
  ADD COLUMN approval_stage ENUM('manager', 'executive', 'hr') NULL AFTER event;

CREATE TABLE IF NOT EXISTS employee_request_email_approval_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id BIGINT UNSIGNED NOT NULL,
  approver_user_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('manager', 'executive', 'hr') NOT NULL,
  action ENUM('approve', 'reject') NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP NULL,
  revoked_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY employee_request_email_approval_token_hash_unique (token_hash),
  KEY employee_request_email_approval_active_index (request_id, approver_user_id, stage, action, expires_at),
  CONSTRAINT employee_request_email_approval_request_fk FOREIGN KEY (request_id) REFERENCES employee_requests (id) ON DELETE CASCADE,
  CONSTRAINT employee_request_email_approval_user_fk FOREIGN KEY (approver_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='One-time approval tokens issued by email for employee request workflow';
