-- Short-lived OAuth state/nonce records for LINE Login CSRF protection.
-- This is not a webhook payload store.
CREATE TABLE IF NOT EXISTS line_login_states (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  state_hash CHAR(64) NOT NULL,
  nonce_hash CHAR(64) NOT NULL,
  line_user_id VARCHAR(64) NULL,
  dms_user_id BIGINT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY line_login_states_state_unique (state_hash),
  KEY line_login_states_line_user_index (line_user_id),
  KEY line_login_states_expiry_index (expires_at, consumed_at),
  CONSTRAINT line_login_states_user_fk FOREIGN KEY (dms_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Temporary LINE Login OAuth state';
