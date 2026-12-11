-- เก็บลายเซ็นของผู้อนุมัติ SALE ให้แสดงในประวัติการพิจารณาได้เหมือนจัดการเอกสาร
ALTER TABLE sale_activity_approval_logs
  ADD COLUMN signature_file_id BIGINT UNSIGNED NULL AFTER action,
  ADD KEY sale_activity_approval_signature_index (signature_file_id),
  ADD CONSTRAINT sale_activity_approval_signature_fk
    FOREIGN KEY (signature_file_id) REFERENCES signature_images(id) ON DELETE SET NULL;
