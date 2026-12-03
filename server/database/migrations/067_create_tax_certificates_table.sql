-- หนังสือรับรองการหักภาษี ณ ที่จ่าย (ทวิ 50) รายปี และคำขอจากพนักงาน
CREATE TABLE IF NOT EXISTS tax_certificates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  tax_year SMALLINT UNSIGNED NOT NULL,
  requested_at TIMESTAMP NULL,
  file_path VARCHAR(255) NULL,
  original_name VARCHAR(255) NULL,
  file_size INT UNSIGNED NULL,
  uploaded_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY tax_certificates_user_year_unique (user_id, tax_year),
  KEY tax_certificates_company_year_index (company_id, tax_year),
  CONSTRAINT tax_certificates_company_fk FOREIGN KEY (company_id) REFERENCES companies (id),
  CONSTRAINT tax_certificates_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT tax_certificates_uploaded_by_fk FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='หนังสือรับรองการหักภาษี ณ ที่จ่ายรายปี';
