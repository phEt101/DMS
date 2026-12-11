# ERD แยก 5 โดเมน — Boswell DMS

สร้างจาก foreign key จริงในฐานข้อมูล (`boswell_dms`, 155 FK) เมื่อ 2026-12-11

**สัญลักษณ์:** `PK` = primary key, `FK` = foreign key, `||--o{` = one-to-many, `||--||` = one-to-one, `+` = composite FK

**ขอบเขต:** 69 ตาราง แบ่ง 5 โดเมน; เอนทิตีที่อยู่นอกโดเมนจะแสดงเป็นกล่องเปล่าเพื่อบอกเส้นเชื่อมข้ามโดเมน (เช่น `users`, `companies`)

**หมายเหตุ:** เส้นเชื่อมทั้งหมดสร้างจาก FK จริง — คอลัมน์ที่อ้างถึง `users`/`companies` เชิงตรรกะแต่ไม่มี constraint (เช่น `surveys.surveyed_by`, `employee_requests.company_id`) จะไม่แสดงเป็นเส้น

> View `v_leave_usage` อยู่ในโดเมน HR (สรุปวันลาที่ใช้/จองจาก `employee_requests` + `employee_request_leave_details` + `leave_types`)

## สารบัญ
- [1. Identity & Access (ผู้ใช้ / บริษัท / สิทธิ์)](#identity)
- [2. เอกสาร HR (คำขอ / ลา / อนุมัติ / ประกาศ)](#hr)
- [3. Projects · PM · Survey](#project)
- [4. Sales Activity](#sales)
- [5. ตารางระบบ](#system)

<a id="identity"></a>

## 1. Identity & Access (ผู้ใช้ / บริษัท / สิทธิ์)

ตารางชุด `roles`/`department_modules`/`user_*_overrides`/`employees` เป็น **legacy** ที่ยังถูก login อ่าน — ตารางชุด `company_*` คือโมเดล multi-company ตัวจริง

```mermaid
erDiagram
  companies {
    bigint id PK
  }
  departments {
    bigint id PK
    bigint company_id FK
  }
  users {
    bigint id PK
    bigint role_id FK
    bigint department_id FK
    bigint company_id FK
  }
  company_users {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint department_id FK
  }
  employees {
    bigint id PK
    bigint user_id FK
  }
  roles {
    bigint id PK
  }
  role_permissions {
    bigint role_id PK
    bigint permission_id PK
  }
  company_roles {
    bigint id PK
    bigint company_id FK
    bigint source_role_id FK
  }
  company_user_roles {
    bigint company_id FK
    bigint company_user_id PK
    bigint company_role_id PK
    bigint assigned_by FK
  }
  company_role_permissions {
    bigint company_id FK
    bigint company_role_id PK
    bigint permission_id PK
  }
  permission_modules {
    bigint id PK
  }
  permissions {
    bigint id PK
    bigint module_id FK
  }
  department_modules {
    bigint department_id PK
    bigint module_id PK
  }
  company_modules {
    bigint company_id PK
    bigint module_id PK
    bigint updated_by FK
  }
  user_module_overrides {
    bigint user_id PK
    bigint module_id PK
  }
  user_permission_overrides {
    bigint user_id PK
    bigint permission_id PK
  }
  company_user_module_overrides {
    bigint company_id FK
    bigint company_user_id PK
    bigint module_id PK
  }
  company_user_permission_overrides {
    bigint company_id FK
    bigint company_user_id PK
    bigint permission_id PK
  }
  system_user_roles {
    bigint user_id PK
    varchar role_key PK
    bigint assigned_by FK
  }
  cross_company_assignments {
    bigint id PK
    bigint user_id FK
    bigint source_company_id FK
    bigint target_company_id FK
    bigint module_id FK
    bigint permission_id FK
    bigint assigned_by FK
    bigint revoked_by FK
  }
  approval_assignments {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint module_id FK
    bigint department_id FK
    bigint assigned_by FK
  }
  user_sessions {
    bigint id PK
    bigint user_id FK
  }
  password_reset_tokens {
    bigint id PK
    bigint user_id FK
  }
  activity_logs {
    bigint id PK
    bigint user_id FK
    bigint actor_company_id FK
    bigint target_company_id FK
  }
  app_settings {
    varchar setting_key PK
    bigint updated_by FK
  }
  companies ||--o{ activity_logs : "actor_company_id+target_company_id"
  users ||--o{ activity_logs : "user_id"
  users ||--o{ app_settings : "updated_by"
  users ||--o{ approval_assignments : "assigned_by+user_id"
  companies ||--o{ approval_assignments : "company_id"
  departments ||--o{ approval_assignments : "company_id+department_id"
  permission_modules ||--o{ approval_assignments : "module_id"
  companies ||--o{ company_modules : "company_id"
  permission_modules ||--o{ company_modules : "module_id"
  users ||--o{ company_modules : "updated_by"
  permissions ||--o{ company_role_permissions : "permission_id"
  company_roles ||--o{ company_role_permissions : "company_id+company_role_id"
  companies ||--o{ company_roles : "company_id"
  roles ||--o{ company_roles : "source_role_id"
  company_users ||--o{ company_user_module_overrides : "company_id+company_user_id"
  permission_modules ||--o{ company_user_module_overrides : "module_id"
  company_users ||--o{ company_user_permission_overrides : "company_id+company_user_id"
  permissions ||--o{ company_user_permission_overrides : "permission_id"
  users ||--o{ company_user_roles : "assigned_by"
  company_users ||--o{ company_user_roles : "company_id+company_user_id"
  company_roles ||--o{ company_user_roles : "company_id+company_role_id"
  companies ||--o{ company_users : "company_id"
  departments ||--o{ company_users : "company_id+department_id"
  users ||--o{ company_users : "user_id"
  users ||--o{ cross_company_assignments : "assigned_by+revoked_by+user_id"
  permission_modules ||--o{ cross_company_assignments : "module_id"
  permissions ||--o{ cross_company_assignments : "permission_id"
  companies ||--o{ cross_company_assignments : "source_company_id+target_company_id"
  departments ||--o{ department_modules : "department_id"
  permission_modules ||--o{ department_modules : "module_id"
  companies ||--o{ departments : "company_id"
  users ||--|| employees : "user_id"
  users ||--o{ password_reset_tokens : "user_id"
  permission_modules ||--o{ permissions : "module_id"
  permissions ||--o{ role_permissions : "permission_id"
  roles ||--o{ role_permissions : "role_id"
  users ||--o{ system_user_roles : "assigned_by+user_id"
  permission_modules ||--o{ user_module_overrides : "module_id"
  users ||--o{ user_module_overrides : "user_id"
  permissions ||--o{ user_permission_overrides : "permission_id"
  users ||--o{ user_permission_overrides : "user_id"
  users ||--o{ user_sessions : "user_id"
  companies ||--o{ users : "company_id"
  departments ||--o{ users : "department_id"
  roles ||--o{ users : "role_id"
```

<details>
<summary>คอลัมน์ของแต่ละตาราง (ไม่รวม PK/FK และ audit fields)</summary>

| ตาราง | คำอธิบาย | คอลัมน์นอก key | หมายเหตุ |
|---|---|---|---|
| `companies` | Companies and tenant branding | name:varchar, logo_url:varchar, is_active:tinyint |  |
| `departments` | ข้อมูลแผนกภายในองค์กร | name:varchar, is_active:tinyint |  |
| `users` | บัญชีผู้ใช้งานระบบ | email:varchar, password_hash:varchar, name:varchar, first_name:varchar, last_name:varchar, phone:varchar, avatar_path:varchar, is_active:tinyint | company_id/role_id/department_id เป็น legacy anchor ของ login |
| `company_users` | - | membership_status:enum, employee_code:varchar, employment_start_date:date, employment_end_date:date, appointed_date:date, sick_leave_days:decimal, personal_leave_days:decimal, vacation_leave_days:decimal, other_leave_days:decimal, email_notifications_enabled:tinyint, ended_at:datetime |  |
| `employees` | Employee details linked one-to-one with user accounts | employee_code:varchar, employment_start_date:date, appointed_date:date, sick_leave_days:decimal, personal_leave_days:decimal, vacation_leave_days:decimal, other_leave_days:decimal, email_notifications_enabled:tinyint | ⚠️ ซ้ำกับ company_users (ฟิลด์เดียวกัน) — เลิกใช้หลังแก้ read paths |
| `roles` | บทบาทที่ใช้กำหนดสิทธิ์ให้ผู้ใช้งาน | name:varchar, description:varchar, is_active:tinyint | legacy — login/session ผูก INNER JOIN users.role_id |
| `role_permissions` | ความสัมพันธ์ระหว่างบทบาทและสิทธิ์ | - | legacy — ซ้ำกับ company_role_permissions |
| `company_roles` | - | name:varchar, description:varchar, is_active:tinyint |  |
| `company_user_roles` | - | - |  |
| `company_role_permissions` | - | - |  |
| `permission_modules` | โมดูลสำหรับจัดกลุ่มสิทธิ์การใช้งาน | name:varchar, icon_name:varchar, is_active:tinyint, sort_order:int |  |
| `permissions` | สิทธิ์การใช้งานที่จัดกลุ่มตามโมดูล | name:varchar, is_active:tinyint |  |
| `department_modules` | โมดูลเมนูที่แต่ละแผนกสามารถมองเห็น | - | legacy — ซ้อนกับ company_modules |
| `company_modules` | - | is_enabled:tinyint |  |
| `user_module_overrides` | หน้าจอที่เพิ่ม/ถอดเฉพาะรายบุคคล (ทับสิทธิ์บทบาทและแผนก) | effect:enum | legacy — ซ้ำกับ company_user_module_overrides |
| `user_permission_overrides` | สิทธิ์ที่เพิ่ม/ถอดเฉพาะรายบุคคล (ทับสิทธิ์บทบาท) | effect:enum | legacy — ซ้ำกับ company_user_permission_overrides |
| `company_user_module_overrides` | - | effect:enum |  |
| `company_user_permission_overrides` | - | effect:enum |  |
| `system_user_roles` | - | - |  |
| `cross_company_assignments` | - | action:enum, starts_at:datetime, ends_at:datetime, status:enum, revoked_at:datetime, reason:varchar |  |
| `approval_assignments` | - | approval_stage:enum, document_kind:varchar, is_active:tinyint, effective_from:date, effective_to:date | ⚠️ routing ซ้ำกับ document_flow_rules และข้อมูล diverge |
| `user_sessions` | เซสชันสำหรับยืนยันตัวตนของผู้ใช้งาน | token_hash:char, expires_at:datetime, last_used_at:datetime, ip_address:varchar, user_agent:varchar, revoked_at:datetime | session เก็บ user_id เดียว ไม่มี company context |
| `password_reset_tokens` | Hashed, expiring, one-time password reset tokens | token_hash:char, expires_at:datetime, used_at:datetime, revoked_at:datetime |  |
| `activity_logs` | ประวัติกิจกรรมของผู้ใช้งานในระบบ | module:varchar, action:varchar, entity_type:varchar, entity_id:bigint, details:text, ip_address:varchar |  |
| `app_settings` | การตั้งค่าระดับระบบ | setting_value:varchar | ⚠️ ยังไม่มีโค้ดอ่าน (flag auth.reset_password_enabled) |

</details>

<a id="hr"></a>

## 2. เอกสาร HR (คำขอ / ลา / อนุมัติ / ประกาศ)

`employee_requests` เป็นตารางแม่; ตาราง `employee_request_*` ที่ PK = `request_id` เป็นความสัมพันธ์ 1:1 ตามชนิดเอกสาร (ห้ามยุบรวมกัน)

```mermaid
erDiagram
  employee_requests {
    bigint id PK
    bigint employee_user_id FK
    bigint department_id FK
    bigint manager_user_id FK
    bigint executive_user_id FK
    bigint policy_id FK
    bigint resubmitted_from_id FK
    bigint info_requested_by FK
  }
  employee_request_leave_details {
    bigint request_id PK
    bigint leave_type_id FK
  }
  employee_request_ot_details {
    bigint request_id PK
  }
  employee_request_timefix_details {
    bigint request_id PK
  }
  employee_request_outing_details {
    bigint request_id PK
  }
  employee_request_signatures {
    bigint id PK
    bigint request_id FK
    bigint signer_user_id FK
    bigint signature_file_id FK
  }
  employee_request_medical_certificates {
    bigint request_id PK
    bigint uploaded_by FK
  }
  employee_request_supporting_documents {
    bigint id PK
    bigint request_id FK
    bigint uploaded_by FK
  }
  employee_request_notifications {
    bigint id PK
    bigint recipient_user_id FK
    bigint request_id FK
  }
  employee_request_edit_logs {
    bigint id PK
    bigint request_id FK
    bigint edited_by FK
  }
  employee_request_email_approval_tokens {
    bigint id PK
    bigint request_id FK
    bigint approver_user_id FK
  }
  employee_request_rounds {
    bigint id PK
    bigint request_id FK
  }
  employee_request_sequences {
    bigint company_id PK
    varchar prefix PK
    smallint policy_year PK
  }
  leave_policies {
    bigint id PK
    bigint updated_by FK
  }
  leave_types {
    bigint id PK
  }
  document_flow_rules {
    bigint id PK
    bigint company_id FK
    bigint department_id FK
    bigint role_id FK
    bigint manager_user_id FK
    bigint executive_user_id FK
    bigint updated_by FK
  }
  document_flow_rule_targets {
    bigint rule_id PK
    enum scope PK
    bigint target_id PK
  }
  payslips {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint uploaded_by FK
  }
  tax_certificates {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint uploaded_by FK
  }
  tax_certificate_notifications {
    bigint id PK
    bigint recipient_user_id FK
    bigint tax_certificate_id FK
  }
  announcements {
    bigint id PK
    bigint company_id FK
    bigint author_id FK
  }
  announcement_attachments {
    bigint id PK
    bigint announcement_id FK
  }
  announcement_reads {
    bigint announcement_id PK
    bigint user_id PK
  }
  signature_images {
    bigint id PK
  }
  user_saved_signatures {
    bigint user_id PK
    bigint signature_file_id FK
  }
  announcements ||--o{ announcement_attachments : "announcement_id"
  announcements ||--o{ announcement_reads : "announcement_id"
  users ||--o{ announcement_reads : "user_id"
  users ||--o{ announcements : "author_id"
  companies ||--o{ announcements : "company_id"
  document_flow_rules ||--o{ document_flow_rule_targets : "rule_id"
  companies ||--o{ document_flow_rules : "company_id"
  departments ||--o{ document_flow_rules : "department_id"
  users ||--o{ document_flow_rules : "executive_user_id+manager_user_id+updated_by"
  roles ||--o{ document_flow_rules : "role_id"
  employee_requests ||--o{ employee_request_edit_logs : "request_id"
  users ||--o{ employee_request_edit_logs : "edited_by"
  employee_requests ||--o{ employee_request_email_approval_tokens : "request_id"
  users ||--o{ employee_request_email_approval_tokens : "approver_user_id"
  employee_requests ||--|| employee_request_leave_details : "request_id"
  leave_types ||--o{ employee_request_leave_details : "leave_type_id"
  employee_requests ||--|| employee_request_medical_certificates : "request_id"
  users ||--o{ employee_request_medical_certificates : "uploaded_by"
  employee_requests ||--o{ employee_request_notifications : "request_id"
  users ||--o{ employee_request_notifications : "recipient_user_id"
  employee_requests ||--|| employee_request_ot_details : "request_id"
  employee_requests ||--|| employee_request_outing_details : "request_id"
  employee_requests ||--o{ employee_request_rounds : "request_id"
  employee_requests ||--o{ employee_request_signatures : "request_id"
  signature_images ||--o{ employee_request_signatures : "signature_file_id"
  users ||--o{ employee_request_signatures : "signer_user_id"
  employee_requests ||--o{ employee_request_supporting_documents : "request_id"
  users ||--o{ employee_request_supporting_documents : "uploaded_by"
  employee_requests ||--|| employee_request_timefix_details : "request_id"
  departments ||--o{ employee_requests : "department_id"
  users ||--o{ employee_requests : "employee_user_id+executive_user_id+info_requested_by+manager_user_id"
  leave_policies ||--o{ employee_requests : "policy_id"
  employee_requests ||--o{ employee_requests : "resubmitted_from_id"
  users ||--o{ leave_policies : "updated_by"
  companies ||--o{ payslips : "company_id"
  users ||--o{ payslips : "uploaded_by+user_id"
  tax_certificates ||--o{ tax_certificate_notifications : "tax_certificate_id"
  users ||--o{ tax_certificate_notifications : "recipient_user_id"
  companies ||--o{ tax_certificates : "company_id"
  users ||--o{ tax_certificates : "uploaded_by+user_id"
  signature_images ||--o{ user_saved_signatures : "signature_file_id"
  users ||--|| user_saved_signatures : "user_id"
```

<details>
<summary>คอลัมน์ของแต่ละตาราง (ไม่รวม PK/FK และ audit fields)</summary>

| ตาราง | คำอธิบาย | คอลัมน์นอก key | หมายเหตุ |
|---|---|---|---|
| `employee_requests` | - | company_id:bigint, request_no:varchar, kind:enum, status:enum, revision_no:int, route_to:varchar, flow_json:text, start_date:date, end_date:date, days:decimal, reason:text, rejected_stage:enum, info_request_stage:enum, rejection_note:text, info_request_note:text, info_requested_at:datetime, submitted_at:datetime, resubmitted_at:datetime, decided_at:datetime, last_rejected_at:datetime, record_version:int | route_to เป็นคอลัมน์ตาย (0 ค่า, 0 refs) |
| `employee_request_leave_details` | รายละเอียดใบลา | by_hour:tinyint, start_time:time, end_time:time, hours:decimal, has_medical_certificate:tinyint, child_birth_date:date, compassionate_relation:varchar |  |
| `employee_request_ot_details` | - | day_type:enum, work_date:date, start_time:time, end_time:time, hours:decimal, task:varchar |  |
| `employee_request_timefix_details` | รายละเอียดขอแก้ไขเวลาเข้า-ออกงาน | fix_date:date, cause:enum, in_time:time, out_time:time |  |
| `employee_request_outing_details` | รายละเอียดขอออกนอกสถานที่ (วัตถุประสงค์อยู่ใน employee_requests.reason) | outing_date:date, out_time:time, back_time:time, place:varchar, company_name:varchar, address:text, province:varchar, district:varchar, subdistrict:varchar, postal_code:varchar, country:varchar, latitude:decimal, longitude:decimal, project_name:varchar, customer_name:varchar, customer_position:varchar, phone:varchar, work_details:text, remark:text |  |
| `employee_request_signatures` | ลายเซ็นและผลการอนุมัติของแต่ละขั้นตอน | stage:enum, action:enum, signer_name:varchar, note:text, signed_at:datetime |  |
| `employee_request_medical_certificates` | ไฟล์ใบรับรองแพทย์ของใบลา เก็บไฟล์ใน storage และ metadata ในฐานข้อมูล | stored_name:varchar, original_name:varchar, mime_type:varchar, file_size:bigint, file_hash:char, storage_path:varchar, disposal_status:enum, disposal_at:datetime, moved_at:datetime |  |
| `employee_request_supporting_documents` | ไฟล์เอกสารประกอบการลา เก็บไฟล์ใน storage และ metadata ในฐานข้อมูล | stored_name:varchar, original_name:varchar, mime_type:varchar, file_size:bigint, file_hash:char, storage_path:varchar, disposal_status:enum, disposal_at:datetime, moved_at:datetime |  |
| `employee_request_notifications` | การแจ้งเตือนในระบบที่เกี่ยวกับเอกสาร | event:enum, approval_stage:enum, is_read:tinyint, read_at:datetime, email_sent_at:datetime, email_status:enum, email_attempts:int, email_error:varchar |  |
| `employee_request_edit_logs` | ประวัติการแก้ไขวันลาโดย HR | old_start_date:date, old_end_date:date, old_days:decimal, new_start_date:date, new_end_date:date, new_days:decimal, note:varchar, edited_at:datetime |  |
| `employee_request_email_approval_tokens` | One-time approval tokens issued by email for employee request workflow | token_hash:char, stage:enum, action:enum, expires_at:datetime, used_at:datetime, revoked_at:datetime |  |
| `employee_request_rounds` | ประวัติรอบการพิจารณาที่ปิดแล้วของเอกสารฉบับเดิม ก่อนยื่นแก้ไข | round_no:int, close_action:enum, requested_stage:enum, request_info_note:text, rejected_stage:enum, rejection_note:text, submitted_at:datetime, rejected_at:datetime, resubmitted_at:datetime, request_snapshot:text, decisions_snapshot:text |  |
| `employee_request_sequences` | ตัวนับเลขที่เอกสารรายบริษัท/ประเภท/ปี | last_no:int |  |
| `leave_policies` | - | company_id:bigint, policy_year:smallint, year_start:date, year_end:date, lead_days_personal:smallint, lead_workdays_vacation:smallint, hours_per_day:decimal, hour_step:decimal, certificate_days:decimal, ot_max_hours:decimal, timefix_max_days_back:smallint, is_active:tinyint, emergency_max_days:decimal, ordain_max_days:smallint, compassionate_employee_max_days:smallint, compassionate_employee_paid_days:smallint, compassionate_spouse_parent_max_days:smallint, compassionate_spouse_parent_paid_days:smallint, maternity_max_days:smallint, childcare_max_days:smallint, childcare_pay_percent:tinyint, spouse_childbirth_max_days:smallint, spouse_childbirth_window_days:smallint |  |
| `leave_types` | ประเภทการลา | code:varchar, name_th:varchar, name_en:varchar, balance_bucket:enum, allow_by_hour:tinyint, sort_order:smallint, is_active:tinyint |  |
| `document_flow_rules` | กำหนดสิทธิ์ในการยื่นเอกสาร: แผนก/บทบาทยื่นแล้วไปให้ใครอนุมัติ | scope:enum, kind:varchar, first_stage:enum, require_manager_stage:tinyint, require_executive_stage:tinyint, require_hr_stage:tinyint, record_after_stage:enum, visible_in_records:tinyint, is_active:tinyint |  |
| `document_flow_rule_targets` | แผนก/บทบาทที่กฎ flow ครอบคลุม (หลาย target ต่อกฎ) | - |  |
| `payslips` | สลิปเงินเดือนของพนักงาน | period_year:smallint, period_month:tinyint, note:varchar, file_path:varchar, original_name:varchar, file_size:int, viewed_at:datetime |  |
| `tax_certificates` | หนังสือรับรองการหักภาษี ณ ที่จ่ายรายปี | tax_year:smallint, requested_at:datetime, request_reason:varchar, file_path:varchar, original_name:varchar, file_size:int |  |
| `tax_certificate_notifications` | การแจ้งเตือนคำขอหนังสือรับรองการหักภาษี ณ ที่จ่าย | is_read:tinyint, read_at:datetime |  |
| `announcements` | Company notices and policy updates | title:varchar, summary:varchar, content:text, category:enum, status:enum, expires_at:date, published_at:datetime |  |
| `announcement_attachments` | Files attached to company notices | stored_name:char, original_name:varchar, mime_type:varchar, file_size:int |  |
| `announcement_reads` | Employee read receipts for company notices | read_at:datetime |  |
| `signature_images` | ลายเซ็นที่จัดเก็บเพียงครั้งเดียวและใช้ร่วมกันผ่าน foreign key | content_hash:char, signature_image:text | คลังไฟล์ลายเซ็น (normalized) |
| `user_saved_signatures` | ลายเซ็นล่าสุดที่ผู้ใช้เลือกจดจำ | - |  |

</details>

<a id="project"></a>

## 3. Projects · PM · Survey

```mermaid
erDiagram
  project_types {
    bigint id PK
    bigint department_id FK
  }
  projects {
    bigint id PK
    bigint project_type_id FK
    bigint department_id FK
    bigint created_by FK
    bigint updated_by FK
    bigint deleted_by FK
  }
  pm_projects {
    bigint id PK
    bigint project_id FK
    bigint created_by FK
    bigint updated_by FK
    bigint deleted_by FK
  }
  pm_equipment {
    bigint id PK
    bigint pm_project_id FK
    bigint operator_1_id FK
    bigint operator_2_id FK
    bigint operator_3_id FK
    bigint created_by FK
    bigint updated_by FK
    bigint deleted_by FK
  }
  pm_equipment_uploads {
    bigint id PK
    bigint pm_equipment_id FK
    bigint uploaded_by FK
    bigint deleted_by FK
  }
  pm_equipment_work_details {
    bigint id PK
    bigint pm_equipment_id FK
    bigint created_by FK
    bigint updated_by FK
    bigint deleted_by FK
  }
  equipment_types {
    bigint id PK
  }
  surveys {
    bigint id PK
    bigint sign_file_id FK
  }
  survey_files {
    bigint id PK
    bigint survey_id FK
  }
  survey_contacts {
    bigint id PK
    bigint survey_id FK
  }
  survey_locations {
    bigint id PK
    bigint survey_id FK
    bigint postal_code_id FK
  }
  survey_fcp {
    bigint id PK
    bigint survey_id FK
    bigint overview_file_id FK
    bigint nameplate_file_id FK
    bigint inside_file_id FK
  }
  survey_equipment {
    bigint id PK
    bigint survey_id FK
    bigint equipment_type_id FK
    bigint photo_file_id FK
  }
  survey_logs {
    bigint id PK
    bigint survey_id FK
    bigint user_id FK
  }
  postal_codes {
    bigint id PK
  }
  users ||--o{ pm_equipment : "created_by+deleted_by+operator_1_id+operator_2_id+operator_3_id+updated_by"
  pm_projects ||--o{ pm_equipment : "pm_project_id"
  users ||--o{ pm_equipment_uploads : "deleted_by+uploaded_by"
  pm_equipment ||--o{ pm_equipment_uploads : "pm_equipment_id"
  users ||--o{ pm_equipment_work_details : "created_by+deleted_by+updated_by"
  pm_equipment ||--o{ pm_equipment_work_details : "pm_equipment_id"
  users ||--o{ pm_projects : "created_by+deleted_by+updated_by"
  projects ||--o{ pm_projects : "project_id"
  departments ||--o{ project_types : "department_id"
  users ||--o{ projects : "created_by+deleted_by+updated_by"
  departments ||--o{ projects : "department_id"
  project_types ||--o{ projects : "project_type_id"
  surveys ||--o{ survey_contacts : "survey_id"
  survey_files ||--o{ survey_equipment : "photo_file_id"
  surveys ||--o{ survey_equipment : "survey_id"
  equipment_types ||--o{ survey_equipment : "equipment_type_id"
  survey_files ||--o{ survey_fcp : "inside_file_id+nameplate_file_id+overview_file_id"
  surveys ||--|| survey_fcp : "survey_id"
  surveys ||--o{ survey_files : "survey_id"
  postal_codes ||--o{ survey_locations : "postal_code_id"
  surveys ||--|| survey_locations : "survey_id"
  surveys ||--o{ survey_logs : "survey_id"
  users ||--o{ survey_logs : "user_id"
  survey_files ||--o{ surveys : "sign_file_id"
```

<details>
<summary>คอลัมน์ของแต่ละตาราง (ไม่รวม PK/FK และ audit fields)</summary>

| ตาราง | คำอธิบาย | คอลัมน์นอก key | หมายเหตุ |
|---|---|---|---|
| `project_types` | ประเภทโครงการที่ผู้ใช้งานสามารถสร้างได้ | name:varchar, slug:varchar, is_active:tinyint |  |
| `projects` | ข้อมูลโครงการหลักทุกประเภท | encrypted_id:char, project_manager_name:varchar, customer_name:varchar, status:enum |  |
| `pm_projects` | รายละเอียดโครงการบำรุงรักษาเชิงป้องกัน | contract_no:varchar, site_title:varchar, site_name:varchar, projects_name:varchar, project_description:text, site_address:text, site_lat:decimal, site_lon:decimal, planned_start_date:date, planned_end_date:date, actual_start_date:date, actual_end_date:date, our_acceptance_name:varchar, customer_acceptance_name:varchar, project_status:enum | is_deleted ซ้ำกับ deleted_at |
| `pm_equipment` | อุปกรณ์แต่ละรายการภายใต้โครงการ PM | work_order_no:varchar, equipment_name:varchar, equipment_model:varchar, fault_symptom:text, remarks:text, priority:enum, work_order_status:enum, work_started_at:datetime, work_completed_at:datetime |  |
| `pm_equipment_uploads` | - | image_phase:enum, sort_order:tinyint, stored_name:varchar, original_name:varchar, mime_type:varchar, file_size:bigint, file_hash:char, storage_driver:varchar, storage_path:varchar, upload_note:varchar, active_sort_order:tinyint |  |
| `pm_equipment_work_details` | รายการสาเหตุ วิธีแก้ไข และผลการตรวจของอุปกรณ์ PM | section:enum, item_no:tinyint, item_content:text |  |
| `equipment_types` | ประเภทอุปกรณ์ใน Equipment Checklist | code:varchar, name:varchar, sort_order:smallint, is_active:tinyint |  |
| `surveys` | แบบสำรวจหน้างาน (ข้อมูลหลัก) — จังหวัดไม่เก็บซ้ำที่นี่ ให้อ่านจาก survey_locations | survey_no:varchar, survey_date:date, project_name:varchar, floors:smallint, visit_type:enum, status:enum, notes:text, surveyed_by:bigint, submitted_at:datetime |  |
| `survey_files` | ไฟล์รูปของแบบสำรวจ | purpose:enum, storage_path:varchar, original_name:varchar, mime_type:varchar, size_bytes:int |  |
| `survey_contacts` | ผู้ติดต่อหน้างาน | seq:tinyint, name:varchar, position:varchar, phone:varchar |  |
| `survey_locations` | ตำแหน่งและที่อยู่โครงการ | latitude:decimal, longitude:decimal, address_line:varchar, subdistrict_name:varchar, district_name:varchar, province_name:varchar, postal_code:char, country_code:char, google_maps_url:varchar |  |
| `survey_fcp` | ข้อมูลตู้ควบคุมระบบแจ้งเหตุเพลิงไหม้ (FCP) | brand:varchar, model:varchar, panel_type:varchar, cabinet_material:varchar, power_status:enum |  |
| `survey_equipment` | - | custom_name:varchar, is_present:tinyint, model:varchar, quantity:int, sort_order:smallint |  |
| `survey_logs` | ประวัติการเพิ่ม แก้ไข ลบ แบบสำรวจหน้างาน (ใช้แสดงในหน้าบันทึกกิจกรรม) | survey_no:varchar, project_name:varchar, action:enum, details:text, ip_address:varchar |  |
| `postal_codes` | ข้อมูลรหัสไปรษณีย์ตามข้อมูลกรมไปรษณีย์ | postal_code:char, district_name:varchar, city_name:varchar, province_name:varchar, country_code:char |  |

</details>

<a id="sales"></a>

## 4. Sales Activity

```mermaid
erDiagram
  sale_activity {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint created_by FK
    bigint submitted_by FK
    bigint current_approver_id FK
    bigint approved_by FK
    bigint rejected_by FK
    bigint info_requested_by FK
  }
  sale_activity_approval_logs {
    bigint id PK
    bigint activity_id FK
    bigint approver_id FK
  }
  users ||--o{ sale_activity : "approved_by+current_approver_id+created_by+info_requested_by+rejected_by+submitted_by+user_id"
  companies ||--o{ sale_activity : "company_id"
  sale_activity ||--o{ sale_activity_approval_logs : "activity_id"
  users ||--o{ sale_activity_approval_logs : "approver_id"
```

<details>
<summary>คอลัมน์ของแต่ละตาราง (ไม่รวม PK/FK และ audit fields)</summary>

| ตาราง | คำอธิบาย | คอลัมน์นอก key | หมายเหตุ |
|---|---|---|---|
| `sale_activity` | - | batch_id:bigint, item_no:int, activity_type:enum, status:enum, record_version:int, source_type:enum, source_id:bigint, rejection_reason:text, info_request_note:text, info_requested_at:datetime, info_requested_stage:enum, submitted_at:datetime, approved_at:datetime, rejected_at:datetime, activity_date:date, start_time:time, end_time:time, customer_company:varchar, address:text, project:varchar, customer_name:varchar, position:varchar, phone:varchar, details:text, notes:text |  |
| `sale_activity_approval_logs` | - | stage:enum, action:enum, note:text |  |

</details>

<a id="system"></a>

## 5. ตารางระบบ

```mermaid
erDiagram
  schema_migrations {
    varchar name PK
  }
  database_seeders {
    varchar name PK
  }
```

<details>
<summary>คอลัมน์ของแต่ละตาราง (ไม่รวม PK/FK และ audit fields)</summary>

| ตาราง | คำอธิบาย | คอลัมน์นอก key | หมายเหตุ |
|---|---|---|---|
| `schema_migrations` | - | applied_at:datetime |  |
| `database_seeders` | - | applied_at:datetime |  |

</details>

## หมายเหตุของซ้ำ/ของตาย (สรุป)

| กลุ่ม | ตาราง | สถานะ |
|---|---|---|
| โปรไฟล์พนักงาน | `employees` ↔ `company_users` | ซ้ำจริง — ลบ `employees` ได้หลังแก้ 3 read path + seeders |
| สิทธิ์ legacy | `roles`, `role_permissions`, `department_modules`, `user_*_overrides` | ซ้ำกับ `company_*` แต่ยังผูก login |
| Routing อนุมัติ | `approval_assignments` ↔ `document_flow_rules` | ซ้ำและ diverge — ต้องเลือก source of truth |
| ยังไม่ใช้ | `app_settings` | 0 code refs |
| คอลัมน์ตาย | `employee_requests.route_to` | 0 ค่า, 0 refs |
| Soft delete 2 กลไก | `pm_projects.is_deleted` + `deleted_at` | ใช้ `is_deleted` จริงในโค้ด PM |

> ตารางที่ว่างแต่มีโค้ดรองรับ (`announcements*`, `payslips`, `sale_activity*`, `tax_certificates*`, `projects`/`pm_*`, `surveys`/`survey_*`) ไม่ใช่ของเสีย — เป็นฟีเจอร์ที่ยังไม่เปิดใช้
