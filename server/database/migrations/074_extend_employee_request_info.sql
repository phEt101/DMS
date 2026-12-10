-- เพิ่มข้อมูลประกอบการขอข้อมูลเพิ่มเติมให้กับคำขอเอกสาร
-- สถานะสุดท้ายใช้ rejected และผู้ยื่นสร้างคำขอใหม่จากใบเดิม
ALTER TABLE employee_requests
  MODIFY COLUMN status ENUM('pending_mgr','pending_exec','pending_hr','approved','rejected','cancelled') NOT NULL DEFAULT 'pending_mgr',
  ADD COLUMN info_request_stage ENUM('manager','executive','hr') NULL COMMENT 'ขั้นที่ขอข้อมูลเพิ่มเติม' AFTER rejected_stage,
  ADD COLUMN info_request_note TEXT NULL COMMENT 'เหตุผล/ข้อมูลที่ผู้ยื่นต้องแก้ไขเพิ่มเติม' AFTER rejection_note,
  ADD COLUMN info_requested_by BIGINT UNSIGNED NULL COMMENT 'ผู้ขอข้อมูลเพิ่มเติม' AFTER info_request_note,
  ADD COLUMN info_requested_at TIMESTAMP NULL DEFAULT NULL COMMENT 'เวลาที่ขอข้อมูลเพิ่มเติม' AFTER info_requested_by,
  ADD KEY employee_requests_info_requested_by_index (info_requested_by),
  ADD CONSTRAINT employee_requests_info_requested_by_fk FOREIGN KEY (info_requested_by) REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE employee_request_signatures
  MODIFY COLUMN action ENUM('submitted','approved','rejected','requested_info') NOT NULL;

ALTER TABLE employee_request_notifications
  MODIFY event ENUM('submitted','forwarded_to_hr','forwarded_to_exec','approved','rejected','requested_info','cancelled','leave_dates_edited') NOT NULL
    COMMENT 'ฝั่งฟรอนต์ใช้ event + ข้อมูลเอกสารสร้างข้อความตามภาษา';

ALTER TABLE employee_request_rounds
  ADD COLUMN close_action ENUM('rejected','requested_info') NOT NULL DEFAULT 'rejected' COMMENT 'เหตุที่ปิดรอบเดิม' AFTER round_no,
  ADD COLUMN requested_stage ENUM('manager','executive','hr') NULL COMMENT 'ขั้นที่ขอข้อมูลเพิ่มเติมในรอบเดิม' AFTER close_action,
  ADD COLUMN request_info_note TEXT NULL COMMENT 'เหตุผลที่ขอข้อมูลเพิ่มเติมในรอบเดิม' AFTER requested_stage;
