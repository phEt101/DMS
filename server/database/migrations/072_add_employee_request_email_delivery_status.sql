ALTER TABLE employee_request_notifications
  ADD COLUMN email_status ENUM('pending', 'sent', 'failed', 'skipped') NOT NULL DEFAULT 'pending' AFTER email_sent_at,
  ADD COLUMN email_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER email_status,
  ADD COLUMN email_error VARCHAR(240) NULL AFTER email_attempts,
  ADD KEY employee_request_notifications_email_status_index (email_status, created_at);

UPDATE employee_request_notifications
   SET email_status = 'sent'
 WHERE email_sent_at IS NOT NULL;
