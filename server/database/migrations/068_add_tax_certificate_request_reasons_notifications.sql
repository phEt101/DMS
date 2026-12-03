ALTER TABLE tax_certificates
  ADD COLUMN request_reason VARCHAR(500) NULL AFTER requested_at;

CREATE TABLE IF NOT EXISTS tax_certificate_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipient_user_id BIGINT UNSIGNED NOT NULL,
  tax_certificate_id BIGINT UNSIGNED NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY tax_certificate_notifications_recipient_unique (recipient_user_id, tax_certificate_id),
  KEY tax_certificate_notifications_unread_index (recipient_user_id, is_read, created_at),
  CONSTRAINT tax_certificate_notifications_user_fk FOREIGN KEY (recipient_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT tax_certificate_notifications_certificate_fk FOREIGN KEY (tax_certificate_id) REFERENCES tax_certificates (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='การแจ้งเตือนคำขอหนังสือรับรองการหักภาษี ณ ที่จ่าย';
