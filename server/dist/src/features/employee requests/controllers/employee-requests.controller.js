import fs from 'node:fs';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { db } from '../../../config/database.js';
import { httpError } from '../../../middleware/errors.js';
import { validateRequest, weekdaysBetween as weekdaysBetweenImported } from '../services/employee-requests.validation.js';
import { canActAtStage, nextRequestStatus } from '../services/approval-workflow.service.js';
import { logActivity } from '../../settings/activity/repositories/activity.repository.js';
import { avatarUrlOf } from '../../settings/users/middleware/avatar-upload.middleware.js';
import { deliverEmployeeRequestEmail } from '../../email/email.service.js';
import { inspectEmailApprovalToken, lockAndConsumeEmailApprovalToken, } from '../../email/email-approval.service.js';
import { emitNotificationChanged } from '../../realtime/notification-events.js';
import { medicalCertificateDirectory, supportingDocumentsDirectory, MEDICAL_CERTIFICATE_RETENTION_DAYS, moveMedicalCertificateToDisposal, moveSupportingDocumentToDisposal, } from '../middleware/medical-certificate-upload.middleware.js';
// โฟลเดอร์เก็บสำเนาไฟล์ลายเซ็น (บันทึกไว้ข้างนอกข้างเดียวกับใบรับรองแพทย์)
// เก็บแบบ "1 ไฟล์ต่อผู้ใช้" เหมือน avatars — เซ็นใหม่/เปลี่ยนลายเซ็น = เขียนทับไฟล์เดิม ไม่เก็บไฟล์ซ้ำ/ประวัติ
// หลักการยังเก็บข้อมูลต้นฉบับในฐานข้อมูล — ไฟล์ในดิสก์เป็นสำเนาเพื่อการตรวจสอบ/คลังไฟล์ ระบบทำงานไม่ขึ้นกับมัน
const signaturesDirectory = path.resolve(process.cwd(), 'storage', 'signatures');
// ชื่อไฟล์/โฟลเดอร์ที่ปลอดภัย (ตัดอักขระจัดไฟล์ทิ้ง เก็บตัวอักษร ตัวเลข ขีด _)
function safeSegment(value) {
    return value
        .trim()
        .replace(/[\\/:*?"<>|\s]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'unknown';
}
// เขียนไฟล์ลายเซ็น (base64) ลงดิสก์ — เขียนทับไฟล์เดิมของผู้ใช้เสมอ (ชื่อไฟล์คงที่ <ชื่อผู้ใช้>-<userId>.png)
// ลบไฟล์รูปแบบเก่า (มี timestamp ต่อท้าย) ของผู้ใช้เดียวกันทิ้งด้วย กันไฟล์ขยะตกค้าง
// สำเร็จหรือไม่ก็ไม่กระทบข้อมูลต้นฉบับในฐานข้อมูล
function writeSignatureFile(department, userName, userId, image) {
    try {
        // ถอดส่วนข้อมูลออกจาก data URL: "data:image/png;base64,xxxxx" → xxxxx
        const match = /^data:image\/\w+;base64,(.+)$/s.exec(image);
        if (!match)
            return;
        const folder = safeSegment(department ?? 'ไม่มีแผนก');
        const base = safeSegment(userName ?? '') || `user-${userId}`;
        const targetDirectory = path.join(signaturesDirectory, folder);
        mkdirSync(targetDirectory, { recursive: true });
        // ลบไฟล์ลายเซ็นเดิมของผู้ใช้นี้ทั้งหมด (รูปแบบใหม่ -<userId>.png และรูปแบบเก่า -<userId>-<timestamp>.png)
        // เทียบแบบยุบขีดซ้ำ (--) เป็นขีดเดียว เพื่อให้ match กับไฟล์เก่าที่ชื่อมีขีด/ช่องว่างหลายสไตล์
        const mine = `${base}-${userId}`;
        for (const entry of readdirSync(targetDirectory)) {
            if (!entry.endsWith('.png') && !entry.endsWith('.jpg') && !entry.endsWith('.jpeg'))
                continue;
            const normalized = entry.slice(0, entry.lastIndexOf('.')).replace(/-+/g, '-');
            const isMine = normalized === mine || /^-\d+$/.test(normalized.slice(mine.length));
            if (!isMine)
                continue;
            try {
                rmSync(path.join(targetDirectory, entry));
            }
            catch { /* ลบไม่ได้ข้ามไป */ }
        }
        writeFileSync(path.join(targetDirectory, `${mine}.png`), Buffer.from(String(match[1]), 'base64'));
    }
    catch {
        // ล้มเหลวไม่ถือว่า error หลัก — ระบบทำงานจากฐานข้อมูล
    }
}
// ใช้สิทธิ์เดิมของโมดูลเอกสาร + เพิ่ม 'จัดการนโยบายการลา' 1 รายการ (ต้อง seed ในตาราง permissions)
const PERM = {
    submit: 'ยื่นเอกสาร',
    review: 'พิจารณาเอกสาร',
    policy: 'จัดการนโยบายการลา',
    cancel: 'ยกเลิกเอกสาร',
    flow: 'กำหนดขั้นตอนการยื่นเอกสาร',
    notifications: 'จัดการการแจ้งเตือน',
    report: 'ดูรายงานออกนอกสถานที่',
};
const KINDS = ['leave', 'ot', 'timefix', 'outing'];
const PREFIX = { leave: 'LV', ot: 'OT', timefix: 'TF', outing: 'OUT' };
const SUPPORTING_DOCUMENT_LEAVE_TYPES = new Set([
    'compassionate_employee_family', 'compassionate_spouse_parent', 'childcare_after_maternity', 'spouse_childbirth',
]);
// คำขอที่ถูกส่งกลับ/ไม่อนุมัติจะจบที่ rejected แล้วให้ผู้ยื่นสร้างใบใหม่จากใบเดิม
const STATUSES = ['pending_mgr', 'pending_exec', 'pending_hr', 'approved', 'rejected', 'cancelled'];
const MAX_SIGNATURE_LENGTH = 200_000;
// บันทึกลายเซ็น: เก็บข้อมูลต้นฉบับในฐานข้อมูล (ผูกกับ content hash)
// และเขียนสำเนาไฟล์ลงดิสก์ storage/signatures/<แผนก>/<ชื่อผู้ใช้>-<userId>-<timestamp>.png เพื่อคลังไฟล์
export async function storeSignatureImage(conn, image, context) {
    const contentHash = createHash('sha256').update(image).digest('hex');
    const [result] = await conn.execute(`INSERT INTO signature_images (content_hash, signature_image) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, [contentHash, image]);
    if (context && context.userId !== undefined)
        writeSignatureFile(context.department, context.userName, context.userId, image);
    return Number(result.insertId);
}
async function deleteUnusedSignatureImage(conn, signatureFileId) {
    await conn.execute(`DELETE FROM signature_images
      WHERE id = ?
        AND NOT EXISTS (
          SELECT 1 FROM employee_request_signatures
           WHERE signature_file_id = ?
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_saved_signatures
           WHERE signature_file_id = ?
        )`, [signatureFileId, signatureFileId, signatureFileId]);
}
export async function rememberUserSignature(conn, userId, signatureFileId) {
    const [rows] = await conn.query('SELECT signature_file_id FROM user_saved_signatures WHERE user_id = ? FOR UPDATE', [userId]);
    const previousId = rows[0] ? Number(rows[0].signature_file_id) : null;
    await conn.execute(`INSERT INTO user_saved_signatures (user_id, signature_file_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE signature_file_id = VALUES(signature_file_id)`, [userId, signatureFileId]);
    if (previousId !== null && previousId !== signatureFileId) {
        await deleteUnusedSignatureImage(conn, previousId);
    }
}
const has = (req, name) => {
    return Boolean(req.user?.permissions.some((permission) => permission.name === name));
};
const need = (req, name) => { if (!has(req, name))
    throw httpError(403, 'ไม่มีสิทธิ์ดำเนินการกับเอกสาร'); };
const needDocumentModule = (req) => {
    const allowed = req.user && (req.user.isSystemAdmin
        || req.user.departmentModules.some((module) => module === 'documents' || module.startsWith('documents_') || module === 'report'));
    if (!allowed)
        throw httpError(403, 'ไม่มีสิทธิ์เข้าถึงเอกสาร');
};
// req.user มี company ในรูป { id, name, logoUrl } ตาม require-auth.middleware.ts
const companyIdOf = (req) => {
    const raw = req.user?.company?.id ?? req.user?.companyId;
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id < 1)
        throw httpError(403, 'ไม่พบริษัทของผู้ใช้');
    return id;
};
const todayBangkok = () => {
    const parts = new Intl.DateTimeFormat('en', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date());
    const part = (type) => parts.find((item) => item.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
};
const idParam = (req) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1)
        throw httpError(400, 'Invalid request id');
    return id;
};
// ทุกคำสั่งที่เปลี่ยนข้อมูลคำขอต้องส่งรุ่นที่ผู้ใช้เปิดอ่านมา
// เพื่อป้องกันการบันทึกทับข้อมูลใหม่ เมื่อมีคนอื่นแก้/พิจารณาระหว่างนั้น
const recordVersionOf = (req) => {
    const version = Number(req.body?.recordVersion);
    if (!Number.isSafeInteger(version) || version < 1) {
        throw httpError(400, 'ข้อมูลคำขอล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    }
    return version;
};
const staleRecordError = () => httpError(409, 'คำขอถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
// helper (วางใกล้ๆ const nz)
const parseFlowJson = (value) => {
    if (!value)
        return null;
    if (typeof value === 'object')
        return value;
    try {
        return JSON.parse(String(value));
    }
    catch {
        return null;
    }
};
const stageKeyOf = { pending_mgr: 'manager', pending_exec: 'executive', pending_hr: 'hr' };
// snapshot ของ flow ณ ตอนยื่น — เก็บลง flow_json เพื่อให้เอกสารเก่าแสดงขั้นตอนตามกฎที่ใช้ตอนยื่น แม้กฎจะถูกแก้ไปภายหลัง
const flowSnapshotOf = (flow) => {
    const stages = [flow.firstStage, ...flow.nextStages];
    return {
        manager: stages.includes('pending_mgr'),
        executive: stages.includes('pending_exec'),
        hr: stages.includes('pending_hr'),
        recordAfterStage: flow.recordAfterStage,
        visibleInRecords: flow.visibleInRecords !== false,
        stages,
    };
};
// snapshot ในรูปที่ frontend ใช้แสดงขั้นตอน (stages เป็น manager/executive/hr + ขั้นบันทึก)
const flowViewOf = (row) => {
    const snap = parseFlowJson(row?.flow_json);
    return snap && Array.isArray(snap.stages)
        ? {
            stages: snap.stages.map((s) => stageKeyOf[s]).filter(Boolean),
            recordAfterStage: snap.hr === true || snap.stages.includes('pending_hr') ? 'hr' : snap.recordAfterStage ?? null,
        }
        : null;
};
const nz = (value) => { const text = String(value ?? '').trim(); return text || null; };
const num = (value) => { const n = Number(value); return Number.isFinite(n) && String(value ?? '') !== '' ? n : null; };
const camel = (text) => text.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const withAvatarUrls = (row) => row && typeof row === 'object' ? {
    ...row,
    ...(row.employeeAvatarUrl !== undefined ? { employeeAvatarUrl: avatarUrlOf(row.employeeAvatarUrl) } : {}),
    ...(row.mgrSignerAvatarUrl !== undefined ? { mgrSignerAvatarUrl: avatarUrlOf(row.mgrSignerAvatarUrl) } : {}),
    ...(row.execSignerAvatarUrl !== undefined ? { execSignerAvatarUrl: avatarUrlOf(row.execSignerAvatarUrl) } : {}),
    ...(row.hrSignerAvatarUrl !== undefined ? { hrSignerAvatarUrl: avatarUrlOf(row.hrSignerAvatarUrl) } : {}),
    ...(row.signerAvatarUrl !== undefined ? { signerAvatarUrl: avatarUrlOf(row.signerAvatarUrl) } : {}),
} : row;
const camelize = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), value]));
export const checkSignature = (value, required) => {
    const image = String(value ?? '');
    if (!image) {
        if (required)
            throw httpError(400, 'กรุณาลงลายมือชื่อ');
        return null;
    }
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > MAX_SIGNATURE_LENGTH)
        throw httpError(400, 'ลายมือชื่อไม่ถูกต้อง');
    return image;
};
// ---------- นโยบาย ----------
const policyRow = (r) => ({
    id: r.id, year: r.policy_year, yearStart: r.year_start, yearEnd: r.year_end, expiryDate: r.year_end,
    leadPersonal: Number(r.lead_days_personal), leadVacation: Number(r.lead_workdays_vacation),
    hoursPerDay: Number(r.hours_per_day), hourStep: Number(r.hour_step), certDays: Number(r.certificate_days),
    otMax: Number(r.ot_max_hours), fixDays: Number(r.timefix_max_days_back),
    emergencyMaxDays: Number(r.emergency_max_days),
    ordainMaxDays: Number(r.ordain_max_days),
    compassionateEmployeeMaxDays: Number(r.compassionate_employee_max_days),
    compassionateEmployeePaidDays: Number(r.compassionate_employee_paid_days),
    compassionateSpouseParentMaxDays: Number(r.compassionate_spouse_parent_max_days),
    compassionateSpouseParentPaidDays: Number(r.compassionate_spouse_parent_paid_days),
    maternityMaxDays: Number(r.maternity_max_days),
    childcareMaxDays: Number(r.childcare_max_days),
    childcarePayPercent: Number(r.childcare_pay_percent),
    spouseChildbirthMaxDays: Number(r.spouse_childbirth_max_days),
    spouseChildbirthWindowDays: Number(r.spouse_childbirth_window_days),
});
const POLICY_SELECT = `SELECT id, policy_year, DATE_FORMAT(year_start,'%Y-%m-%d') AS year_start, DATE_FORMAT(year_end,'%Y-%m-%d') AS year_end,
  lead_days_personal, lead_workdays_vacation, hours_per_day, hour_step, certificate_days, ot_max_hours, timefix_max_days_back,
  emergency_max_days, ordain_max_days, compassionate_employee_max_days, compassionate_employee_paid_days,
  compassionate_spouse_parent_max_days, compassionate_spouse_parent_paid_days,
  maternity_max_days, childcare_max_days, childcare_pay_percent, spouse_childbirth_max_days, spouse_childbirth_window_days FROM leave_policies`;
async function loadPolicy(companyId, today) {
    const [rows] = await db.query(`${POLICY_SELECT} WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC LIMIT 1`, [companyId, today, today]);
    if (!rows[0])
        throw httpError(409, 'ยังไม่ได้ตั้งค่านโยบายการลา');
    return policyRow(rows[0]);
}
export async function policy(req, res) {
    needDocumentModule(req);
    res.json(await loadPolicy(companyIdOf(req), todayBangkok()));
}
export async function policyYears(req, res) {
    needDocumentModule(req);
    const [rows] = await db.query(`SELECT policy_year AS year, DATE_FORMAT(year_start,'%Y-%m-%d') AS yearStart,
            DATE_FORMAT(year_end,'%Y-%m-%d') AS yearEnd
       FROM leave_policies
      WHERE company_id = ?
      ORDER BY policy_year DESC`, [companyIdOf(req)]);
    res.json(rows.map((row) => ({ year: Number(row.year), yearStart: row.yearStart, yearEnd: row.yearEnd })));
}
export async function updatePolicy(req, res) {
    need(req, PERM.policy);
    const departmentName = String(req.user.department ?? '').trim().toLocaleLowerCase();
    if (!req.user.isSystemAdmin && departmentName !== 'hr div.')
        throw httpError(403, 'ไม่มีสิทธิ์จัดการนโยบายการลา');
    const companyId = companyIdOf(req), b = req.body ?? {};
    const year = Number(b.year), yearStart = String(b.yearStart ?? ''), yearEnd = String(b.yearEnd ?? '');
    if (!Number.isSafeInteger(year) || year < 1900 || year > 2200)
        throw httpError(400, 'ปีนโยบายไม่ถูกต้อง');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(yearStart) || !/^\d{4}-\d{2}-\d{2}$/.test(yearEnd) || yearEnd < yearStart)
        throw httpError(400, 'ช่วงปีการลาไม่ถูกต้อง');
    const fields = {
        leadPersonal: num(b.leadPersonal), leadVacation: num(b.leadVacation), hoursPerDay: num(b.hoursPerDay), hourStep: num(b.hourStep),
        certDays: num(b.certDays), otMax: num(b.otMax), fixDays: num(b.fixDays), emergencyMaxDays: num(b.emergencyMaxDays),
        ordainMaxDays: num(b.ordainMaxDays), compassionateEmployeeMaxDays: num(b.compassionateEmployeeMaxDays),
        compassionateEmployeePaidDays: num(b.compassionateEmployeePaidDays),
        compassionateSpouseParentMaxDays: num(b.compassionateSpouseParentMaxDays),
        compassionateSpouseParentPaidDays: num(b.compassionateSpouseParentPaidDays),
        maternityMaxDays: num(b.maternityMaxDays), childcareMaxDays: num(b.childcareMaxDays),
        childcarePayPercent: num(b.childcarePayPercent), spouseChildbirthMaxDays: num(b.spouseChildbirthMaxDays),
        spouseChildbirthWindowDays: num(b.spouseChildbirthWindowDays),
    };
    if (Object.values(fields).some((value) => value === null || value < 0))
        throw httpError(400, 'ค่านโยบายไม่ถูกต้อง');
    if (fields.emergencyMaxDays > 999.99)
        throw httpError(400, 'จำนวนวันลาพักร้อนฉุกเฉินสูงสุดต้องไม่เกิน 999.99 วัน');
    const specialDayFields = [
        fields.ordainMaxDays, fields.compassionateEmployeeMaxDays, fields.compassionateEmployeePaidDays,
        fields.compassionateSpouseParentMaxDays, fields.compassionateSpouseParentPaidDays,
        fields.maternityMaxDays, fields.childcareMaxDays, fields.spouseChildbirthMaxDays, fields.spouseChildbirthWindowDays,
    ];
    if (specialDayFields.some((value) => value === null || !Number.isInteger(value) || value > 999))
        throw httpError(400, 'จำนวนวันลาเฉพาะประเภทต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 999 วัน');
    if (!Number.isInteger(fields.childcarePayPercent) || fields.childcarePayPercent > 100)
        throw httpError(400, 'อัตราค่าจ้างระหว่างลาเลี้ยงดูบุตรต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 100 เปอร์เซ็นต์');
    if (fields.compassionateEmployeePaidDays > fields.compassionateEmployeeMaxDays)
        throw httpError(400, 'วันลาได้รับค่าจ้างต้องไม่เกินเพดานลาเมตตาจิตครอบครัวพนักงาน');
    if (fields.compassionateSpouseParentPaidDays > fields.compassionateSpouseParentMaxDays)
        throw httpError(400, 'วันลาได้รับค่าจ้างต้องไม่เกินเพดานลาเมตตาจิตบิดามารดาคู่สมรส');
    if (fields.hoursPerDay <= 0 || fields.hourStep <= 0)
        throw httpError(400, 'ชั่วโมงต่อวันและหน่วยการลาต้องมากกว่า 0');
    const [previousRows] = await db.query(`SELECT id, DATE_FORMAT(year_start, '%Y-%m-%d') AS year_start, DATE_FORMAT(year_end, '%Y-%m-%d') AS year_end,
       lead_days_personal, lead_workdays_vacation,
       hours_per_day, hour_step, certificate_days, ot_max_hours, timefix_max_days_back, emergency_max_days,
       ordain_max_days, compassionate_employee_max_days, compassionate_employee_paid_days,
       compassionate_spouse_parent_max_days, compassionate_spouse_parent_paid_days,
       maternity_max_days, childcare_max_days, childcare_pay_percent, spouse_childbirth_max_days, spouse_childbirth_window_days
     FROM leave_policies WHERE company_id = ? AND policy_year = ? LIMIT 1`, [companyId, year]);
    const previous = previousRows[0];
    const policyChanges = [
        { field: 'yearStart', from: previous?.year_start ?? null, to: yearStart },
        { field: 'yearEnd', from: previous?.year_end ?? null, to: yearEnd },
        { field: 'leadPersonal', from: previous ? Number(previous.lead_days_personal) : null, to: fields.leadPersonal },
        { field: 'leadVacation', from: previous ? Number(previous.lead_workdays_vacation) : null, to: fields.leadVacation },
        { field: 'hoursPerDay', from: previous ? Number(previous.hours_per_day) : null, to: fields.hoursPerDay },
        { field: 'hourStep', from: previous ? Number(previous.hour_step) : null, to: fields.hourStep },
        { field: 'certDays', from: previous ? Number(previous.certificate_days) : null, to: fields.certDays },
        { field: 'otMax', from: previous ? Number(previous.ot_max_hours) : null, to: fields.otMax },
        { field: 'fixDays', from: previous ? Number(previous.timefix_max_days_back) : null, to: fields.fixDays },
        { field: 'emergencyMaxDays', from: previous ? Number(previous.emergency_max_days) : null, to: fields.emergencyMaxDays },
        { field: 'ordainMaxDays', from: previous ? Number(previous.ordain_max_days) : null, to: fields.ordainMaxDays },
        { field: 'compassionateEmployeeMaxDays', from: previous ? Number(previous.compassionate_employee_max_days) : null, to: fields.compassionateEmployeeMaxDays },
        { field: 'compassionateEmployeePaidDays', from: previous ? Number(previous.compassionate_employee_paid_days) : null, to: fields.compassionateEmployeePaidDays },
        { field: 'compassionateSpouseParentMaxDays', from: previous ? Number(previous.compassionate_spouse_parent_max_days) : null, to: fields.compassionateSpouseParentMaxDays },
        { field: 'compassionateSpouseParentPaidDays', from: previous ? Number(previous.compassionate_spouse_parent_paid_days) : null, to: fields.compassionateSpouseParentPaidDays },
        { field: 'maternityMaxDays', from: previous ? Number(previous.maternity_max_days) : null, to: fields.maternityMaxDays },
        { field: 'childcareMaxDays', from: previous ? Number(previous.childcare_max_days) : null, to: fields.childcareMaxDays },
        { field: 'childcarePayPercent', from: previous ? Number(previous.childcare_pay_percent) : null, to: fields.childcarePayPercent },
        { field: 'spouseChildbirthMaxDays', from: previous ? Number(previous.spouse_childbirth_max_days) : null, to: fields.spouseChildbirthMaxDays },
        { field: 'spouseChildbirthWindowDays', from: previous ? Number(previous.spouse_childbirth_window_days) : null, to: fields.spouseChildbirthWindowDays },
    ].filter((change) => change.from !== change.to);
    await db.execute(`INSERT INTO leave_policies (company_id, policy_year, year_start, year_end, lead_days_personal, lead_workdays_vacation,
       hours_per_day, hour_step, certificate_days, ot_max_hours, timefix_max_days_back, emergency_max_days,
       ordain_max_days, compassionate_employee_max_days, compassionate_employee_paid_days,
       compassionate_spouse_parent_max_days, compassionate_spouse_parent_paid_days,
       maternity_max_days, childcare_max_days, childcare_pay_percent, spouse_childbirth_max_days, spouse_childbirth_window_days, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE year_start = VALUES(year_start), year_end = VALUES(year_end),
       lead_days_personal = VALUES(lead_days_personal), lead_workdays_vacation = VALUES(lead_workdays_vacation),
       hours_per_day = VALUES(hours_per_day), hour_step = VALUES(hour_step), certificate_days = VALUES(certificate_days),
       ot_max_hours = VALUES(ot_max_hours), timefix_max_days_back = VALUES(timefix_max_days_back),
       emergency_max_days = VALUES(emergency_max_days), ordain_max_days = VALUES(ordain_max_days),
       compassionate_employee_max_days = VALUES(compassionate_employee_max_days),
       compassionate_employee_paid_days = VALUES(compassionate_employee_paid_days),
       compassionate_spouse_parent_max_days = VALUES(compassionate_spouse_parent_max_days),
       compassionate_spouse_parent_paid_days = VALUES(compassionate_spouse_parent_paid_days),
       maternity_max_days = VALUES(maternity_max_days), childcare_max_days = VALUES(childcare_max_days),
       childcare_pay_percent = VALUES(childcare_pay_percent), spouse_childbirth_max_days = VALUES(spouse_childbirth_max_days),
       spouse_childbirth_window_days = VALUES(spouse_childbirth_window_days), updated_by = VALUES(updated_by)`, [companyId, year, yearStart, yearEnd, fields.leadPersonal, fields.leadVacation, fields.hoursPerDay, fields.hourStep,
        fields.certDays, fields.otMax, fields.fixDays, fields.emergencyMaxDays, fields.ordainMaxDays,
        fields.compassionateEmployeeMaxDays, fields.compassionateEmployeePaidDays, fields.compassionateSpouseParentMaxDays,
        fields.compassionateSpouseParentPaidDays, fields.maternityMaxDays, fields.childcareMaxDays, fields.childcarePayPercent,
        fields.spouseChildbirthMaxDays, fields.spouseChildbirthWindowDays, req.user.id]);
    const [rows] = await db.query(`${POLICY_SELECT} WHERE company_id = ? AND policy_year = ? LIMIT 1`, [companyId, year]);
    if (policyChanges.length > 0) {
        await logActivity({
            userId: req.user.id,
            module: 'documents',
            action: 'policy_updated',
            entityType: 'leave_policy',
            entityId: rows[0].id,
            details: { year, changes: policyChanges },
            ipAddress: req.ip,
        });
    }
    res.json(policyRow(rows[0]));
}
// ---------- ลายเซ็นที่จดจำไว้ ----------
export async function mySignature(req, res) {
    needDocumentModule(req);
    const [rows] = await db.query(`SELECT image.signature_image FROM user_saved_signatures saved
       JOIN signature_images image ON image.id = saved.signature_file_id
      WHERE saved.user_id = ? LIMIT 1`, [req.user.id]);
    res.json({ signature: rows[0]?.signature_image ?? '' });
}
export async function saveMySignature(req, res) {
    needDocumentModule(req);
    const image = checkSignature(req.body?.signature, true);
    if (!image)
        throw httpError(400, 'กรุณาลงลายมือชื่อ');
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const signatureFileId = await storeSignatureImage(conn, image, { department: req.user?.department, userName: req.user?.name, userId: req.user.id });
        await rememberUserSignature(conn, req.user.id, signatureFileId);
        await conn.commit();
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
    res.status(204).end();
}
// ---------- helper: manager ทุกคนในแผนกเห็น/อนุมัติใบลูกน้องได้ ----------
// แผนกที่ manager ที่ล็อกอินดูแลอยู่ (null ถ้าไม่ใช่ role manager) — ตอนใส่ใน SQL ใช้ `?? -1` เพื่อไม่ให้ match
const myManagedDeptId = async (conn, req) => {
    if (String(req.user.role?.name ?? '') !== 'manager')
        return null;
    const [rows] = await conn.query(`SELECT department_id FROM company_users WHERE user_id = ? AND company_id = ? AND membership_status = 'active' LIMIT 1`, [req.user.id, companyIdOf(req)]);
    return rows[0]?.department_id ? Number(rows[0].department_id) : null;
};
// ---------- รายการ / รายละเอียด ----------
export async function index(req, res) {
    needDocumentModule(req);
    const companyId = companyIdOf(req), me = req.user.id;
    // HR = มีสิทธิ์พิจารณา + อยู่แผนก HR Div. (กัน role user ที่โดนแถมสิทธิ์มองเห็นทั้งบริษัท)
    const isHr = has(req, PERM.review) && String(req.user?.department ?? '').trim().toLowerCase() === 'hr div.';
    const listRoleName = String(req.user.role?.name ?? '');
    const listIsExec = listRoleName === 'executive';
    const isAdmin = req.user.isSystemAdmin;
    const canViewCompanyCertificates = isAdmin || await isHrDivisionMember(me, companyId);
    const myDept = await myManagedDeptId(db, req);
    const status = String(req.query.status ?? 'all'), kind = String(req.query.kind ?? 'all'), awaitingMe = req.query.awaiting === 'me', mineOnly = req.query.mine === 'me';
    if (status !== 'all' && status !== 'pending' && !STATUSES.includes(status))
        throw httpError(400, 'Invalid status');
    if (!['all', 'leave', 'ot', 'other', ...KINDS].includes(kind))
        throw httpError(400, 'Invalid kind');
    const where = ['r.company_id = ?'], params = [companyId];
    // มองเห็น: admin/HR เห็นทั้งหมด · executive เห็นของตัวเอง, pending_exec และเอกสารที่ตนอนุมัติ · manager เห็นของตัวเอง + ที่ผูกกับตน + ทั้งแผนกที่ตนดูแล · คนอื่นเห็นของตัวเอง
    if (isAdmin) { /* ทุกเอกสาร */ }
    else if (isHr) { /* ทุกเอกสาร */ }
    else if (listIsExec) {
        where.push(`(r.employee_user_id = ? OR r.manager_user_id = ? OR r.status = 'pending_exec'
      OR EXISTS (
        SELECT 1 FROM employee_request_signatures signed
         WHERE signed.request_id = r.id AND signed.signer_user_id = ? AND signed.stage = 'executive' AND signed.action = 'approved'
      ))`);
        params.push(me, me, me);
    }
    else {
        where.push('(r.employee_user_id = ? OR r.manager_user_id = ? OR r.department_id = ?)');
        params.push(me, me, myDept ?? -1);
    }
    // ของตัวเองเท่านั้น (ปุ่มสลับ "ของตัวเอง" บนหน้าเอกสารรายบุคคล)
    if (mineOnly && !awaitingMe) {
        where.push('r.employee_user_id = ?');
        params.push(me);
    }
    if (status === 'pending')
        where.push(`r.status IN ('pending_mgr','pending_exec','pending_hr')`);
    else if (status !== 'all') {
        where.push('r.status = ?');
        params.push(status);
    }
    const employeeId = req.query.employeeId === undefined ? null : Number(req.query.employeeId);
    if (employeeId !== null) {
        if (!Number.isSafeInteger(employeeId) || employeeId < 1)
            throw httpError(400, 'Invalid employee id');
        where.push('r.employee_user_id = ?');
        params.push(employeeId);
    }
    if (kind === 'other')
        where.push(`r.kind IN ('timefix','outing')`);
    else if (kind !== 'all') {
        where.push('r.kind = ?');
        params.push(kind);
    }
    if (awaitingMe) {
        // status คือขั้นปัจจุบันที่ compute จาก flow snapshot แล้ว จึงไม่ต้องอ่าน JSON ใน SQL
        // (ฐาน production ใช้ MySQL 5.6 ซึ่งไม่มี JSON_EXTRACT)
        const execFilter = listIsExec ? `OR r.status = 'pending_exec'` : '';
        const hrFilter = isHr ? `OR r.status = 'pending_hr'` : '';
        where.push(`r.employee_user_id <> ? AND ((r.status = 'pending_mgr' AND (r.manager_user_id = ? OR r.department_id = ?)) ${execFilter} ${hrFilter})`);
        params.push(me, me, myDept ?? -1);
    }
    const [rows] = await db.query(`SELECT r.id, r.request_no, r.kind, r.status, r.record_version, r.days, r.reason, r.rejection_note, r.rejected_stage,
            r.info_request_stage, r.info_request_note, r.info_requested_by,
            DATE_FORMAT(r.info_requested_at,'%Y-%m-%dT%H:%i:%s') AS info_requested_at, r.submitted_at,
            r.revision_no, DATE_FORMAT(r.resubmitted_at,'%Y-%m-%dT%H:%i:%s') AS resubmitted_at,
            DATE_FORMAT(COALESCE(r.last_rejected_at, IF(r.status = 'rejected', r.decided_at, NULL)),'%Y-%m-%dT%H:%i:%s') AS last_rejected_at,
            (r.revision_no + IF(r.status = 'rejected', 1, 0)) AS rejection_count,
            COALESCE((SELECT COUNT(*) FROM employee_request_rounds info_round
                       WHERE info_round.request_id = r.id AND info_round.close_action = 'requested_info'), 0) AS info_request_count,
            previous.request_no AS resubmitted_from_request_no,
            DATE_FORMAT(r.start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(r.end_date,'%Y-%m-%d') AS end_date,
            r.employee_user_id, eu.name AS employee_name, eu.avatar_path AS employee_avatar_url, dep.name AS department_name,
            lt.code AS leave_type, ot.hours AS ot_hours, ot.task AS ot_task,
            outing.place AS place,
            (medical_certificate.request_id IS NOT NULL) AS medical_certificate_available,
            sm.signer_name AS mgr_signer_name, DATE_FORMAT(sm.signed_at,'%Y-%m-%d') AS mgr_signed_at,
            se.signer_name AS exec_signer_name, DATE_FORMAT(se.signed_at,'%Y-%m-%d') AS exec_signed_at,
            sh.signer_name AS hr_signer_name, DATE_FORMAT(sh.signed_at,'%Y-%m-%d') AS hr_signed_at,
            smi.signature_image AS mgr_signature_image, sei.signature_image AS exec_signature_image, shi.signature_image AS hr_signature_image,
            ss.signer_name AS submitter_name, ssi.signature_image AS submitter_signature_image,
            eu.avatar_path AS employee_avatar_url,
            smu.avatar_path AS mgr_signer_avatar_url, seu.avatar_path AS exec_signer_avatar_url, shu.avatar_path AS hr_signer_avatar_url
       FROM employee_requests r
       LEFT JOIN employee_requests previous ON previous.id = r.resubmitted_from_id
       JOIN users eu ON eu.id = r.employee_user_id
       LEFT JOIN departments dep ON dep.id = r.department_id
       LEFT JOIN employee_request_leave_details dl ON dl.request_id = r.id
       LEFT JOIN leave_types lt ON lt.id = dl.leave_type_id
       LEFT JOIN employee_request_ot_details ot ON ot.request_id = r.id
       LEFT JOIN employee_request_outing_details outing ON outing.request_id = r.id
       LEFT JOIN employee_request_medical_certificates medical_certificate ON medical_certificate.request_id = r.id
        LEFT JOIN employee_request_signatures sm ON sm.request_id = r.id AND sm.stage = 'manager' AND sm.action = 'approved'
       LEFT JOIN employee_request_signatures se ON se.request_id = r.id AND se.stage = 'executive' AND se.action = 'approved'
       LEFT JOIN employee_request_signatures sh ON sh.request_id = r.id AND sh.stage = 'hr' AND sh.action = 'approved'
       LEFT JOIN employee_request_signatures ss ON ss.request_id = r.id AND ss.stage = 'submitter' AND ss.action = 'submitted'
        LEFT JOIN signature_images smi ON smi.id = sm.signature_file_id
        LEFT JOIN signature_images sei ON sei.id = se.signature_file_id
        LEFT JOIN signature_images shi ON shi.id = sh.signature_file_id
        LEFT JOIN signature_images ssi ON ssi.id = ss.signature_file_id
        LEFT JOIN users smu ON smu.id = sm.signer_user_id
        LEFT JOIN users seu ON seu.id = se.signer_user_id
        LEFT JOIN users shu ON shu.id = sh.signer_user_id
      WHERE ${where.join(' AND ')}
      ORDER BY r.submitted_at DESC, r.id DESC LIMIT 1000`, params);
    res.json(rows.map((row) => withAvatarUrls({
        ...camelize(row),
        medicalCertificateAvailable: Boolean(row.medical_certificate_available)
            && (canViewCompanyCertificates || Number(row.employee_user_id) === me),
        days: row.days === null ? null : Number(row.days),
        otHours: row.ot_hours === null ? null : Number(row.ot_hours),
    })));
}
const DETAIL_SQL = {
    leave: `SELECT lt.code AS leave_type, dl.by_hour, TIME_FORMAT(dl.start_time,'%H:%i') AS start_time, TIME_FORMAT(dl.end_time,'%H:%i') AS end_time,
                 dl.hours, dl.has_medical_certificate, DATE_FORMAT(dl.child_birth_date,'%Y-%m-%d') AS child_birth_date,
                 dl.compassionate_relation
            FROM employee_request_leave_details dl JOIN leave_types lt ON lt.id = dl.leave_type_id WHERE dl.request_id = ?`,
    ot: `SELECT day_type, DATE_FORMAT(work_date,'%Y-%m-%d') AS date, TIME_FORMAT(start_time,'%H:%i') AS start_time,
              TIME_FORMAT(end_time,'%H:%i') AS end_time, hours, task FROM employee_request_ot_details WHERE request_id = ?`,
    timefix: `SELECT DATE_FORMAT(fix_date,'%Y-%m-%d') AS date, cause, TIME_FORMAT(in_time,'%H:%i') AS in_time,
                   TIME_FORMAT(out_time,'%H:%i') AS out_time FROM employee_request_timefix_details WHERE request_id = ?`,
    outing: `SELECT DATE_FORMAT(outing_date,'%Y-%m-%d') AS date, TIME_FORMAT(out_time,'%H:%i') AS out_time,
                  TIME_FORMAT(back_time,'%H:%i') AS back_time, place, company_name, address, province, district,
                  subdistrict, postal_code, country, latitude, longitude, project_name, customer_name,
                  customer_position, phone, work_details, remark
                                FROM employee_request_outing_details WHERE request_id = ?`,
};
async function isHrDivisionMember(userId, companyId) {
    const [rows] = await db.query(`SELECT 1 FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
      WHERE u.id = ? AND u.is_active = 1 AND u.deleted_at IS NULL
        AND LOWER(TRIM(d.name)) = 'hr div.' AND d.deleted_at IS NULL LIMIT 1`, [companyId, userId]);
    return rows.length > 0;
}
async function canViewMedicalCertificate(userId, ownerId, companyId, _roleName, requestId, canApproveRequest = false, isSystemAdmin = false) {
    if (isSystemAdmin || userId === ownerId
        || canApproveRequest
        || await isHrDivisionMember(userId, companyId))
        return true;
    if (requestId === undefined)
        return false;
    const [rows] = await db.query(`SELECT 1 FROM employee_request_signatures
      WHERE request_id = ? AND signer_user_id = ? AND action IN ('approved', 'rejected')
      LIMIT 1`, [requestId, userId]);
    return rows.length > 0;
}
export async function show(req, res) {
    needDocumentModule(req);
    const id = idParam(req), companyId = companyIdOf(req), me = req.user.id, isHr = has(req, PERM.review);
    const detailRoleName = String(req.user.role?.name ?? '');
    const detailIsExec = detailRoleName === 'executive';
    const detailIsAdmin = req.user.isSystemAdmin;
    const myDept = await myManagedDeptId(db, req);
    const [rows] = await db.query(`SELECT r.id, r.request_no, r.kind, r.status, r.record_version, r.days, r.reason, r.rejection_note, r.rejected_stage,
            r.info_request_stage, r.info_request_note, r.info_requested_by,
            DATE_FORMAT(r.info_requested_at,'%Y-%m-%dT%H:%i:%s') AS info_requested_at, r.submitted_at, r.decided_at,
            r.revision_no, DATE_FORMAT(r.resubmitted_at,'%Y-%m-%dT%H:%i:%s') AS resubmitted_at,
            DATE_FORMAT(COALESCE(r.last_rejected_at, IF(r.status = 'rejected', r.decided_at, NULL)),'%Y-%m-%dT%H:%i:%s') AS last_rejected_at,
            (r.revision_no + IF(r.status = 'rejected', 1, 0)) AS rejection_count,
            COALESCE((SELECT COUNT(*) FROM employee_request_rounds info_round
                       WHERE info_round.request_id = r.id AND info_round.close_action = 'requested_info'), 0) AS info_request_count,
            previous.request_no AS resubmitted_from_request_no,
            DATE_FORMAT(r.start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(r.end_date,'%Y-%m-%d') AS end_date,
            r.employee_user_id, r.manager_user_id, r.executive_user_id, r.department_id, r.flow_json, eu.name AS employee_name, eu.avatar_path AS employee_avatar_url, dep.name AS department_name
       FROM employee_requests r
       LEFT JOIN employee_requests previous ON previous.id = r.resubmitted_from_id
       JOIN users eu ON eu.id = r.employee_user_id LEFT JOIN departments dep ON dep.id = r.department_id
      WHERE r.id = ? AND r.company_id = ? LIMIT 1`, [id, companyId]);
    const row = rows[0];
    // manager ทุกคนในแผนกเดียวกับใบ (department_id snapshot ตอนยื่น) เห็น/อนุมัติขั้น manager ได้
    const isDeptMgr = Boolean(row) && myDept !== null && Number(row.department_id) === myDept;
    const [signedRows] = detailIsExec && row
        ? await db.query(`SELECT 1 FROM employee_request_signatures
          WHERE request_id = ? AND signer_user_id = ? AND stage = 'executive' AND action = 'approved' LIMIT 1`, [id, me])
        : [[]];
    const signedByMe = signedRows.length > 0;
    if (!row || !(detailIsAdmin || isHr || row.employee_user_id === me || row.manager_user_id === me || isDeptMgr
        || (detailIsExec && (row.status === 'pending_exec' || signedByMe))))
        throw httpError(404, 'Request not found');
    const detailSql = DETAIL_SQL[row.kind];
    if (!detailSql)
        throw httpError(404, 'Request not found');
    const [detailRows] = await db.query(detailSql, [id]);
    const detail = detailRows[0] ? camelize(detailRows[0]) : null;
    const [certificateRows] = await db.query(`SELECT request_id FROM employee_request_medical_certificates WHERE request_id = ? LIMIT 1`, [id]);
    const hrMemberIds = await findHrUserIds(db, companyId);
    const isHrMember = hrMemberIds.includes(me);
    const otherHrIds = await findHrUserIds(db, companyId, Number(row.employee_user_id));
    const isAdminFallback = detailIsAdmin && otherHrIds.length === 0;
    const isOwner = Number(row.employee_user_id) === me;
    const assignedManagerId = Number(row.manager_user_id ?? 0);
    const assignedExecutiveId = Number(row.executive_user_id ?? 0);
    const canApproveRequest = has(req, PERM.review) && !isOwner && ((row.status === 'pending_mgr' && (detailIsAdmin || (assignedManagerId > 0 ? assignedManagerId === me : isDeptMgr)))
        || (row.status === 'pending_exec' && (detailIsAdmin || (detailIsExec && (assignedExecutiveId <= 0 || assignedExecutiveId === me))))
        || (row.status === 'pending_hr' && ((isHrMember && !isAdminFallback) || isAdminFallback)));
    const canViewCertificate = await canViewMedicalCertificate(me, Number(row.employee_user_id), companyId, detailRoleName, id, canApproveRequest, req.user.isSystemAdmin);
    const hasCertificateFile = certificateRows.length > 0;
    const [supportingDocumentRows] = canViewCertificate
        ? await db.query(`SELECT id, original_name, mime_type, file_size
           FROM employee_request_supporting_documents
          WHERE request_id = ? AND disposal_status = 'active' ORDER BY id`, [id])
        : [[]];
    if (detail && row.kind === 'leave') {
        detail.supportingDocuments = supportingDocumentRows.map((item) => ({
            id: Number(item.id), originalName: item.original_name, mimeType: item.mime_type, fileSize: Number(item.file_size),
        }));
    }
    if (detail && row.kind === 'leave') {
        detail.byHour = Boolean(detail.byHour);
        detail.hasMedicalCertificate = canViewCertificate && hasCertificateFile;
        detail.medicalCertificateAvailable = canViewCertificate && hasCertificateFile;
    }
    const [signatures] = await db.query(`SELECT signature.stage, signature.action, signature.signer_name, image.signature_image, signature.note, signature.signed_at,
            signer.avatar_path AS signer_avatar_url
       FROM employee_request_signatures signature
       LEFT JOIN signature_images image ON image.id = signature.signature_file_id
       LEFT JOIN users signer ON signer.id = signature.signer_user_id
      WHERE signature.request_id = ? ORDER BY signature.signed_at, signature.id`, [id]);
    const isExec = detailIsExec;
    const { manager_user_id: _manager, executive_user_id: _exec, department_id: _dep, flow_json: _flow, ...publicRow } = row;
    res.json({
        ...camelize(publicRow), days: row.days === null ? null : Number(row.days), detail, signatures: signatures.map((sig) => withAvatarUrls(camelize(sig))),
        flow: flowViewOf(row),
        revisionNo: Number(row.revision_no ?? 0),
        rejectionCount: Number(row.revision_no ?? 0) + (row.status === 'rejected' ? 1 : 0),
        reviewHistory: await reviewHistoryOf(id),
        canViewMedicalCertificate: canViewCertificate,
        canApprove: canApproveRequest,
        // การแก้ไขข้อมูลคำขอทั่วไปไม่รวมใบลา
        // ใบลามีช่องทางแยกสำหรับ HR/admin เพื่อแก้เฉพาะช่วงวันลาและเก็บประวัติไว้
        canEdit: row.kind !== 'leave' && has(req, PERM.submit) && isOwner && row.status === 'pending_mgr',
        canCancel: has(req, PERM.cancel) && ((isOwner && (row.status === 'pending_mgr'
            || row.status === 'pending_exec'
            || (row.status === 'pending_hr' && row.manager_user_id === null)))
            || (myDept !== null && Number(row.department_id) === myDept
                && ['pending_mgr', 'pending_exec', 'pending_hr'].includes(row.status))
            || (isHrMember && ['pending_hr', 'approved'].includes(row.status))),
        // HR หรือ system admin แก้ช่วงวันลาได้เฉพาะใบของผู้อื่น
        canEditRequestDates: ['leave', 'outing'].includes(row.kind)
            && !['rejected', 'cancelled'].includes(row.status)
            && Number(row.employee_user_id) !== me
            && (isHrMember || detailIsAdmin),
        editLogs: ['leave', 'outing'].includes(row.kind) ? (await editLogsOf(id)) : [],
    });
}
// ---------- HR แก้ไขวันลา (เช่น เลื่อนวันพักร้อนที่ยื่นไว้แล้วไปเป็นวันใหม่) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const editLogsOf = async (requestId) => {
    const [rows] = await db.query(`SELECT DATE_FORMAT(log.old_start_date,'%Y-%m-%d') AS old_start_date, DATE_FORMAT(log.old_end_date,'%Y-%m-%d') AS old_end_date,
            log.old_days, DATE_FORMAT(log.new_start_date,'%Y-%m-%d') AS new_start_date, DATE_FORMAT(log.new_end_date,'%Y-%m-%d') AS new_end_date,
            log.new_days, log.note, DATE_FORMAT(log.edited_at,'%Y-%m-%dT%H:%i:%s') AS edited_at, editor.name AS editor_name
       FROM employee_request_edit_logs log LEFT JOIN users editor ON editor.id = log.edited_by
      WHERE log.request_id = ? ORDER BY log.edited_at DESC, log.id DESC LIMIT 50`, [requestId]);
    return rows.map((row) => ({ ...camelize(row), oldDays: Number(row.old_days), newDays: Number(row.new_days) }));
};
// ---------- ประวัติการพิจารณาหลายรอบ (รอบที่ส่งกลับให้ผู้ยื่นแก้ไข) ----------
// เก็บ snapshot ไว้ตอนยื่นแก้ไข เพราะตารางลายเซ็นมี 1 แถวต่อขั้น (unique request_id+stage)
// จึงต้องเก็บผลของรอบเดิมไว้ก่อนเริ่มรอบใหม่ เพื่อให้ตรวจสอบย้อนหลังได้ครบ
const reviewHistoryOf = async (requestId) => {
    const [rows] = await db.query(`SELECT round_no, close_action, requested_stage, request_info_note, rejected_stage, rejection_note,
            DATE_FORMAT(submitted_at,'%Y-%m-%dT%H:%i:%s') AS submitted_at,
            DATE_FORMAT(rejected_at,'%Y-%m-%dT%H:%i:%s') AS rejected_at,
            DATE_FORMAT(resubmitted_at,'%Y-%m-%dT%H:%i:%s') AS resubmitted_at,
            request_snapshot, decisions_snapshot
       FROM employee_request_rounds
      WHERE request_id = ? ORDER BY round_no, id`, [requestId]);
    return rows.map((row) => {
        const snapshot = parseFlowJson(row.request_snapshot) ?? null;
        const decisions = parseFlowJson(row.decisions_snapshot);
        return {
            roundNo: Number(row.round_no),
            closeAction: row.close_action ?? 'rejected',
            requestedStage: row.requested_stage ?? null,
            requestInfoNote: row.request_info_note ?? null,
            rejectedStage: row.rejected_stage ?? null,
            rejectionNote: row.rejection_note ?? null,
            submittedAt: row.submitted_at,
            rejectedAt: row.rejected_at,
            resubmittedAt: row.resubmitted_at,
            request: snapshot,
            decisions: Array.isArray(decisions) ? decisions : [],
        };
    });
};
export async function updateRequestDates(req, res) {
    needDocumentModule(req);
    const id = idParam(req), companyId = companyIdOf(req), me = req.user.id;
    const expectedVersion = recordVersionOf(req);
    // เฉพาะสมาชิก HR Div. หรือ admin — แก้ใบของตัวเองไม่ได้
    const hrMemberIds = await findHrUserIds(db, companyId);
    const isAdmin = req.user.isSystemAdmin;
    if (!hrMemberIds.includes(me) && !isAdmin)
        throw httpError(403, 'ไม่มีสิทธิ์แก้ไขวันลา');
    const from = String(req.body?.from ?? ''), to = String(req.body?.to ?? ''), note = nz(req.body?.note);
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || to < from)
        throw httpError(400, 'ช่วงวันลาไม่ถูกต้อง');
    if (note && note.length > 500)
        throw httpError(400, 'เหตุผลยาวเกิน 500 ตัวอักษร');
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(`SELECT id, request_no, kind, status, record_version, days, DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date, employee_user_id
         FROM employee_requests WHERE id = ? AND company_id = ? FOR UPDATE`, [id, companyId]);
        const row = rows[0];
        if (!row)
            throw httpError(404, 'Request not found');
        if (!['leave', 'outing'].includes(row.kind))
            throw httpError(400, 'แก้ไขวันที่ได้เฉพาะใบลาและคำขอออกนอกสถานที่');
        if (['rejected', 'cancelled'].includes(row.status))
            throw httpError(409, 'เอกสารไม่อนุมัติ/ถูกยกเลิกแล้ว แก้ไขไม่ได้');
        if (Number(row.employee_user_id) === me)
            throw httpError(403, 'ไม่สามารถแก้ไขใบลาของตนเองได้');
        if (Number(row.record_version) !== expectedVersion)
            throw staleRecordError();
        const diffDaysOf = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
        let newDays = row.days === null ? null : Number(row.days);
        if (row.kind === 'leave') {
            // คำนวณจำนวนวันใหม่ตามประเภทการลาเดิม
            const [detailRows] = await conn.query(`SELECT lt.code AS leave_type_code, lt.allow_by_hour, lt.balance_bucket, dl.by_hour, dl.hours
           FROM employee_request_leave_details dl JOIN leave_types lt ON lt.id = dl.leave_type_id
          WHERE dl.request_id = ? LIMIT 1`, [id]);
            const detail = detailRows[0];
            if (!detail)
                throw httpError(404, 'Request not found');
            if (detail.balance_bucket === 'other' || detail.balance_bucket === 'none') {
                // ลาพิเศษ (บวช/คลอด ฯลฯ) นับปฏิทินรวมวันเสาร์อาทิตย์ เหมือนตอนยื่น
                newDays = detail.leave_type_code === 'compassionate_employee_family' || detail.leave_type_code === 'compassionate_spouse_parent'
                    ? weekdaysBetweenImported(from, to) // ลาเมตตาจิตนับเฉพาะวันทำการ (ตัดเสาร์-อาทิตย์)
                    : diffDaysOf(from, to) + 1;
            }
            else if (detail.by_hour) {
                newDays = Number(row.days); // ลาเป็นชั่วโมง — เลื่อนวันไม่เปลี่ยนจำนวนชั่วโมง
            }
            else {
                // ลากิจ/พักร้อน/ป่วย นับเฉพาะวันทำการ (ตัดวันเสาร์-อาทิตย์) เหมือนตอนยื่น
                const total = diffDaysOf(from, to);
                let count = 0;
                for (let i = 0; i <= total; i += 1) {
                    const dow = new Date(Date.parse(`${from}T00:00:00Z`) + i * 86400000).getUTCDay();
                    if (dow !== 0 && dow !== 6)
                        count += 1;
                }
                newDays = count;
            }
            if (!(newDays > 0))
                throw httpError(400, 'ช่วงวันใหม่ต้องมีอย่างน้อย 1 วันทำการ');
        }
        await conn.execute(`UPDATE employee_requests
          SET start_date = ?, end_date = ?, days = ?, record_version = record_version + 1
        WHERE id = ? AND company_id = ? AND record_version = ?`, [from, to, newDays === null ? null : Number(newDays.toFixed(2)), id, companyId, expectedVersion]);
        await conn.execute(`INSERT INTO employee_request_edit_logs
        (request_id, edited_by, old_start_date, old_end_date, old_days, new_start_date, new_end_date, new_days, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, me, row.start_date, row.end_date, row.days, from, to, newDays === null ? null : Number(newDays.toFixed(2)), note || null]);
        if (row.kind === 'outing') {
            // คำขอออกนอกสถานที่จาก SALE ใช้ข้อมูลต้นฉบับเดียวกัน จึงเลื่อนวันที่ตามไปด้วย
            await conn.execute(`UPDATE employee_request_outing_details SET outing_date = ? WHERE request_id = ?`, [from, id]);
            await conn.execute(`UPDATE sale_activity SET activity_date = ?, record_version = record_version + 1
          WHERE source_type = 'document' AND source_id = ? AND company_id = ?`, [from, id, companyId]);
        }
        // แจ้งเตือนพนักงานเจ้าของใบว่า HR แก้ไขวันลาแล้ว
        const notificationIds = await notify(conn, [Number(row.employee_user_id)], id, row.kind === 'outing' ? 'outing_dates_edited' : 'leave_dates_edited');
        await conn.commit();
        void publishEmployeeRequestNotificationChanges(notificationIds, companyId)
            .catch((error) => console.error('Unable to publish employee request notification event', error));
        await logActivity({
            userId: me, module: 'documents', action: row.kind === 'outing' ? 'outing_dates_edited' : 'leave_dates_edited', entityType: 'employee_request', entityId: id,
            details: { requestNo: row.request_no, kind: row.kind, from: row.start_date, to: row.end_date, days: row.days, newFrom: from, newTo: to, newDays },
            ipAddress: req.ip,
        });
        res.json({ id, from, to, days: newDays === null ? null : Number(newDays.toFixed(2)), recordVersion: expectedVersion + 1 });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}
// ชื่อเดิมสำหรับโค้ดภายใน/ไคลเอนต์เก่า
export const updateLeaveDates = updateRequestDates;
// ---------- แจ้งเตือน ----------
const approvalStageForStatus = (status) => status === 'pending_mgr' ? 'manager'
    : status === 'pending_exec' ? 'executive' : status === 'pending_hr' ? 'hr' : null;
const notify = async (conn, userIds, requestId, event, approvalStage = null) => {
    const ids = [...new Set(userIds)].filter((userId) => Number.isSafeInteger(userId));
    const notificationIds = [];
    for (const userId of ids) {
        const [result] = await conn.execute(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event, approval_stage) VALUES (?, ?, ?, ?)`, [userId, requestId, event, approvalStage]);
        notificationIds.push(Number(result.insertId));
    }
    return notificationIds;
};
export async function publishEmployeeRequestNotificationChanges(notificationIds, companyId) {
    const ids = [...new Set(notificationIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!ids.length)
        return;
    const [rows] = await db.query(`SELECT DISTINCT n.recipient_user_id AS recipientUserId
       FROM employee_request_notifications n
       JOIN employee_requests r ON r.id = n.request_id
      WHERE r.company_id = ? AND n.id IN (${ids.map(() => '?').join(',')})`, [companyId, ...ids]);
    emitNotificationChanged(rows.map((row) => Number(row.recipientUserId)));
}
export async function publishEmployeeRequestRecipientChanges(requestId, companyId, recipientIds) {
    const ids = [...new Set(recipientIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!ids.length)
        return;
    const [rows] = await db.query(`SELECT DISTINCT n.recipient_user_id AS recipientUserId
       FROM employee_request_notifications n
       JOIN employee_requests r ON r.id = n.request_id
      WHERE r.id = ? AND r.company_id = ?
        AND n.recipient_user_id IN (${ids.map(() => '?').join(',')})`, [requestId, companyId, ...ids]);
    emitNotificationChanged(rows.map((row) => Number(row.recipientUserId)));
}
const deliverNotificationsSafely = async (notificationIds) => {
    await Promise.all(notificationIds.map(async (notificationId) => {
        try {
            await deliverEmployeeRequestEmail(notificationId);
        }
        catch {
            console.error(`Email notification ${notificationId} could not be processed`);
        }
    }));
};
// ---------- ยื่นเอกสาร ----------
// ทีม HR: ทุก active user ในแผนก 'HR Div.' ของบริษัทนี้
// excludeUserId = ผู้ยื่น (HR อนุมัติเอกสารของตัวเองไม่ได้ — ต้องให้ HR อีกคนเซ็น)
const findHrUserIds = async (conn, companyId, excludeUserId) => {
    const [rows] = await conn.query(`SELECT DISTINCT u.id FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id AND d.name = 'HR Div.' AND d.deleted_at IS NULL
      WHERE u.is_active = 1 AND u.deleted_at IS NULL
        AND u.id <> COALESCE(?, -1)`, [companyId, excludeUserId ?? null]);
    return rows.map((row) => Number(row.id));
};
// ผู้ประกอบการของบริษัทนี้
const findExecUserIds = async (conn, companyId) => {
    const [rows] = await conn.query(`SELECT u.id FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       JOIN company_user_roles cur ON cur.company_id = cu.company_id AND cur.company_user_id = cu.id
       JOIN company_roles r ON r.id = cur.company_role_id AND r.company_id = cu.company_id AND r.name = 'executive' AND r.deleted_at IS NULL
      WHERE u.is_active = 1 AND u.deleted_at IS NULL`, [companyId]);
    return rows.map((row) => Number(row.id));
};
// ผู้จัดการอัตโนมัติของแผนก ใช้เมื่อ Flow Rule เปิดขั้น manager แต่ไม่ได้ระบุผู้อนุมัติเอง
const findDepartmentManagerId = async (conn, departmentId, submitterId) => {
    if (!departmentId)
        return null;
    const [rows] = await conn.query(`SELECT u.id FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.department_id = ? AND cu.membership_status = 'active'
       JOIN company_user_roles cur ON cur.company_id = cu.company_id AND cur.company_user_id = cu.id
       JOIN company_roles r ON r.id = cur.company_role_id AND r.company_id = cu.company_id AND r.name = 'manager' AND r.deleted_at IS NULL
      WHERE u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?
      ORDER BY u.id LIMIT 1`, [departmentId, submitterId]);
    return rows[0] ? Number(rows[0].id) : null;
};
// manager ทุกคนในแผนก (ไว้แจ้งเตือนตอนยื่น)
const findDeptManagerIds = async (conn, companyId, departmentId, excludeUserId) => {
    if (!departmentId)
        return [];
    const [rows] = await conn.query(`SELECT u.id FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.department_id = ? AND cu.membership_status = 'active'
       JOIN company_user_roles cur ON cur.company_id = cu.company_id AND cur.company_user_id = cu.id
       JOIN company_roles r ON r.id = cur.company_role_id AND r.company_id = cu.company_id AND r.name = 'manager' AND r.deleted_at IS NULL
      WHERE u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?`, [companyId, departmentId, excludeUserId]);
    return rows.map((row) => Number(row.id));
};
// ขั้นแรกตาม role + แผนกของผู้ยื่นสำหรับ flow เริ่มต้น
const firstStage = (user, managerUserId) => {
    const role = String(user.role_name ?? '').trim().toLowerCase();
    if (role === 'executive')
        return 'pending_hr';
    if (user.isHrDept)
        return 'pending_exec';
    // Admin ที่ยื่นในนามแผนกต้องใช้ flow เดียวกับพนักงานของแผนกนั้น
    // จึงเข้าผู้จัดการเมื่อแผนกมีผู้จัดการ และข้ามไป HR เฉพาะกรณีไม่มีผู้จัดการจริง
    if (role === 'user' || role === 'admin')
        return managerUserId ? 'pending_mgr' : 'pending_hr';
    return 'pending_exec';
};
// ---------- กำหนดสิทธิ์ในการยื่นเอกสาร (Flow Rules) ----------
// กฎที่แอดมิน/HR ตั้งในหน้า "กำหนดสิทธิ์การยื่นเอกสาร" — ระบุว่าแผนก/บทบาทไหนยื่นแล้วส่งไปให้ใครอนุมัติ
// เอกสารจะเก็บ snapshot ของ flow ที่ใช้ (flow JSON) ไว้ที่ตัวเอกสาร เพื่อให้ขั้นถัดไปตามกฎเดิมแม้กฎถูกแก้ภายหลัง
const FLOW_KINDS = [...KINDS, 'all'];
const FLOW_DEFAULT = {
    managerUserId: null, executiveUserId: null,
    requireManagerStage: true, requireExecutiveStage: false, requireHrStage: true,
    recordAfterStage: null, visibleInRecords: true,
};
const defaultFlowFor = (user) => {
    const role = String(user.role_name ?? '').trim().toLowerCase();
    const isHrSubmitter = role === 'hr' || Boolean(Number(user.isHrDept));
    if (role === 'executive') {
        return { requireManagerStage: false, requireExecutiveStage: false, requireHrStage: true };
    }
    if (role === 'manager' || isHrSubmitter) {
        return { requireManagerStage: false, requireExecutiveStage: true, requireHrStage: true };
    }
    return { requireManagerStage: true, requireExecutiveStage: false, requireHrStage: true };
};
const optionalUserId = (value) => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const flowRuleRow = (r) => ({
    scope: String(r.scope), departmentId: r.department_id === null ? null : Number(r.department_id),
    roleId: r.role_id === null ? null : Number(r.role_id), kind: String(r.kind),
    targetIds: Array.isArray(r.targetIds)
        ? r.targetIds.map((value) => Number(value)).filter((value) => Number.isSafeInteger(value))
        : [],
    roleIds: Array.isArray(r.roleIds)
        ? r.roleIds.map((value) => Number(value)).filter((value) => Number.isSafeInteger(value))
        : [],
    firstStage: String(r.first_stage),
    managerUserId: optionalUserId(r.manager_user_id),
    executiveUserId: optionalUserId(r.executive_user_id),
    requireManagerStage: Boolean(Number(r.require_manager_stage)),
    requireExecutiveStage: Boolean(Number(r.require_executive_stage)),
    requireHrStage: Boolean(Number(r.require_hr_stage)),
    recordAfterStage: (r.record_after_stage === null || r.record_after_stage === undefined) ? null : String(r.record_after_stage),
    visibleInRecords: r.visible_in_records === undefined ? true : Boolean(Number(r.visible_in_records)),
});
// เลือกกฎที่ match ผู้ยื่น + ประเภทเอกสาร (kind เจาะจงกว่า all; กฎที่ระบุทั้งแผนก+บทบาทเจาะจงที่สุด)
// กฎหนึ่งระบุกลุ่มได้: targetIds (แผนก หรือ บทบาทหลัก ตาม scope), roleIds (กรองบทบาทเพิ่ม) — ว่าง = ไม่จำกัด
const matchFlowRule = (rules, user, kind) => {
    const deptId = Number(user.department_id ?? -1);
    const userRoleId = Number(user.role_id ?? -1);
    const inList = (list, id) => list.length === 0 || list.includes(id);
    const matches = rules.filter((rule) => (rule.kind === 'all' || rule.kind === kind) && (rule.scope === 'department'
        ? inList(rule.targetIds, deptId) && inList(rule.roleIds, userRoleId)
        : rule.targetIds.includes(userRoleId) && inList(rule.roleIds, userRoleId)));
    // เจาะจงมากขึ้นได้คะแนนมากกว่า: ระบุแผนก > ระบุบทบาท > kind เจาะจง
    const rank = (rule) => (rule.scope === 'department' ? 2 : 1) * 4 + (rule.kind === kind ? 2 : 0)
        + (rule.scope === 'department' && rule.targetIds.length ? 1 : 0) + (rule.roleIds.length ? 1 : 0);
    return matches.sort((left, right) => rank(right) - rank(left))[0] ?? null;
};
// คำนวณ flow ทั้งหมดของเอกสาร: ขั้นแรก + ลำดับขั้นที่เหลือ + ผู้อนุมัติที่กำหนดเอง
const computeFlow = (rule, user, deptManagerId) => {
    const managerUserId = rule?.managerUserId ?? deptManagerId;
    const executiveUserId = rule?.executiveUserId ?? null;
    const defaults = defaultFlowFor(user);
    const mgr = Boolean(rule ? rule.requireManagerStage : defaults.requireManagerStage);
    const exec = Boolean(rule ? rule.requireExecutiveStage : defaults.requireExecutiveStage);
    const hr = Boolean(rule ? rule.requireHrStage : defaults.requireHrStage);
    let first;
    if (!rule || rule.firstStage === 'default')
        first = firstStage(user, managerUserId);
    else
        first = rule.firstStage;
    const stages = [];
    if (mgr)
        stages.push('pending_mgr');
    if (exec)
        stages.push('pending_exec');
    if (hr)
        stages.push('pending_hr');
    if (stages.length === 0)
        stages.push('pending_hr');
    if (!stages.includes(first))
        first = stages[0];
    const nextStages = stages.slice(stages.indexOf(first) + 1);
    // ถ้าต้องผ่าน HR ให้จบและบันทึกหลัง HR เท่านั้น
    const lastStage = stages[stages.length - 1];
    const stageToStatus = { manager: 'pending_mgr', executive: 'pending_exec', hr: 'pending_hr' };
    const recordAfterStage = hr
        ? 'hr'
        : rule?.recordAfterStage && stages.includes(stageToStatus[rule.recordAfterStage])
            ? rule.recordAfterStage
            : { manager: 'manager', executive: 'executive', hr: 'hr' }[lastStage === 'pending_mgr' ? 'manager' : lastStage === 'pending_exec' ? 'executive' : 'hr'];
    return {
        firstStage: first,
        nextStages,
        recordAfterStage,
        managerUserId: stages.includes('pending_mgr') ? managerUserId : null,
        executiveUserId: stages.includes('pending_exec') ? executiveUserId : null,
        visibleInRecords: rule?.visibleInRecords ?? true,
    };
};
// ใช้คำนวณ Flow เดียวกับการยื่นเอกสารปกติ สำหรับโมดูลที่สร้างคำขอ
// employee_requests จากภายในระบบ (เช่น บันทึกการทำงาน SALE นอกสถานที่)
// เพื่อไม่ให้แต่ละโมดูลกำหนด pending_* แยกกันจน Flow ไม่ตรงกัน
export async function resolveEmployeeRequestFlow(conn, companyId, user, kind) {
    const deptManagerId = await findDepartmentManagerId(conn, user.department_id, Number(user.id));
    const flowRule = await loadFlowRule(conn, companyId, user, kind);
    const flow = computeFlow(flowRule, user, deptManagerId);
    return {
        ...flow,
        flowJson: JSON.stringify(flowSnapshotOf(flow)),
    };
}
// ลำดับขั้นที่แสดงใน UI (ขั้นแรก → ขั้นสุดท้าย) ตามกฎหรือ flow เริ่มต้น
const stepsOf = (rule) => {
    const stages = [];
    if (rule.requireManagerStage)
        stages.push('pending_mgr');
    if (rule.requireExecutiveStage)
        stages.push('pending_exec');
    if (rule.requireHrStage)
        stages.push('pending_hr');
    if (stages.length === 0)
        stages.push('pending_hr');
    let first;
    if (rule.firstStage === 'default')
        first = stages[0];
    else
        first = rule.firstStage;
    if (!stages.includes(first))
        first = stages[0];
    return {
        stages: stages.slice(stages.indexOf(first)),
        recordAfterStage: rule.requireHrStage
            ? 'hr'
            : rule.recordAfterStage ?? (stages[stages.length - 1] === 'pending_mgr' ? 'manager' : stages[stages.length - 1] === 'pending_exec' ? 'executive' : 'hr'),
    };
};
async function loadFlowRule(conn, companyId, user, kind) {
    const [rules] = await conn.query(`SELECT rule.id, rule.scope, rule.department_id, rule.role_id, rule.kind, rule.first_stage,
            rule.manager_user_id, rule.executive_user_id, rule.require_manager_stage, rule.require_executive_stage,
            rule.require_hr_stage, rule.record_after_stage, rule.visible_in_records
       FROM document_flow_rules rule
      WHERE rule.company_id = ? AND rule.is_active = 1 AND rule.kind IN (?, 'all')`, [companyId, kind]);
    if (!rules.length)
        return null;
    const [targets] = await conn.query(`SELECT rule_id, scope, target_id FROM document_flow_rule_targets WHERE rule_id IN (?)`, [rules.map((rule) => Number(rule.id))]);
    const rows = rules.map((rule) => {
        const own = targets.filter((t) => Number(t.rule_id) === Number(rule.id));
        // กฎเก่าที่ยังไม่มีแถวใน targets → ใช้ department_id / role_id เดียว
        const legacy = rule.scope === 'department' ? rule.department_id : rule.role_id;
        const targetIds = own.filter((t) => t.scope === rule.scope).map((t) => Number(t.target_id));
        return flowRuleRow({
            ...rule,
            targetIds: targetIds.length ? targetIds : legacy !== null ? [Number(legacy)] : [],
            // role-filter มีเฉพาะกฎ scope=department (scope=role ใช้ role เป็น target หลักอยู่แล้ว)
            roleIds: rule.scope === 'department' ? own.filter((t) => t.scope === 'role').map((t) => Number(t.target_id)) : [],
        });
    });
    return matchFlowRule(rows, user, kind);
}
export async function flowRules(req, res) {
    needDocumentModule(req);
    need(req, PERM.flow);
    const companyId = companyIdOf(req);
    const [rules] = await db.query(`SELECT rule.id, rule.scope, rule.department_id, rule.role_id, rule.kind, rule.first_stage, rule.manager_user_id, rule.executive_user_id,
            rule.require_manager_stage, rule.require_executive_stage, rule.require_hr_stage, rule.record_after_stage, rule.visible_in_records, rule.is_active,
            manager.name AS manager_name, executive.name AS executive_name, role.name AS role_name, dep.name AS department_name,
            target.target_id AS target_id
       FROM document_flow_rules rule
       LEFT JOIN users manager ON manager.id = rule.manager_user_id
       LEFT JOIN users executive ON executive.id = rule.executive_user_id
       LEFT JOIN roles role ON role.id = rule.role_id
       LEFT JOIN departments dep ON dep.id = rule.department_id
       LEFT JOIN document_flow_rule_targets target
         ON target.rule_id = rule.id AND target.scope = rule.scope
      WHERE rule.company_id = ? ORDER BY rule.scope, rule.kind, rule.id, target.target_id`, [companyId]);
    // role-filter: บทบาทที่กฎจำกัด (เก็บเป็น scope='role' เมื่อกฎเป็น scope='department')
    const [roleFilterRows] = await db.query(`SELECT rule_id, target_id FROM document_flow_rule_targets
      WHERE scope = 'role' AND rule_id IN (SELECT id FROM document_flow_rules WHERE company_id = ?)`, [companyId]);
    const roleFilters = new Map();
    for (const row of roleFilterRows) {
        const list = roleFilters.get(Number(row.rule_id)) ?? [];
        list.push(Number(row.target_id));
        roleFilters.set(Number(row.rule_id), list);
    }
    // รวมแถวที่ join กับ targets หลายแถวให้เหลือกฎเดียว + targetIds เป็น array
    const grouped = [];
    const byId = new Map();
    for (const row of rules) {
        const existing = byId.get(Number(row.id));
        if (existing) {
            if (row.target_id !== null)
                existing.targetIds.push(Number(row.target_id));
        }
        else {
            const entry = { ...row, targetIds: row.target_id === null ? [] : [Number(row.target_id)], roleIds: row.scope === 'department' ? (roleFilters.get(Number(row.id)) ?? []) : [] };
            delete entry.target_id;
            byId.set(Number(row.id), entry);
            grouped.push(entry);
        }
    }
    const [departments] = await db.query(`SELECT id, name, name = 'HR Div.' AS is_hr_department
       FROM departments WHERE company_id = ? AND is_active = 1 AND deleted_at IS NULL ORDER BY name`, [companyId]);
    const [roles] = await db.query(`SELECT id, name FROM roles WHERE is_active = 1 AND deleted_at IS NULL ORDER BY name`);
    const [approvers] = await db.query(`SELECT DISTINCT u.id, u.name, r.name AS role_name, dep.name AS department_name
       FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
       JOIN company_roles r ON r.id = cur.company_role_id AND r.company_id = cu.company_id
       LEFT JOIN departments dep ON dep.id = cu.department_id AND dep.company_id = cu.company_id
      WHERE u.is_active = 1 AND u.deleted_at IS NULL
        AND r.name IN ('manager', 'executive', 'hr') ORDER BY u.name`, [companyId]);
    res.json({
        rules: grouped.map(flowRuleRow).map((rule, index) => ({
            id: Number(grouped[index].id), isActive: Boolean(Number(grouped[index].is_active)), ...rule,
            managerName: grouped[index].manager_name ?? '', executiveName: grouped[index].executive_name ?? '',
            roleName: grouped[index].role_name ?? '', departmentName: grouped[index].department_name ?? '',
            steps: stepsOf(rule),
        })),
        departments: departments.map((row) => ({ id: Number(row.id), name: String(row.name), isHrDepartment: Boolean(Number(row.is_hr_department)) })),
        roles: roles.map((row) => ({ id: Number(row.id), name: String(row.name) })),
        approvers: approvers.map((row) => ({ id: Number(row.id), name: String(row.name), roleName: String(row.role_name), departmentName: String(row.department_name ?? '') })),
        defaultFlow: { ...FLOW_DEFAULT, steps: stepsOf({ firstStage: 'default', requireManagerStage: FLOW_DEFAULT.requireManagerStage, requireExecutiveStage: FLOW_DEFAULT.requireExecutiveStage, requireHrStage: FLOW_DEFAULT.requireHrStage, recordAfterStage: FLOW_DEFAULT.recordAfterStage }) },
    });
}
export async function updateFlowRules(req, res) {
    needDocumentModule(req);
    need(req, PERM.flow);
    const companyId = companyIdOf(req);
    if (!req.user.isSystemAdmin && !(await isHrDivisionMember(req.user.id, companyId))) {
        throw httpError(403, 'ไม่มีสิทธิ์กำหนดสิทธิ์การยื่นเอกสาร');
    }
    const incoming = req.body?.rules;
    if (!Array.isArray(incoming))
        throw httpError(400, 'ข้อมูลกฎ flow ไม่ถูกต้อง');
    for (const item of incoming) {
        if (!['department', 'role'].includes(String(item.scope)))
            throw httpError(400, 'scope ไม่ถูกต้อง');
        // รองรับหลายแผนก/หลายบทบาทในกฎเดียว: targetIds = array ของ id (รองรับ departmentId/roleId เดี่ยวด้วยเพื่อ backward compatible)
        const targetIds = Array.isArray(item.targetIds)
            ? item.targetIds.map((value) => Number(value))
            : [String(item.scope) === 'department' ? Number(item.departmentId) : Number(item.roleId)];
        if (targetIds.length === 0 || targetIds.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
            throw httpError(400, String(item.scope) === 'department' ? 'ต้องเลือกแผนก' : 'ต้องเลือกบทบาท');
        }
        item._targetIds = [...new Set(targetIds)];
        if (String(item.scope) === 'department')
            item.departmentId = item._targetIds[0];
        else
            item.roleId = item._targetIds[0];
        if (!FLOW_KINDS.includes(String(item.kind)))
            throw httpError(400, 'ประเภทเอกสารไม่ถูกต้อง');
        if (!['default', 'pending_mgr', 'pending_exec', 'pending_hr'].includes(String(item.firstStage)))
            throw httpError(400, 'ขั้นแรกไม่ถูกต้อง');
    }
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        // ลบทั้งหมดแล้วเขียนใหม่ (กฎต่อบริษัทไม่เยอะ — ง่ายและตรงกับ UI)
        await conn.execute(`DELETE FROM document_flow_rules WHERE company_id = ?`, [companyId]);
        for (const item of incoming) {
            const managerId = item.managerUserId === null || item.managerUserId === '' ? null : Number(item.managerUserId);
            const executiveId = item.executiveUserId === null || item.executiveUserId === '' ? null : Number(item.executiveUserId);
            const [insertResult] = await conn.execute(`INSERT INTO document_flow_rules
           (company_id, scope, department_id, role_id, kind, first_stage, manager_user_id, executive_user_id,
            require_manager_stage, require_executive_stage, require_hr_stage, record_after_stage, visible_in_records, is_active, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [companyId, String(item.scope), String(item.scope) === 'department' ? Number(item.departmentId) : null,
                String(item.scope) === 'role' ? Number(item.roleId) : null, String(item.kind), String(item.firstStage),
                managerId, executiveId,
                item.requireManagerStage === false ? 0 : 1, item.requireExecutiveStage === true ? 1 : 0, item.requireHrStage === false ? 0 : 1,
                ['manager', 'executive', 'hr'].includes(String(item.recordAfterStage)) ? String(item.recordAfterStage) : null,
                item.visibleInRecords === false ? 0 : 1,
                item.isActive === false ? 0 : 1, req.user.id]);
            const ruleId = Number(insertResult.insertId);
            // บันทึก targets หลัก (แผนกหลายตัว เมื่อ scope=department / บทบาทหลายตัว เมื่อ scope=role)
            if (item._targetIds.length > 1) {
                await conn.execute(`UPDATE document_flow_rules SET department_id = NULL, role_id = NULL WHERE id = ?`, [ruleId]);
            }
            for (const targetId of item._targetIds) {
                await conn.execute(`INSERT IGNORE INTO document_flow_rule_targets (rule_id, scope, target_id) VALUES (?, ?, ?)`, [ruleId, String(item.scope), targetId]);
            }
            // role-filter: บทบาทเพิ่มเติมที่กฎจำกัด (เฉพาะกฎ scope=department ที่ระบุ roleIds มา)
            const roleFilterIds = Array.isArray(item.roleIds)
                ? [...new Set(item.roleIds.map((value) => Number(value)).filter((value) => Number.isSafeInteger(value) && value > 0))]
                : [];
            if (String(item.scope) === 'department') {
                for (const roleId of roleFilterIds) {
                    await conn.execute(`INSERT IGNORE INTO document_flow_rule_targets (rule_id, scope, target_id) VALUES (?, 'role', ?)`, [ruleId, roleId]);
                }
            }
        }
        await conn.commit();
        await logActivity({
            userId: req.user.id, module: 'documents', action: 'flow_rules_updated',
            entityType: 'document_flow_rules', entityId: null, details: { count: incoming.length }, ipAddress: req.ip,
        });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
    res.status(204).end();
}
function headerFields(kind, v) {
    const s = (key) => nz(v[key]);
    if (kind === 'leave')
        return { start: s('from'), end: s('to'), days: num(v.days), reason: s('reason') };
    if (kind === 'outing')
        return { start: s('from'), end: s('to'), days: null, reason: s('workDetails') };
    return { start: s('date'), end: s('date'), days: null, reason: s('reason') };
}
async function buildContext(kind, v, user, policy, today) {
    const ctx = {
        policy, today, entitlement: { sick: Number(user.sick), personal: Number(user.personal), vacation: Number(user.vacation) },
        usedByBucket: {}, usedEmergency: 0, overlaps: [], maternityEndDate: null,
    };
    if (kind !== 'leave')
        return ctx;
    const [typeRows] = await db.query(`SELECT id, code, balance_bucket, allow_by_hour FROM leave_types WHERE code = ? AND is_active = 1 LIMIT 1`, [String(v.leaveType ?? '')]);
    if (!typeRows[0])
        throw httpError(400, 'ประเภทการลาไม่ถูกต้อง');
    ctx.leaveType = { id: typeRows[0].id, code: typeRows[0].code, balanceBucket: typeRows[0].balance_bucket, allowByHour: Boolean(typeRows[0].allow_by_hour) };
    if (ctx.leaveType.code === 'childcare_after_maternity') {
        const [maternityRows] = await db.query(`SELECT DATE_FORMAT(MAX(r.end_date), '%Y-%m-%d') AS maternity_end_date
         FROM employee_requests r
         JOIN employee_request_leave_details dl ON dl.request_id = r.id
         JOIN leave_types maternity_type ON maternity_type.id = dl.leave_type_id
        WHERE r.company_id = ? AND r.employee_user_id = ? AND r.kind = 'leave' AND r.status = 'approved'
          AND maternity_type.code = 'maternity'`, [Number(user.company_id), user.id]);
        ctx.maternityEndDate = maternityRows[0]?.maternity_end_date ?? null;
    }
    const [usage] = await db.query(`SELECT balance_bucket, SUM(used_reserved) AS used FROM v_leave_usage
      WHERE company_id = ? AND employee_user_id = ? AND start_date BETWEEN ? AND ? GROUP BY balance_bucket`, [Number(user.company_id), user.id, policy.yearStart, policy.yearEnd]);
    for (const row of usage)
        ctx.usedByBucket[row.balance_bucket] = Number(row.used);
    const [emergencyUsage] = await db.query(`SELECT COALESCE(SUM(used_reserved), 0) AS used
       FROM v_leave_usage
      WHERE company_id = ? AND employee_user_id = ? AND leave_type_code = 'emergency'
        AND start_date BETWEEN ? AND ?`, [Number(user.company_id), user.id, policy.yearStart, policy.yearEnd]);
    ctx.usedEmergency = Number(emergencyUsage[0]?.used ?? 0);
    const from = String(v.from ?? ''), to = String(v.to ?? '');
    if (from && to && to >= from) {
        // ใบที่นับว่าทับ = ใบลาที่ยังมีผล (ยื่น/รออนุมัติทุกขั้น + อนุมัติแล้ว) ไม่รวมไม่อนุมัติและยกเลิก
        const [overlap] = await db.query(`SELECT request_no, DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date
         FROM employee_requests
        WHERE company_id = ? AND employee_user_id = ? AND kind = 'leave' AND status IN ('pending_mgr','pending_exec','pending_hr','approved')
          AND start_date <= ? AND end_date >= ?
        ORDER BY start_date`, [Number(user.company_id), user.id, to, from]);
        ctx.overlaps = overlap.map((row) => ({ requestNo: String(row.request_no), from: row.start_date, to: row.end_date }));
    }
    return ctx;
}
async function submissionUserForCompany(companyId, userId, isSystemAdmin) {
    const [rows] = await db.query(`SELECT u.id, u.name, cu.company_id, cu.department_id, cr.source_role_id AS role_id, cr.name AS role_name,
            dep.name AS department_name, dep.name = 'HR Div.' AS isHrDept,
            u.company_id AS user_company_id, u.department_id AS user_department_id, u.role_id AS user_role_id,
            user_role.name AS user_role_name, user_dep.name AS user_department_name,
            COALESCE(cu.sick_leave_days, 0) AS sick, COALESCE(cu.personal_leave_days, 0) AS personal,
            COALESCE(cu.vacation_leave_days, 0) AS vacation
       FROM users u
       LEFT JOIN roles user_role ON user_role.id = u.role_id
       LEFT JOIN departments user_dep ON user_dep.id = u.department_id AND user_dep.company_id = u.company_id
       LEFT JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       LEFT JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
       LEFT JOIN company_roles cr ON cr.id = cur.company_role_id AND cr.company_id = cu.company_id AND cr.is_active = 1 AND cr.deleted_at IS NULL
       LEFT JOIN departments dep ON dep.id = cu.department_id AND dep.company_id = cu.company_id
      WHERE u.id = ? AND u.is_active = 1 AND u.deleted_at IS NULL LIMIT 1`, [companyId, userId]);
    const user = rows[0];
    if (!user || (!user.company_id && !isSystemAdmin))
        return null;
    if (!user.company_id) {
        // System Admin อาจไม่มีแถว company_users แต่ยังมีโปรไฟล์หลักในบริษัทเดียวกัน
        // ให้ใช้แผนก/บทบาทจาก users เพื่อคำนวณผู้จัดการและ flow ตามจริงก่อน
        if (isSystemAdmin && Number(user.user_company_id) === companyId) {
            Object.assign(user, {
                company_id: companyId,
                department_id: user.user_department_id ?? null,
                department_name: user.user_department_name ?? null,
                role_id: user.user_role_id ?? null,
                role_name: user.user_role_name ?? null,
                isHrDept: user.user_department_name === 'HR Div.' ? 1 : 0,
                sick: 999, personal: 999, vacation: 999,
            });
        }
        else {
            // บริษัทอื่นที่ไม่มีโปรไฟล์ของผู้ยื่น: ไม่มีแผนก/ผู้จัดการให้อ้างอิง จึงใช้ HR เป็น fallback
            Object.assign(user, {
                company_id: companyId, department_id: null, department_name: null, role_id: null,
                role_name: 'executive', isHrDept: 0, sick: 999, personal: 999, vacation: 999,
            });
        }
    }
    else if (isSystemAdmin && (!user.role_name || String(user.role_name).trim().toLowerCase() === 'admin')) {
        // รักษาแผนก/บทบาท Admin ตาม membership จริงไว้ เพื่อให้คำนวณผู้จัดการ
        // และ document_flow_rules ได้เหมือนผู้ยื่นคนอื่น ๆ; ไม่บังคับข้ามไป HR
        Object.assign(user, { sick: 999, personal: 999, vacation: 999 });
    }
    return user;
}
const oneOf = (value, allowed, message) => {
    if (!allowed.includes(String(value)))
        throw httpError(400, message);
    return String(value);
};
export async function store(req, res) {
    const uploadedFiles = req.files;
    const uploadedCertificate = uploadedFiles?.medicalCertificate?.[0];
    const uploadedSupportingDocuments = uploadedFiles?.supportingDocuments ?? [];
    let uploadedCertificateBytes = Buffer.alloc(0);
    let uploadedSupportingDocumentBytes = [];
    let certificateCommitted = false;
    let supportingDocumentsCommitted = false;
    try {
        uploadedCertificateBytes = uploadedCertificate ? fs.readFileSync(uploadedCertificate.path) : Buffer.alloc(0);
        uploadedSupportingDocumentBytes = uploadedSupportingDocuments.map((file) => fs.readFileSync(file.path));
        const removeUploadedFiles = () => {
            if (uploadedCertificate)
                fs.rmSync(uploadedCertificate.path, { force: true });
            for (const file of uploadedSupportingDocuments)
                fs.rmSync(file.path, { force: true });
        };
        if (!req.user.isSystemAdmin)
            need(req, PERM.submit);
        const companyId = companyIdOf(req), me = req.user.id, today = todayBangkok();
        const kind = req.body?.kind;
        if (!KINDS.includes(kind))
            throw httpError(400, 'ประเภทเอกสารไม่ถูกต้อง');
        const rawResubmittedFromId = req.body?.resubmittedFromId;
        const resubmittedFromId = rawResubmittedFromId === undefined || rawResubmittedFromId === ''
            ? null
            : Number(rawResubmittedFromId);
        if (resubmittedFromId !== null && (!Number.isSafeInteger(resubmittedFromId) || resubmittedFromId < 1)) {
            throw httpError(400, 'เอกสารต้นฉบับไม่ถูกต้อง');
        }
        if (resubmittedFromId !== null) {
            throw httpError(410, 'การยื่นใหม่ต้องแก้ไขจากเอกสารฉบับเดิม');
        }
        let raw = req.body?.values;
        if (typeof raw === 'string') {
            try {
                raw = JSON.parse(raw);
            }
            catch {
                throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
            }
        }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
        if (uploadedCertificate && (kind !== 'leave' || String(raw.leaveType ?? '') !== 'sick')) {
            throw httpError(400, 'แนบใบรับรองแพทย์ได้เฉพาะคำขอลาป่วย');
        }
        const leaveType = kind === 'leave' ? String(raw.leaveType ?? '') : '';
        if (uploadedSupportingDocuments.length && !SUPPORTING_DOCUMENT_LEAVE_TYPES.has(leaveType)) {
            throw httpError(400, 'เอกสารประกอบใช้ได้เฉพาะประเภทลาที่กำหนด');
        }
        if (SUPPORTING_DOCUMENT_LEAVE_TYPES.has(leaveType) && uploadedSupportingDocuments.length === 0) {
            throw httpError(400, 'กรุณาแนบเอกสารประกอบการลา');
        }
        const valuesWithCertificate = { ...raw, cert: Boolean(uploadedCertificate) };
        if (uploadedCertificate) {
            const validFile = uploadedCertificate.mimetype === 'application/pdf'
                ? uploadedCertificateBytes.subarray(0, 5).toString('ascii') === '%PDF-'
                : uploadedCertificate.mimetype === 'image/png'
                    ? uploadedCertificateBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                    : uploadedCertificate.mimetype === 'image/jpeg'
                        && uploadedCertificateBytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
            if (!validFile)
                throw httpError(400, 'รูปแบบไฟล์ใบรับรองแพทย์ไม่ถูกต้อง');
            if (path.basename(uploadedCertificate.originalname).length > 255)
                throw httpError(400, 'ชื่อไฟล์ยาวเกินไป');
        }
        for (const [index, file] of uploadedSupportingDocuments.entries()) {
            const bytes = uploadedSupportingDocumentBytes[index];
            const validFile = file.mimetype === 'application/pdf'
                ? bytes.subarray(0, 5).toString('ascii') === '%PDF-'
                : file.mimetype === 'image/png'
                    ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                    : file.mimetype === 'image/jpeg' && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
            if (!validFile)
                throw httpError(400, 'รูปแบบไฟล์เอกสารประกอบไม่ถูกต้อง');
            if (path.basename(file.originalname.replace(/\\/g, '/')).length > 255)
                throw httpError(400, 'ชื่อไฟล์ยาวเกินไป');
        }
        // ยื่นเอกสาร: ลายเซ็นเป็น optional — กดยืนยันโดยไม่เซ็นก็ได้ (บันทึกเป็น NULL)
        const signature = checkSignature(req.body?.signature, false);
        const user = await submissionUserForCompany(companyId, me, Boolean(req.user.isSystemAdmin));
        if (!user)
            throw httpError(404, 'User not found');
        const allowedSaleDepartments = new Set(['Sales Div.', 'Deputy Managing Director']);
        const canSyncSaleActivity = String(user.role_name ?? '').trim().toLowerCase() === 'admin'
            || allowedSaleDepartments.has(String(user.department_name ?? '').trim());
        const policy = await loadPolicy(companyId, today);
        const ctx = await buildContext(kind, valuesWithCertificate, user, policy, today);
        const { checks, values: v } = validateRequest(kind, valuesWithCertificate, ctx);
        const failed = checks.filter((check) => !check.ok);
        if (failed.length) {
            removeUploadedFiles();
            res.status(422).json({ message: 'ข้อมูลไม่ผ่านการตรวจสอบ', errors: failed.map((check) => ({ key: check.key, params: check.params })) });
            return;
        }
        if (kind === 'ot')
            oneOf(v.dayType, ['weekday', 'weekend', 'holiday'], 'ประเภทวันไม่ถูกต้อง');
        if (kind === 'timefix')
            oneOf(v.cause, ['forgot', 'device', 'offsite', 'other'], 'สาเหตุไม่ถูกต้อง');
        const head = headerFields(kind, v);
        // Flow Rule ระบุ manager ได้โดยตรง; ถ้าไม่ระบุจึงใช้ manager ของแผนกผู้ยื่น
        const deptManagerId = await findDepartmentManagerId(db, user.department_id, me);
        // กำหนดสิทธิ์ในการยื่น: หากฎ flow ของแผนก/บทบาทผู้ยื่นก่อน (ถ้าไม่มีใช้ flow เริ่มต้นในโค้ด)
        const flowRule = await loadFlowRule(db, companyId, user, kind);
        const flow = computeFlow(flowRule, user, deptManagerId);
        const status = flow.firstStage;
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            await conn.execute(`INSERT INTO employee_request_sequences (company_id, prefix, policy_year, last_no) VALUES (?, ?, ?, LAST_INSERT_ID(1))
       ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)`, [companyId, PREFIX[kind], policy.year]);
            const [seq] = await conn.query('SELECT LAST_INSERT_ID() AS n');
            const requestNo = `${PREFIX[kind]}-${policy.year}-${String(seq[0].n).padStart(4, '0')}`;
            const [result] = await conn.execute(`INSERT INTO employee_requests (company_id, request_no, kind, employee_user_id, department_id, manager_user_id, executive_user_id, policy_id, status, flow_json, start_date, end_date, days, reason, resubmitted_from_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [companyId, requestNo, kind, me, user.department_id, flow.managerUserId, flow.executiveUserId, policy.id, status,
                JSON.stringify(flowSnapshotOf(flow)),
                head.start, head.end, head.days, head.reason, resubmittedFromId]);
            const id = result.insertId;
            const s = (key) => nz(v[key]);
            if (kind === 'leave') {
                await conn.execute(`INSERT INTO employee_request_leave_details
          (request_id, leave_type_id, by_hour, start_time, end_time, hours, has_medical_certificate, child_birth_date, compassionate_relation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, ctx.leaveType.id, ctx.leaveType.allowByHour && v.byHour === true ? 1 : 0, s('start'), s('end'), num(v.hours), Boolean(uploadedCertificate) ? 1 : 0, s('childBirthDate'), s('compassionateRelation')]);
                if (uploadedCertificate) {
                    const fileHash = createHash('sha256').update(uploadedCertificateBytes).digest('hex');
                    await conn.execute(`INSERT INTO employee_request_medical_certificates
            (request_id, stored_name, original_name, mime_type, file_size, file_hash, storage_path, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, path.basename(uploadedCertificate.filename), path.basename(uploadedCertificate.originalname),
                        uploadedCertificate.mimetype, uploadedCertificate.size, fileHash, uploadedCertificate.path, me]);
                }
                for (const [index, file] of uploadedSupportingDocuments.entries()) {
                    await conn.execute(`INSERT INTO employee_request_supporting_documents
            (request_id, stored_name, original_name, mime_type, file_size, file_hash, storage_path, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, path.basename(file.filename), path.basename(file.originalname.replace(/\\/g, '/')),
                        file.mimetype, file.size, createHash('sha256').update(uploadedSupportingDocumentBytes[index]).digest('hex'), file.path, me]);
                }
            }
            else if (kind === 'ot') {
                await conn.execute(`INSERT INTO employee_request_ot_details (request_id, day_type, work_date, start_time, end_time, hours, task) VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, String(v.dayType), s('date'), s('start'), s('end'), num(v.hours), s('task')]);
            }
            else if (kind === 'timefix') {
                await conn.execute(`INSERT INTO employee_request_timefix_details (request_id, fix_date, cause, in_time, out_time) VALUES (?, ?, ?, ?, ?)`, [id, s('date'), String(v.cause), s('inTime'), s('outTime')]);
            }
            else if (kind === 'outing') {
                await conn.execute(`INSERT INTO employee_request_outing_details
          (request_id, outing_date, out_time, back_time, place, company_name, address, province, district,
           subdistrict, postal_code, country, latitude, longitude, project_name, customer_name,
           customer_position, phone, work_details, remark)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, s('from'), s('outTime'), s('backTime'), s('address')?.slice(0, 255) ?? null, s('company'), s('address'),
                    s('province'), s('district'), s('subdistrict'), s('postalCode'), s('country'), num(v.latitude),
                    num(v.longitude), s('project'), s('customerName'), s('customerPosition'), s('phone'),
                    s('workDetails'), s('remark')]);
                // สร้างรายการ SALE เป็นส่วนเสริมเท่านั้น; flow เอกสารเดิมต้องทำงานต่อได้ทุกแผนก
                if (canSyncSaleActivity) {
                    const saleActivityStatus = status === 'pending_mgr' ? 'pending_manager' : status === 'pending_exec' ? 'pending_executive' : 'pending_hr';
                    const saleCurrentApproverId = status === 'pending_mgr' ? flow.managerUserId : status === 'pending_exec' ? flow.executiveUserId : null;
                    await conn.execute(`INSERT INTO sale_activity
          (company_id, user_id, activity_type, status, source_type, source_id, created_by, submitted_by, current_approver_id,
           activity_date, start_time, end_time, customer_company, address, project, customer_name,
           position, phone, details, notes, submitted_at)
         VALUES (?, ?, 'outside', ?, 'document', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`, [companyId, me, saleActivityStatus,
                        id, me, me, saleCurrentApproverId, s('from'), s('outTime'), s('backTime') || s('outTime'), s('company'), s('address'), s('project'),
                        s('customerName') || '', s('customerPosition') || '', s('phone') || '', s('workDetails') || '', s('remark') || '']);
                }
            }
            const signatureFileId = signature ? await storeSignatureImage(conn, signature, { department: user.department_name, userName: user.name, userId: me }) : null;
            await conn.execute(`INSERT INTO employee_request_signatures (request_id, stage, action, signer_user_id, signer_name, signature_file_id) VALUES (?, 'submitter', 'submitted', ?, ?, ?)`, [id, me, user.name, signatureFileId]);
            if ((req.body?.rememberSignature === true || req.body?.rememberSignature === 'true') && signatureFileId !== null) {
                await rememberUserSignature(conn, me, signatureFileId);
            }
            // แจ้งเตือนตามขั้นแรกของ flow: pending_mgr → manager ทุกคนในแผนก + manager ที่ผูกไว้
            const recipients = status === 'pending_mgr'
                ? [
                    ...(await findDeptManagerIds(conn, companyId, user.department_id, me)),
                    ...[flow.managerUserId].filter((userId) => Number.isSafeInteger(userId)),
                ]
                : status === 'pending_exec'
                    ? (flow.executiveUserId ? [flow.executiveUserId] : await findExecUserIds(conn, companyId))
                    : await findHrUserIds(conn, companyId, me);
            const emailNotificationIds = await notify(conn, recipients, id, 'submitted', approvalStageForStatus(status));
            await conn.commit();
            void publishEmployeeRequestNotificationChanges(emailNotificationIds, companyId)
                .catch((error) => console.error('Unable to publish employee request notification event', error));
            certificateCommitted = Boolean(uploadedCertificate);
            supportingDocumentsCommitted = uploadedSupportingDocuments.length > 0;
            await logActivity({
                userId: me,
                module: 'documents',
                action: 'submitted',
                entityType: 'employee_request',
                entityId: id,
                details: { requestNo, kind, status },
                ipAddress: req.ip,
            });
            await deliverNotificationsSafely(emailNotificationIds);
            res.status(201).json({ id, requestNo, status });
        }
        catch (error) {
            await conn.rollback();
            throw error;
        }
        finally {
            conn.release();
        }
    }
    catch (error) {
        if (uploadedCertificate && !certificateCommitted)
            fs.rmSync(uploadedCertificate.path, { force: true });
        if (!supportingDocumentsCommitted) {
            for (const file of uploadedSupportingDocuments)
                fs.rmSync(file.path, { force: true });
        }
        throw error;
    }
}
// ---------- ยื่นแก้ไขเอกสารฉบับเดิม (หลังไม่อนุมัติ) ----------
// ไม่สร้างคำขอหรือเลขที่ใหม่: อัปเดตเอกสารเดิม เพิ่ม revision_no และเก็บ snapshot ของรอบเดิม
// ไว้ใน employee_request_rounds ก่อนล้างลายเซ็น เพื่อให้ผู้ยื่นแก้จากใบเดิมแล้วยื่นใหม่ได้
export async function resubmit(req, res) {
    const uploadedFiles = req.files;
    const uploadedCertificate = uploadedFiles?.medicalCertificate?.[0];
    const uploadedSupportingDocuments = uploadedFiles?.supportingDocuments ?? [];
    let uploadedCertificateBytes = Buffer.alloc(0);
    let uploadedSupportingDocumentBytes = [];
    let certificateCommitted = false;
    let supportingDocumentsCommitted = false;
    try {
        uploadedCertificateBytes = uploadedCertificate ? fs.readFileSync(uploadedCertificate.path) : Buffer.alloc(0);
        uploadedSupportingDocumentBytes = uploadedSupportingDocuments.map((file) => fs.readFileSync(file.path));
        const removeUploadedFiles = () => {
            if (uploadedCertificate)
                fs.rmSync(uploadedCertificate.path, { force: true });
            for (const file of uploadedSupportingDocuments)
                fs.rmSync(file.path, { force: true });
        };
        if (!req.user.isSystemAdmin)
            need(req, PERM.submit);
        const id = idParam(req), companyId = companyIdOf(req), me = req.user.id, today = todayBangkok();
        const expectedVersion = recordVersionOf(req);
        const kind = req.body?.kind;
        if (!KINDS.includes(kind))
            throw httpError(400, 'ประเภทเอกสารไม่ถูกต้อง');
        let raw = req.body?.values;
        if (typeof raw === 'string') {
            try {
                raw = JSON.parse(raw);
            }
            catch {
                throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
            }
        }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
        if (uploadedCertificate && (kind !== 'leave' || String(raw.leaveType ?? '') !== 'sick')) {
            throw httpError(400, 'แนบใบรับรองแพทย์ได้เฉพาะคำขอลาป่วย');
        }
        const leaveType = kind === 'leave' ? String(raw.leaveType ?? '') : '';
        if (uploadedSupportingDocuments.length && !SUPPORTING_DOCUMENT_LEAVE_TYPES.has(leaveType)) {
            throw httpError(400, 'เอกสารประกอบใช้ได้เฉพาะประเภทลาที่กำหนด');
        }
        if (SUPPORTING_DOCUMENT_LEAVE_TYPES.has(leaveType) && uploadedSupportingDocuments.length === 0) {
            throw httpError(400, 'กรุณาแนบเอกสารประกอบการลา');
        }
        const valuesWithCertificate = { ...raw, cert: Boolean(uploadedCertificate) };
        if (uploadedCertificate) {
            const validFile = uploadedCertificate.mimetype === 'application/pdf'
                ? uploadedCertificateBytes.subarray(0, 5).toString('ascii') === '%PDF-'
                : uploadedCertificate.mimetype === 'image/png'
                    ? uploadedCertificateBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                    : uploadedCertificate.mimetype === 'image/jpeg'
                        && uploadedCertificateBytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
            if (!validFile)
                throw httpError(400, 'รูปแบบไฟล์ใบรับรองแพทย์ไม่ถูกต้อง');
            if (path.basename(uploadedCertificate.originalname).length > 255)
                throw httpError(400, 'ชื่อไฟล์ยาวเกินไป');
        }
        for (const [index, file] of uploadedSupportingDocuments.entries()) {
            const bytes = uploadedSupportingDocumentBytes[index];
            const validFile = file.mimetype === 'application/pdf'
                ? bytes.subarray(0, 5).toString('ascii') === '%PDF-'
                : file.mimetype === 'image/png'
                    ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                    : file.mimetype === 'image/jpeg' && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
            if (!validFile)
                throw httpError(400, 'รูปแบบไฟล์เอกสารประกอบไม่ถูกต้อง');
            if (path.basename(file.originalname.replace(/\\/g, '/')).length > 255)
                throw httpError(400, 'ชื่อไฟล์ยาวเกินไป');
        }
        const signature = checkSignature(req.body?.signature, false);
        const user = await submissionUserForCompany(companyId, me, Boolean(req.user.isSystemAdmin));
        if (!user)
            throw httpError(404, 'User not found');
        const policy = await loadPolicy(companyId, today);
        const ctx = await buildContext(kind, valuesWithCertificate, user, policy, today);
        const { checks, values: v } = validateRequest(kind, valuesWithCertificate, ctx);
        const failed = checks.filter((check) => !check.ok);
        if (failed.length) {
            removeUploadedFiles();
            res.status(422).json({ message: 'ข้อมูลไม่ผ่านการตรวจสอบ', errors: failed.map((check) => ({ key: check.key, params: check.params })) });
            return;
        }
        if (kind === 'ot')
            oneOf(v.dayType, ['weekday', 'weekend', 'holiday'], 'ประเภทวันไม่ถูกต้อง');
        if (kind === 'timefix')
            oneOf(v.cause, ['forgot', 'device', 'offsite', 'other'], 'สาเหตุไม่ถูกต้อง');
        const head = headerFields(kind, v);
        const deptManagerId = await findDepartmentManagerId(db, user.department_id, me);
        const flowRule = await loadFlowRule(db, companyId, user, kind);
        const flow = computeFlow(flowRule, user, deptManagerId);
        const status = flow.firstStage;
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [rows] = await conn.query(`SELECT id, request_no, kind, employee_user_id, department_id, manager_user_id, executive_user_id,
                policy_id, status, rejected_stage, info_request_stage, info_request_note, info_requested_at,
                revision_no, record_version,
                reason, rejection_note, days,
                DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date,
                DATE_FORMAT(submitted_at,'%Y-%m-%dT%H:%i:%s') AS submitted_at,
                DATE_FORMAT(decided_at,'%Y-%m-%dT%H:%i:%s') AS decided_at,
                DATE_FORMAT(last_rejected_at,'%Y-%m-%dT%H:%i:%s') AS last_rejected_at
           FROM employee_requests WHERE id = ? AND company_id = ? FOR UPDATE`, [id, companyId]);
            const row = rows[0];
            if (!row)
                throw httpError(404, 'ไม่พบเอกสารต้นฉบับ');
            if (Number(row.employee_user_id) !== me)
                throw httpError(403, 'ยื่นแก้ไขได้เฉพาะเอกสารของตนเอง');
            if (row.kind !== kind)
                throw httpError(400, 'ประเภทเอกสารต้องตรงกับเอกสารเดิม');
            if (row.status !== 'rejected')
                throw httpError(409, 'เอกสารนี้ไม่ได้อยู่ในสถานะไม่อนุมัติ');
            if (kind === 'leave')
                throw httpError(409, 'เอกสารลาไม่สามารถแก้ไขและยื่นใหม่ได้');
            if (Number(row.record_version) !== expectedVersion)
                throw staleRecordError();
            const roundNo = Number(row.revision_no ?? 0) + 1;
            // เก็บ snapshot ของรอบเดิมก่อนล้างลายเซ็น (ตารางลายเซ็นมี 1 แถวต่อขั้น)
            const detailSql = DETAIL_SQL[kind];
            const [detailRows] = detailSql ? await conn.query(detailSql, [id]) : [[]];
            const [signatureRows] = await conn.query(`SELECT stage, action, signer_name, note, DATE_FORMAT(signed_at,'%Y-%m-%dT%H:%i:%s') AS signed_at
           FROM employee_request_signatures WHERE request_id = ? ORDER BY signed_at, id`, [id]);
            const requestSnapshot = JSON.stringify({
                startDate: row.start_date,
                endDate: row.end_date,
                days: row.days === null ? null : Number(row.days),
                reason: row.reason,
                detail: detailRows[0] ? camelize(detailRows[0]) : null,
            });
            const decisionsSnapshot = JSON.stringify(signatureRows.map((sig) => ({
                stage: sig.stage, action: sig.action, signerName: sig.signer_name, note: sig.note, signedAt: sig.signed_at,
            })));
            await conn.execute(`INSERT INTO employee_request_rounds
          (request_id, round_no, close_action, requested_stage, request_info_note, rejected_stage, rejection_note,
           submitted_at, rejected_at, resubmitted_at, request_snapshot, decisions_snapshot)
         VALUES (?, ?, 'rejected', NULL, NULL, ?, ?, ?, ?, NOW(), ?, ?)`, [id, roundNo, row.rejected_stage ?? null, row.rejection_note ?? null, row.submitted_at,
                row.last_rejected_at ?? row.decided_at ?? null, requestSnapshot, decisionsSnapshot]);
            await conn.execute('DELETE FROM employee_request_signatures WHERE request_id = ?', [id]);
            const [update] = await conn.execute(`UPDATE employee_requests
            SET status = ?, manager_user_id = ?, executive_user_id = ?, policy_id = ?, flow_json = ?,
                start_date = ?, end_date = ?, days = ?, reason = ?,
                rejected_stage = NULL, rejection_note = NULL,
                info_request_stage = NULL, info_request_note = NULL, info_requested_by = NULL, info_requested_at = NULL,
                revision_no = revision_no + 1, resubmitted_at = NOW(), submitted_at = NOW(), decided_at = NULL,
                record_version = record_version + 1, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND company_id = ? AND employee_user_id = ? AND status = 'rejected' AND record_version = ?`, [status, flow.managerUserId, flow.executiveUserId, policy.id, JSON.stringify(flowSnapshotOf(flow)),
                head.start, head.end, head.days, head.reason, id, companyId, me, expectedVersion]);
            if (!update.affectedRows)
                throw httpError(409, 'เอกสารไม่อยู่ในสถานะที่ยื่นแก้ไขได้');
            const s = (key) => nz(v[key]);
            if (kind === 'ot') {
                await conn.execute(`UPDATE employee_request_ot_details
              SET day_type = ?, work_date = ?, start_time = ?, end_time = ?, hours = ?, task = ?
            WHERE request_id = ?`, [String(v.dayType), s('date'), s('start'), s('end'), num(v.hours), s('task'), id]);
            }
            else if (kind === 'timefix') {
                await conn.execute(`UPDATE employee_request_timefix_details
              SET fix_date = ?, cause = ?, in_time = ?, out_time = ?
            WHERE request_id = ?`, [s('date'), String(v.cause), s('inTime'), s('outTime'), id]);
            }
            else if (kind === 'outing') {
                await conn.execute(`UPDATE employee_request_outing_details
              SET outing_date = ?, out_time = ?, back_time = ?, place = ?, company_name = ?, address = ?,
                  province = ?, district = ?, subdistrict = ?, postal_code = ?, country = ?, latitude = ?, longitude = ?,
                  project_name = ?, customer_name = ?, customer_position = ?, phone = ?, work_details = ?, remark = ?
            WHERE request_id = ?`, [s('from'), s('outTime'), s('backTime'), s('address')?.slice(0, 255) ?? null, s('company'), s('address'),
                    s('province'), s('district'), s('subdistrict'), s('postalCode'), s('country'), num(v.latitude),
                    num(v.longitude), s('project'), s('customerName'), s('customerPosition'), s('phone'),
                    s('workDetails'), s('remark'), id]);
                // คำขอนอกสถานที่ที่สร้างจาก SALE เป็นรายการสะท้อนของเอกสารเดิม
                // จึงต้องรีเซ็ต/อัปเดตแถว SALE เดิม ไม่สร้างรายการใหม่
                const saleStatus = status === 'pending_mgr' ? 'pending_manager' : status === 'pending_exec' ? 'pending_executive' : 'pending_hr';
                const saleApprover = status === 'pending_mgr' ? flow.managerUserId : status === 'pending_exec' ? flow.executiveUserId : null;
                await conn.execute(`UPDATE sale_activity
              SET status = ?, current_approver_id = ?, submitted_by = ?, submitted_at = CURRENT_TIMESTAMP,
                  approved_by = NULL, approved_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejected_at = NULL,
                  activity_date = ?, start_time = ?, end_time = ?, customer_company = ?, address = ?, project = ?,
                  customer_name = ?, position = ?, phone = ?, details = ?, notes = ?, record_version = record_version + 1
            WHERE source_type = 'document' AND source_id = ? AND company_id = ? AND user_id = ?`, [saleStatus, saleApprover, me, s('from'), s('outTime'), s('backTime') || s('outTime'), s('company'), s('address'), s('project'),
                    s('customerName') || '', s('customerPosition') || '', s('phone') || '', s('workDetails') || '', s('remark') || '', id, companyId, me]);
            }
            const signatureFileId = signature
                ? await storeSignatureImage(conn, signature, { department: user.department_name, userName: user.name, userId: me })
                : null;
            await conn.execute(`INSERT INTO employee_request_signatures (request_id, stage, action, signer_user_id, signer_name, signature_file_id)
         VALUES (?, 'submitter', 'submitted', ?, ?, ?)`, [id, me, user.name, signatureFileId]);
            if ((req.body?.rememberSignature === true || req.body?.rememberSignature === 'true') && signatureFileId !== null) {
                await rememberUserSignature(conn, me, signatureFileId);
            }
            const recipients = status === 'pending_mgr'
                ? [
                    ...(await findDeptManagerIds(conn, companyId, user.department_id, me)),
                    ...[flow.managerUserId].filter((userId) => Number.isSafeInteger(userId)),
                ]
                : status === 'pending_exec'
                    ? (flow.executiveUserId ? [flow.executiveUserId] : await findExecUserIds(conn, companyId))
                    : await findHrUserIds(conn, companyId, me);
            const emailNotificationIds = await notify(conn, recipients, id, 'submitted', approvalStageForStatus(status));
            await conn.execute(`UPDATE employee_request_email_approval_tokens SET revoked_at = CURRENT_TIMESTAMP
          WHERE request_id = ? AND revoked_at IS NULL`, [id]);
            await conn.commit();
            void publishEmployeeRequestNotificationChanges(emailNotificationIds, companyId)
                .catch((error) => console.error('Unable to publish employee request notification event', error));
            certificateCommitted = Boolean(uploadedCertificate);
            supportingDocumentsCommitted = uploadedSupportingDocuments.length > 0;
            await logActivity({
                userId: me,
                module: 'documents',
                action: 'resubmitted',
                entityType: 'employee_request',
                entityId: id,
                details: { requestNo: row.request_no, kind, status, revisionNo: roundNo },
                ipAddress: req.ip,
            });
            await deliverNotificationsSafely(emailNotificationIds);
            res.json({ id, requestNo: row.request_no, status, revisionNo: roundNo, recordVersion: expectedVersion + 1 });
        }
        catch (error) {
            await conn.rollback();
            throw error;
        }
        finally {
            conn.release();
        }
    }
    catch (error) {
        if (uploadedCertificate && !certificateCommitted)
            fs.rmSync(uploadedCertificate.path, { force: true });
        if (!supportingDocumentsCommitted) {
            for (const file of uploadedSupportingDocuments)
                fs.rmSync(file.path, { force: true });
        }
        throw error;
    }
}
// ---------- แก้ไขคำขอระหว่างรอผู้จัดการ ----------
// แก้ข้อมูลในเอกสารฉบับเดิมเท่านั้น ไม่สร้างเลขที่ใหม่และไม่สร้างรอบพิจารณาใหม่
// จำกัดไว้ที่ pending_mgr เพื่อไม่ให้ผู้ยื่นแก้ข้อมูลหลังผู้อนุมัติผ่านขั้นแรกไปแล้ว
export async function update(req, res) {
    needDocumentModule(req);
    need(req, PERM.submit);
    const id = idParam(req), companyId = companyIdOf(req), me = req.user.id, today = todayBangkok();
    const expectedVersion = recordVersionOf(req);
    const kind = req.body?.kind;
    if (!KINDS.includes(kind))
        throw httpError(400, 'ประเภทเอกสารไม่ถูกต้อง');
    let raw = req.body?.values;
    if (typeof raw === 'string') {
        try {
            raw = JSON.parse(raw);
        }
        catch {
            throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
        }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
    const [userRows] = await db.query(`SELECT u.id, u.name, u.department_id, u.role_id, r.name AS role_name, dep.name AS department_name,
            COALESCE(cu.sick_leave_days, 0) AS sick, COALESCE(cu.personal_leave_days, 0) AS personal,
            COALESCE(cu.vacation_leave_days, 0) AS vacation
       FROM users u LEFT JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ?
       JOIN roles r ON r.id = u.role_id LEFT JOIN departments dep ON dep.id = u.department_id
      WHERE u.id = ? AND u.deleted_at IS NULL LIMIT 1`, [companyId, me]);
    const user = userRows[0];
    if (!user)
        throw httpError(404, 'User not found');
    // ไม่อัปโหลดไฟล์ผ่านการแก้ไขทั่วไป แต่คงสถานะใบรับรองเดิมจากข้อมูลที่โหลดในฟอร์มไว้
    const values = { ...raw, cert: Boolean(raw.cert) };
    const policy = await loadPolicy(companyId, today);
    const ctx = await buildContext(kind, values, user, policy, today);
    const { checks, values: v } = validateRequest(kind, values, ctx);
    const failed = checks.filter((check) => !check.ok);
    if (failed.length) {
        res.status(422).json({ message: 'ข้อมูลไม่ผ่านการตรวจสอบ', errors: failed.map((check) => ({ key: check.key, params: check.params })) });
        return;
    }
    if (kind === 'ot')
        oneOf(v.dayType, ['weekday', 'weekend', 'holiday'], 'ประเภทวันไม่ถูกต้อง');
    if (kind === 'timefix')
        oneOf(v.cause, ['forgot', 'device', 'offsite', 'other'], 'สาเหตุไม่ถูกต้อง');
    const head = headerFields(kind, v);
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(`SELECT id, request_no, kind, employee_user_id, status, record_version
         FROM employee_requests WHERE id = ? AND company_id = ? FOR UPDATE`, [id, companyId]);
        const row = rows[0];
        if (!row)
            throw httpError(404, 'ไม่พบเอกสาร');
        if (Number(row.employee_user_id) !== me)
            throw httpError(403, 'แก้ไขได้เฉพาะเอกสารของตนเอง');
        if (row.kind !== kind)
            throw httpError(400, 'ประเภทเอกสารต้องตรงกับเอกสารเดิม');
        if (row.status !== 'pending_mgr')
            throw httpError(409, 'แก้ไขได้เฉพาะเอกสารที่รอผู้จัดการพิจารณา');
        if (Number(row.record_version) !== expectedVersion)
            throw staleRecordError();
        const [headUpdate] = await conn.execute(`UPDATE employee_requests
          SET start_date = ?, end_date = ?, days = ?, reason = ?,
              updated_at = CURRENT_TIMESTAMP, record_version = record_version + 1
        WHERE id = ? AND company_id = ? AND status = 'pending_mgr' AND record_version = ?`, [head.start, head.end, head.days, head.reason, id, companyId, expectedVersion]);
        if (!headUpdate.affectedRows)
            throw staleRecordError();
        const s = (key) => nz(v[key]);
        if (kind === 'leave') {
            await conn.execute(`UPDATE employee_request_leave_details
            SET leave_type_id = ?, by_hour = ?, start_time = ?, end_time = ?, hours = ?,
                child_birth_date = ?, compassionate_relation = ? WHERE request_id = ?`, [ctx.leaveType.id, ctx.leaveType.allowByHour && v.byHour === true ? 1 : 0, s('start'), s('end'), num(v.hours), s('childBirthDate'), s('compassionateRelation'), id]);
        }
        else if (kind === 'ot') {
            await conn.execute(`UPDATE employee_request_ot_details SET day_type = ?, work_date = ?, start_time = ?, end_time = ?, hours = ?, task = ? WHERE request_id = ?`, [String(v.dayType), s('date'), s('start'), s('end'), num(v.hours), s('task'), id]);
        }
        else if (kind === 'timefix') {
            await conn.execute(`UPDATE employee_request_timefix_details SET fix_date = ?, cause = ?, in_time = ?, out_time = ? WHERE request_id = ?`, [s('date'), String(v.cause), s('inTime'), s('outTime'), id]);
        }
        else if (kind === 'outing') {
            await conn.execute(`UPDATE employee_request_outing_details
            SET outing_date = ?, out_time = ?, back_time = ?, place = ?, company_name = ?, address = ?,
                province = ?, district = ?, subdistrict = ?, postal_code = ?, country = ?, latitude = ?, longitude = ?,
                project_name = ?, customer_name = ?, customer_position = ?, phone = ?, work_details = ?, remark = ?
          WHERE request_id = ?`, [s('from'), s('outTime'), s('backTime'), s('address')?.slice(0, 255) ?? null, s('company'), s('address'),
                s('province'), s('district'), s('subdistrict'), s('postalCode'), s('country'), num(v.latitude), num(v.longitude),
                s('project'), s('customerName'), s('customerPosition'), s('phone'), s('workDetails'), s('remark'), id]);
            // รายการ SALE ที่สร้างจากเอกสารนอกสถานที่เป็นข้อมูลสะท้อน จึงต้องแก้ตามต้นฉบับด้วย
            await conn.execute(`UPDATE sale_activity
            SET activity_date = ?, start_time = ?, end_time = ?, customer_company = ?, address = ?, project = ?,
                customer_name = ?, position = ?, phone = ?, details = ?, notes = ?,
                record_version = record_version + 1
          WHERE source_type = 'document' AND source_id = ?`, [s('from'), s('outTime'), s('backTime') || s('outTime'), s('company'), s('address'), s('project'),
                s('customerName') || '', s('customerPosition') || '', s('phone') || '', s('workDetails') || '', s('remark') || '', id]);
        }
        await conn.commit();
        await logActivity({
            userId: me, module: 'documents', action: 'updated', entityType: 'employee_request', entityId: id,
            details: { requestNo: row.request_no, kind, status: row.status }, ipAddress: req.ip,
        });
        res.json({ id, requestNo: row.request_no, status: row.status, recordVersion: expectedVersion + 1 });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}
export async function medicalCertificate(req, res) {
    needDocumentModule(req);
    const id = idParam(req), companyId = companyIdOf(req), me = req.user.id;
    const [rows] = await db.query(`SELECT request.id, request.employee_user_id, request.manager_user_id, request.department_id, request.status,
            certificate.storage_path, certificate.original_name, certificate.mime_type
       FROM employee_requests request
       JOIN employee_request_medical_certificates certificate ON certificate.request_id = request.id
      WHERE request.id = ? AND request.company_id = ? LIMIT 1`, [id, companyId]);
    const certificate = rows[0];
    if (!certificate)
        throw httpError(404, 'ไม่พบใบรับรองแพทย์');
    const roleName = String(req.user.role?.name ?? '');
    const role = roleName.trim().toLowerCase();
    const myDept = await myManagedDeptId(db, req);
    const isDeptMgr = myDept !== null && Number(certificate.department_id) === myDept;
    const isHr = await isHrDivisionMember(me, companyId);
    const canApproveRequest = has(req, PERM.review) && Number(certificate.employee_user_id) !== me && ((certificate.status === 'pending_mgr' && (Number(certificate.manager_user_id) === me || isDeptMgr))
        || (certificate.status === 'pending_exec' && role === 'executive')
        || (certificate.status === 'pending_hr' && isHr));
    if (!(await canViewMedicalCertificate(me, Number(certificate.employee_user_id), companyId, roleName, id, canApproveRequest))) {
        throw httpError(404, 'ไม่พบใบรับรองแพทย์');
    }
    const resolved = path.resolve(certificate.storage_path);
    if (!resolved.startsWith(`${medicalCertificateDirectory}${path.sep}`) || !fs.existsSync(resolved)) {
        throw httpError(404, 'ไม่พบไฟล์ใบรับรองแพทย์');
    }
    if (req.query.preview === '1') {
        const mimeType = String(certificate.mime_type ?? '');
        if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) {
            throw httpError(415, 'ไฟล์นี้ไม่รองรับการแสดงตัวอย่าง กรุณาดาวน์โหลดไฟล์');
        }
        const safeName = path.basename(String(certificate.original_name ?? 'medical-certificate'));
        const fallbackName = safeName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_');
        const encodedName = encodeURIComponent(safeName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `inline; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.sendFile(resolved, (error) => {
            if (error && !res.headersSent)
                res.status(404).json({ message: 'ไม่พบไฟล์ใบรับรองแพทย์' });
        });
        return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(resolved, path.basename(certificate.original_name), (error) => {
        if (error && !res.headersSent)
            res.status(500).end();
    });
}
export async function supportingDocument(req, res) {
    needDocumentModule(req);
    const id = idParam(req), attachmentId = Number(req.params.attachmentId), companyId = companyIdOf(req), me = req.user.id;
    if (!Number.isSafeInteger(attachmentId) || attachmentId < 1)
        throw httpError(400, 'Invalid attachment id');
    const [rows] = await db.query(`SELECT request.employee_user_id, supporting.storage_path, supporting.original_name, supporting.mime_type
       FROM employee_request_supporting_documents supporting
       JOIN employee_requests request ON request.id = supporting.request_id
      WHERE request.id = ? AND supporting.id = ? AND request.company_id = ?
        AND supporting.disposal_status = 'active' LIMIT 1`, [id, attachmentId, companyId]);
    const attachment = rows[0];
    const roleName = String(req.user.role?.name ?? '');
    if (!attachment || !(await canViewMedicalCertificate(me, Number(attachment.employee_user_id), companyId, roleName, undefined, false, req.user.isSystemAdmin))) {
        throw httpError(404, 'ไม่พบเอกสารประกอบ');
    }
    const resolved = path.resolve(attachment.storage_path);
    if (!resolved.startsWith(`${supportingDocumentsDirectory}${path.sep}`) || !fs.existsSync(resolved)) {
        throw httpError(404, 'ไม่พบไฟล์เอกสารประกอบ');
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(resolved, path.basename(attachment.original_name), (error) => {
        if (error && !res.headersSent)
            res.status(500).end();
    });
}
async function decide(req, res, action, emailContext, options = {}) {
    if (options.internalSource !== 'sale_activity') {
        needDocumentModule(req);
        need(req, PERM.review);
    }
    const id = emailContext?.requestId ?? idParam(req);
    const companyId = emailContext?.companyId ?? companyIdOf(req);
    const me = req.user.id;
    let expectedVersion = emailContext ? 0 : recordVersionOf(req);
    const note = nz(req.body?.note);
    if (action === 'reject' && !note)
        throw httpError(400, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
    // อนุมัติไม่บังคับลายเซ็นแล้ว — ไม่เซ็นก็กดยืนยันได้ (ลายเซ็นเป็น optional)
    const signature = checkSignature(req.body?.signature, false);
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(`SELECT id, request_no, kind, employee_user_id, manager_user_id, executive_user_id, department_id, status, record_version, flow_json FROM employee_requests WHERE id = ? AND company_id = ? FOR UPDATE`, [id, companyId]);
        const row = rows[0];
        if (!row)
            throw httpError(404, 'Request not found');
        if (emailContext) {
            try {
                await lockAndConsumeEmailApprovalToken(conn, {
                    tokenHash: emailContext.tokenHash, requestId: id, approverUserId: me,
                    stage: emailContext.preview.stage, action,
                });
            }
            catch (error) {
                if (error instanceof Error && error.message === 'EMAIL_APPROVAL_TOKEN_INVALID') {
                    throw httpError(409, 'ลิงก์อนุมัติหมดอายุ ถูกใช้แล้ว หรือเอกสารเปลี่ยนสถานะ');
                }
                throw error;
            }
            // email token locks/validates the current document; use its version for the atomic update
            expectedVersion = Number(row.record_version);
        }
        else if (Number(row.record_version) !== expectedVersion) {
            throw staleRecordError();
        }
        if (row.employee_user_id === me)
            throw httpError(403, 'ไม่สามารถพิจารณาเอกสารของตนเองได้');
        const myRole = String(req.user.role?.name ?? '');
        let stage;
        if (row.status === 'pending_mgr')
            stage = 'manager';
        else if (row.status === 'pending_exec')
            stage = 'executive';
        else if (row.status === 'pending_hr')
            stage = 'hr';
        else
            throw httpError(409, 'เอกสารไม่อยู่ในสถานะรออนุมัติแล้ว');
        if (emailContext && approvalStageForStatus(row.status) !== emailContext.preview.stage) {
            throw httpError(409, 'ลิงก์อนุมัติไม่ตรงกับขั้นตอนปัจจุบันของเอกสาร');
        }
        // canActAtStage() ตรวจผู้จัดการตามแผนก/ผู้อนุมัติรายตัวแล้ว
        // ส่วน executive ที่กำหนดรายตัวต้องตรวจเพิ่ม เพราะสิทธิ์ executive เป็นสิทธิ์ระดับบทบาท
        if (stage === 'executive') {
            const assignedExecutiveId = Number(row.executive_user_id ?? 0);
            const isAdmin = String(myRole).trim().toLowerCase() === 'admin';
            if (assignedExecutiveId > 0 && assignedExecutiveId !== me && !isAdmin)
                throw httpError(403, 'ไม่มีสิทธิ์พิจารณาเอกสารนี้');
        }
        // กฎสิทธิ์ต่อขั้นรวมอยู่ที่ canActAtStage() ที่เดียว — ใช้ร่วมกับลิงก์อนุมัติทางอีเมล
        const myManagedDepartment = stage === 'manager' ? await myManagedDeptId(conn, req) : null;
        const otherHrIds = await findHrUserIds(conn, companyId, row.employee_user_id);
        const allowed = canActAtStage(stage, {
            userId: me,
            roleName: myRole,
            isHrMember: stage === 'hr' && (await findHrUserIds(conn, companyId)).includes(me),
            managesRequestDepartment: myManagedDepartment !== null && Number(row.department_id) === myManagedDepartment,
        }, {
            managerUserId: row.manager_user_id === null ? null : Number(row.manager_user_id),
            hasOtherHrApprovers: otherHrIds.length > 0,
        });
        if (!allowed)
            throw httpError(403, 'ไม่มีสิทธิ์พิจารณาเอกสารนี้');
        // เอกสารที่ต้องผ่าน HR จะบันทึกหลัง HR อนุมัติเท่านั้น แม้ snapshot เก่าจะระบุขั้นก่อนหน้า
        let flowSnapshot = null;
        flowSnapshot = parseFlowJson(row.flow_json);
        const requiresHr = !flowSnapshot || flowSnapshot.hr === true || flowSnapshot.stages?.includes('pending_hr') === true;
        const isRecordStage = requiresHr ? stage === 'hr' : flowSnapshot?.recordAfterStage === stage;
        const next = nextRequestStatus({
            action, currentStatus: row.status, recordAtCurrentStage: isRecordStage,
            requiresHr, requiresExecutive: flowSnapshot?.executive === true,
        });
        const [update] = await conn.execute(`UPDATE employee_requests SET status = ?, rejected_stage = ?, rejection_note = ?,
              last_rejected_at = IF(? = 'reject', CURRENT_TIMESTAMP, last_rejected_at),
              decided_at = IF(? IN ('approved','rejected'), CURRENT_TIMESTAMP, NULL),
              record_version = record_version + 1
        WHERE id = ? AND status = ? AND record_version = ?`, [next, action === 'reject' ? stage : null, action === 'reject' ? note : null, action, next, id, row.status, expectedVersion]);
        if (!update.affectedRows)
            throw staleRecordError();
        // ซิงก์สถานะรายการ SALE ให้ตรงกับสถานะจริงของคำขอเอกสาร
        const saleStatus = next === 'pending_exec' ? 'pending_executive' : next === 'pending_hr' ? 'pending_hr' : next === 'approved' ? 'approved' : next === 'rejected' ? 'rejected' : null;
        if (saleStatus) {
            await conn.execute(`UPDATE sale_activity a JOIN employee_requests r ON r.id = a.source_id AND a.source_type = 'document'
            SET a.status = ?, a.current_approver_id = IF(? = 'pending_executive', r.executive_user_id, NULL),
                a.record_version = a.record_version + 1,
                a.approved_by = IF(? = 'approved', ?, a.approved_by),
                a.rejected_by = IF(? = 'rejected', ?, a.rejected_by),
                a.rejection_reason = IF(? = 'rejected', ?, a.rejection_reason),
                a.approved_at = IF(? = 'approved', CURRENT_TIMESTAMP, a.approved_at),
                a.rejected_at = IF(? = 'rejected', CURRENT_TIMESTAMP, a.rejected_at)
          WHERE a.user_id = r.employee_user_id AND r.id = ?`, [saleStatus, saleStatus, saleStatus, me, saleStatus, me, saleStatus, note, saleStatus, saleStatus, id]);
        }
        const [names] = await conn.query(`SELECT u.name, dep.name AS department_name FROM users u
         JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
         LEFT JOIN departments dep ON dep.id = cu.department_id AND dep.company_id = cu.company_id
        WHERE u.id = ? LIMIT 1`, [companyId, me]);
        const signatureFileId = signature ? await storeSignatureImage(conn, signature, { department: names[0]?.department_name, userName: names[0]?.name, userId: me }) : null;
        await conn.execute(`INSERT INTO employee_request_signatures (request_id, stage, action, signer_user_id, signer_name, signature_file_id, note) VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, stage, action === 'approve' ? 'approved' : 'rejected', me, names[0]?.name ?? '', signatureFileId, note]);
        // จดจำลายเซ็นเฉพาะเมื่อมีลายเซ็นจริง (กดยืนยันโดยไม่เซ็น = ไม่บันทึก)
        if (action === 'approve' && req.body?.rememberSignature === true && signatureFileId !== null) {
            await rememberUserSignature(conn, me, signatureFileId);
        }
        const emailNotificationIds = await notify(conn, [row.employee_user_id], id, next === 'approved' ? 'approved'
            : next === 'rejected' ? 'rejected'
                : next === 'pending_hr' ? 'forwarded_to_hr' : 'forwarded_to_exec', approvalStageForStatus(next));
        // ไม่อนุมัติ → ย้ายไฟล์ใบรับรองแพทย์ไปโฟลเดอร์พัก เก็บไว้อีก 30 วันก่อนลบจริง
        let certificatePaths = [];
        let supportingDocumentsToDispose = [];
        if (action === 'reject') {
            const [certRows] = await conn.query(`SELECT storage_path FROM employee_request_medical_certificates WHERE request_id = ? AND disposal_status = 'active'`, [id]);
            certificatePaths = certRows.map((cert) => String(cert.storage_path));
            if (certificatePaths.length) {
                await conn.execute(`UPDATE employee_request_medical_certificates
             SET disposal_status = 'retained', disposal_at = DATE_ADD(NOW(), INTERVAL ? DAY), moved_at = NOW()
           WHERE request_id = ? AND disposal_status = 'active'`, [MEDICAL_CERTIFICATE_RETENTION_DAYS, id]);
                await conn.execute(`UPDATE employee_request_leave_details SET has_medical_certificate = 0 WHERE request_id = ?`, [id]);
            }
            const [supportingRows] = await conn.query(`SELECT id, storage_path FROM employee_request_supporting_documents
          WHERE request_id = ? AND disposal_status = 'active'`, [id]);
            supportingDocumentsToDispose = supportingRows.map((document) => ({
                id: Number(document.id), storage_path: String(document.storage_path),
            }));
            if (supportingDocumentsToDispose.length) {
                await conn.execute(`UPDATE employee_request_supporting_documents
             SET disposal_status = 'retained', disposal_at = DATE_ADD(NOW(), INTERVAL ? DAY), moved_at = NOW()
           WHERE request_id = ? AND disposal_status = 'active'`, [MEDICAL_CERTIFICATE_RETENTION_DAYS, id]);
            }
        }
        if (next === 'pending_exec') {
            // ขั้น executive: แจ้งผู้ประกอบการที่กำหนดเอง (ถ้ามี) หรือทุกคนผู้ประกอบการ
            const execId = Number(row.executive_user_id ?? 0);
            emailNotificationIds.push(...(await notify(conn, execId ? [execId] : await findExecUserIds(conn, companyId), id, 'submitted', 'executive')));
        }
        if (next === 'pending_hr') {
            // ขั้น HR: แจ้งทุกคนใน HR Div. (ยกเว้นผู้ยื่น) — ใครอนุมัติก็ได้; ถ้าไม่มี HR คนอื่น fallback executive/admin
            const hrRecipients = otherHrIds.length ? otherHrIds : await findExecUserIds(conn, companyId);
            emailNotificationIds.push(...(await notify(conn, hrRecipients, id, 'submitted', 'hr')));
        }
        await conn.execute(`UPDATE employee_request_email_approval_tokens SET revoked_at = CURRENT_TIMESTAMP
        WHERE request_id = ? AND revoked_at IS NULL`, [id]);
        await conn.commit();
        void publishEmployeeRequestNotificationChanges(emailNotificationIds, companyId)
            .catch((error) => console.error('Unable to publish employee request notification event', error));
        await deliverNotificationsSafely(emailNotificationIds);
        // ย้ายไฟล์จริงไปโฟลเดอร์พักหลัง commit DB สำเร็จ (ถ้าย้ายไม่ได้ก็ไม่กระทบธุรกรรม)
        // เปลี่ยนชื่อไฟล์ + stored_name ใน DB ด้วย เพื่อไม่ให้ชน unique key กับไฟล์อัปโหลดใหม่ที่ใช้ชื่อเดิม
        const disposalPaths = [];
        const movedStoredNames = [];
        for (const certPath of certificatePaths) {
            const moved = moveMedicalCertificateToDisposal(certPath);
            if (moved) {
                disposalPaths.push(moved.path);
                movedStoredNames.push(moved.storedName);
            }
        }
        if (disposalPaths.length) {
            await db.execute(`UPDATE employee_request_medical_certificates
           SET storage_path = ?, stored_name = ? WHERE request_id = ?`, [disposalPaths[0], movedStoredNames[0], id]);
        }
        for (const document of supportingDocumentsToDispose) {
            const moved = moveSupportingDocumentToDisposal(document.storage_path);
            if (moved) {
                await db.execute(`UPDATE employee_request_supporting_documents SET storage_path = ?, stored_name = ? WHERE id = ?`, [moved.path, moved.storedName, document.id]);
            }
        }
        await logActivity({
            userId: me,
            module: 'documents',
            action: action === 'approve' ? 'approved' : 'rejected',
            entityType: 'employee_request',
            entityId: id,
            details: { requestNo: row.request_no, kind: row.kind, status: next, stage, channel: emailContext ? 'email' : 'web' },
            ipAddress: req.ip,
        });
        res.json({ id, status: next, recordVersion: expectedVersion + 1 });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}
/**
 * Run the canonical employee-request approval workflow for a linked SALE
 * outside-work row.  This intentionally delegates to decide() instead of
 * duplicating status, assignment, signature and notification logic in SALE.
 */
export async function decideLinkedEmployeeRequest(req, requestId, action) {
    if (!Number.isSafeInteger(requestId) || requestId < 1)
        throw httpError(400, 'Request not found');
    const proxy = Object.create(req);
    proxy.params = { ...req.params, id: String(requestId) };
    proxy.body = {
        ...(req.body ?? {}),
        recordVersion: req.body?.recordVersion ?? req.body?.record_version,
    };
    let responseBody = null;
    const response = {
        json(body) {
            responseBody = body;
            return response;
        },
    };
    await decide(proxy, response, action, undefined, { internalSource: 'sale_activity' });
    if (!responseBody)
        throw httpError(500, 'ไม่สามารถบันทึกผลการพิจารณาได้');
    return responseBody;
}
export const approve = (req, res) => decide(req, res, 'approve');
export const reject = (req, res) => decide(req, res, 'reject');
export async function confirmEmailApproval(input) {
    const emailContext = await inspectEmailApprovalToken(input.token, input.action);
    if (!emailContext)
        throw httpError(404, 'ลิงก์อนุมัติไม่ถูกต้อง หมดอายุ หรือไม่มีสิทธิ์');
    const note = nz(input.note);
    if (input.action === 'reject' && !note)
        throw httpError(400, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
    const request = {
        params: { id: String(emailContext.requestId) }, body: { note }, user: emailContext.actor, ip: null,
    };
    let responseBody = null;
    const response = { json: (body) => { responseBody = body; return response; } };
    await decide(request, response, input.action, emailContext);
    if (!responseBody)
        throw httpError(500, 'ไม่สามารถบันทึกผลการพิจารณาได้');
    return responseBody;
}
export async function cancel(req, res) {
    needDocumentModule(req);
    need(req, PERM.cancel);
    const id = idParam(req);
    const expectedVersion = recordVersionOf(req);
    const companyId = companyIdOf(req);
    const me = req.user.id;
    const roleName = String(req.user.role?.name ?? '').trim().toLowerCase();
    const isHr = await isHrDivisionMember(me, companyId);
    const managedDepartmentId = await myManagedDeptId(db, req);
    // ดึง path ไฟล์ใบรับรองแพทย์ไว้ก่อน (เผื่อย้ายไฟล์หลังยกเลิกสำเร็จ)
    const [certRows] = await db.query(`SELECT certificate.storage_path FROM employee_request_medical_certificates certificate
       JOIN employee_requests request ON request.id = certificate.request_id
      WHERE certificate.request_id = ? AND request.company_id = ? AND certificate.disposal_status = 'active'`, [id, companyId]);
    const [supportingRows] = await db.query(`SELECT supporting.id, supporting.storage_path FROM employee_request_supporting_documents supporting
       JOIN employee_requests request ON request.id = supporting.request_id
      WHERE supporting.request_id = ? AND request.company_id = ? AND supporting.disposal_status = 'active'`, [id, companyId]);
    // ผู้รับแจ้งเตือน: ผู้อนุมัติที่กำลังรอเอกสารอยู่ (จะได้รู้ว่าถูกยกเลิกไปแล้ว ไม่ต้องพิจารณา)
    const [beforeRows] = await db.query(`SELECT status, record_version, manager_user_id, department_id, employee_user_id
       FROM employee_requests WHERE id = ? AND company_id = ? LIMIT 1`, [id, companyId]);
    const before = beforeRows[0];
    if (!before)
        throw httpError(404, 'Request not found');
    if (Number(before.record_version) !== expectedVersion)
        throw staleRecordError();
    const isOwner = Number(before.employee_user_id) === me;
    const isPending = ['pending_mgr', 'pending_exec', 'pending_hr'].includes(before.status);
    const ownerCanCancel = isOwner && (before.status === 'pending_mgr'
        || before.status === 'pending_exec'
        || (before.status === 'pending_hr' && before.manager_user_id === null));
    const managerCanCancel = roleName === 'manager'
        && managedDepartmentId !== null
        && Number(before.department_id) === managedDepartmentId
        && isPending;
    const hrCanCancel = isHr && ['pending_hr', 'approved'].includes(before.status);
    if (!ownerCanCancel && !managerCanCancel && !hrCanCancel) {
        throw httpError(409, 'ไม่มีสิทธิ์ยกเลิกเอกสารนี้ หรือเอกสารอยู่ในสถานะที่ยกเลิกไม่ได้');
    }
    const cancelRecipients = [];
    if (!isOwner)
        cancelRecipients.push(Number(before.employee_user_id));
    if (!isOwner && isPending) {
        if (before.status === 'pending_mgr' && before.manager_user_id)
            cancelRecipients.push(Number(before.manager_user_id));
        else if (before.status === 'pending_exec')
            cancelRecipients.push(...await findExecUserIds(db, companyId));
        else if (before.status === 'pending_hr')
            cancelRecipients.push(...(await findHrUserIds(db, companyId, before.employee_user_id)).length
                ? await findHrUserIds(db, companyId, before.employee_user_id)
                : await findExecUserIds(db, companyId));
    }
    const [result] = await db.execute(`UPDATE employee_requests
        SET status = 'cancelled', decided_at = CURRENT_TIMESTAMP, record_version = record_version + 1
      WHERE id = ? AND company_id = ? AND status = ? AND record_version = ?`, [id, companyId, before.status, expectedVersion]);
    if (!result.affectedRows)
        throw staleRecordError();
    // รายการ SALE ที่เป็นข้อมูลสะท้อนต้องเปลี่ยน version พร้อมเอกสารต้นทาง
    await db.execute(`UPDATE sale_activity
        SET status = 'cancelled', current_approver_id = NULL, record_version = record_version + 1
      WHERE source_type = 'document' AND source_id = ?
        AND status IN ('draft', 'pending_manager', 'pending_hr', 'pending_executive')`, [id]);
    await db.execute(`UPDATE employee_request_email_approval_tokens SET revoked_at = CURRENT_TIMESTAMP
      WHERE request_id = ? AND revoked_at IS NULL`, [id]);
    const notificationIds = await notify(db, cancelRecipients.filter((userId) => userId !== me), id, 'cancelled');
    void publishEmployeeRequestNotificationChanges(notificationIds, companyId)
        .catch((error) => console.error('Unable to publish employee request notification event', error));
    // ยกเลิกแล้ว → ย้ายไฟล์ใบรับรองแพทย์ไปโฟลเดอร์พัก เก็บไว้อีก 30 วันก่อนลบจริง
    let disposalPaths = [];
    let movedStoredNames = [];
    if (certRows.length) {
        await db.execute(`UPDATE employee_request_medical_certificates
         SET disposal_status = 'retained', disposal_at = DATE_ADD(NOW(), INTERVAL ? DAY), moved_at = NOW()
       WHERE request_id = ? AND disposal_status = 'active'`, [MEDICAL_CERTIFICATE_RETENTION_DAYS, id]);
        await db.execute(`UPDATE employee_request_leave_details SET has_medical_certificate = 0 WHERE request_id = ?`, [id]);
        for (const cert of certRows) {
            const moved = moveMedicalCertificateToDisposal(cert.storage_path);
            if (moved) {
                disposalPaths.push(moved.path);
                movedStoredNames.push(moved.storedName);
            }
        }
        if (disposalPaths.length) {
            await db.execute(`UPDATE employee_request_medical_certificates
           SET storage_path = ?, stored_name = ? WHERE request_id = ?`, [disposalPaths[0], movedStoredNames[0], id]);
        }
    }
    if (supportingRows.length) {
        await db.execute(`UPDATE employee_request_supporting_documents
         SET disposal_status = 'retained', disposal_at = DATE_ADD(NOW(), INTERVAL ? DAY), moved_at = NOW()
       WHERE request_id = ? AND disposal_status = 'active'`, [MEDICAL_CERTIFICATE_RETENTION_DAYS, id]);
        for (const document of supportingRows) {
            const moved = moveSupportingDocumentToDisposal(document.storage_path);
            if (moved) {
                await db.execute(`UPDATE employee_request_supporting_documents SET storage_path = ?, stored_name = ? WHERE id = ?`, [moved.path, moved.storedName, document.id]);
            }
        }
    }
    const [rows] = await db.query(`SELECT request_no, kind FROM employee_requests WHERE id = ? AND company_id = ? LIMIT 1`, [id, companyId]);
    if (!rows.length)
        throw httpError(404, 'Request not found');
    await logActivity({
        userId: req.user.id,
        module: 'documents',
        action: 'cancelled',
        entityType: 'employee_request',
        entityId: id,
        details: { requestNo: rows[0].request_no, kind: rows[0].kind, status: 'cancelled' },
        ipAddress: req.ip,
    });
    res.json({ id, status: 'cancelled', recordVersion: expectedVersion + 1 });
}
// ---------- Dry-run ตรวจเงื่อนไข (ให้ฟอร์มแสดง checklist สด) ----------
export async function validate(req, res) {
    if (!req.user.isSystemAdmin)
        need(req, PERM.submit);
    const companyId = companyIdOf(req), today = todayBangkok();
    const kind = req.body?.kind;
    if (!KINDS.includes(kind))
        throw httpError(400, 'ประเภทเอกสารไม่ถูกต้อง');
    const raw = req.body?.values;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw httpError(400, 'ข้อมูลเอกสารไม่ถูกต้อง');
    const user = await submissionUserForCompany(companyId, req.user.id, Boolean(req.user.isSystemAdmin));
    if (!user)
        throw httpError(404, 'User not found');
    const policy = await loadPolicy(companyId, today);
    const ctx = await buildContext(kind, raw, user, policy, today);
    const result = validateRequest(kind, raw, ctx);
    res.json(result);
}
// ---------- รายการ/ใบที่ใช้ร่วมกับการแจ้งเตือน ----------
const LIST_COLUMNS = `r.id, r.request_no, r.kind, r.status, r.record_version, r.days, r.reason, r.rejection_note, r.rejected_stage,
  r.info_request_stage, r.info_request_note, r.info_requested_by, DATE_FORMAT(r.info_requested_at,'%Y-%m-%dT%H:%i:%s') AS info_requested_at, r.submitted_at,
  r.revision_no, DATE_FORMAT(r.resubmitted_at,'%Y-%m-%dT%H:%i:%s') AS resubmitted_at,
  DATE_FORMAT(COALESCE(r.last_rejected_at, IF(r.status = 'rejected', r.decided_at, NULL)),'%Y-%m-%dT%H:%i:%s') AS last_rejected_at,
  (r.revision_no + IF(r.status = 'rejected', 1, 0)) AS rejection_count,
  previous.request_no AS resubmitted_from_request_no,
  DATE_FORMAT(r.start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(r.end_date,'%Y-%m-%d') AS end_date,
  r.employee_user_id, eu.name AS employee_name, eu.avatar_path AS employee_avatar_url, dep.name AS department_name,
  lt.code AS leave_type, ot.hours AS ot_hours, ot.task AS ot_task, outing.place AS place`;
const LIST_JOINS = `LEFT JOIN employee_requests previous ON previous.id = r.resubmitted_from_id
  JOIN users eu ON eu.id = r.employee_user_id
  LEFT JOIN departments dep ON dep.id = r.department_id
  LEFT JOIN employee_request_leave_details dl ON dl.request_id = r.id
  LEFT JOIN leave_types lt ON lt.id = dl.leave_type_id
  LEFT JOIN employee_request_ot_details ot ON ot.request_id = r.id
  LEFT JOIN employee_request_outing_details outing ON outing.request_id = r.id`;
const listRow = (row) => ({ ...withAvatarUrls(camelize(row)), days: row.days === null ? null : Number(row.days), otHours: row.ot_hours === null ? null : Number(row.ot_hours) });
export async function notifications(req, res) {
    needDocumentModule(req);
    const [rows] = await db.query(`SELECT n.id AS notification_id, n.event, n.is_read, n.created_at, ${LIST_COLUMNS}
       FROM employee_request_notifications n
       JOIN employee_requests r ON r.id = n.request_id
       ${LIST_JOINS}
      WHERE n.recipient_user_id = ? AND r.company_id = ?
      ORDER BY n.created_at DESC, n.id DESC LIMIT 200`, [req.user.id, companyIdOf(req)]);
    res.json(rows.map((row) => ({ ...listRow(row), isRead: Boolean(row.is_read) })));
}
export async function readNotifications(req, res) {
    needDocumentModule(req);
    need(req, PERM.notifications);
    const id = req.body?.id === undefined ? null : Number(req.body.id);
    if (id !== null && (!Number.isSafeInteger(id) || id < 1))
        throw httpError(400, 'Invalid notification id');
    await db.execute(`UPDATE employee_request_notifications n
       JOIN employee_requests r ON r.id = n.request_id
        SET n.is_read = 1, n.read_at = CURRENT_TIMESTAMP
      WHERE n.recipient_user_id = ? AND r.company_id = ? AND n.is_read = 0 ${id === null ? '' : 'AND n.id = ?'}`, id === null ? [req.user.id, companyIdOf(req)] : [req.user.id, companyIdOf(req), id]);
    emitNotificationChanged([req.user.id]);
    res.status(204).end();
}
// ---------- badge (sidebar): เอกสารรอตนเซ็น + แจ้งเตือนยังไม่อ่าน ----------
export async function badges(req, res) {
    needDocumentModule(req);
    const companyId = companyIdOf(req), me = req.user.id;
    const myRole = String(req.user.role?.name ?? '');
    const canReview = has(req, PERM.review);
    const isExec = canReview && myRole === 'executive';
    const isHrBadge = canReview && (await findHrUserIds(db, companyId)).includes(me);
    const myDept = canReview ? await myManagedDeptId(db, req) : null;
    // รอนุมัติตามขั้นตอนที่กำหนดให้ role ของบริษัทนั้น
    // status คือขั้นปัจจุบันที่ compute จาก flow snapshot แล้ว จึงไม่ต้องอ่าน JSON ใน SQL
    // (ฐาน production ใช้ MySQL 5.6 ซึ่งไม่มี JSON_EXTRACT)
    const [pendingRows] = await db.query(`SELECT COUNT(*) AS n FROM employee_requests r
      WHERE r.company_id = ? AND r.employee_user_id <> ?
        AND ((${canReview ? `r.status = 'pending_mgr' AND (r.manager_user_id = ? OR r.department_id = ?)` : '0 = 1'})
          ${isExec ? `OR r.status = 'pending_exec'` : ''}
          ${isHrBadge ? `OR r.status = 'pending_hr'` : ''})`, canReview ? [companyId, me, me, myDept ?? -1] : [companyId, me]);
    const [unreadRows] = await db.query(`SELECT
       (SELECT COUNT(*) FROM employee_request_notifications n
          JOIN employee_requests r ON r.id = n.request_id
         WHERE n.recipient_user_id = ? AND r.company_id = ? AND n.is_read = 0)
       +
       (SELECT COUNT(*) FROM tax_certificate_notifications n
          JOIN tax_certificates t ON t.id = n.tax_certificate_id
         WHERE n.recipient_user_id = ? AND t.company_id = ? AND n.is_read = 0) AS n`, [me, companyId, me, companyId]);
    res.json({ pendingApproval: Number(pendingRows[0]?.n ?? 0), unreadNotifications: Number(unreadRows[0]?.n ?? 0) });
}
// ---------- สรุปสำหรับ dashboard (เอกสารของตัวเอง + โควตาลาคงเหลือ) ----------
export async function dashboardSummary(req, res) {
    needDocumentModule(req);
    const companyId = companyIdOf(req), me = req.user.id, today = todayBangkok();
    const [policyRowData] = await db.query(`${POLICY_SELECT} WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC LIMIT 1`, [companyId, today, today]);
    const policy = policyRowData[0] ? policyRow(policyRowData[0]) : null;
    const [stats] = await db.query(`SELECT COUNT(*) AS total,
            SUM(status IN ('pending_mgr','pending_exec','pending_hr')) AS pending,
            SUM(status = 'approved') AS approved,
            SUM(status = 'rejected') AS rejected
       FROM employee_requests WHERE company_id = ? AND employee_user_id = ? AND status <> 'cancelled'`, [companyId, me]);
    const balances = [];
    if (policy) {
        const [entRow] = await db.query(`SELECT COALESCE(cu.sick_leave_days, 0) AS sick, COALESCE(cu.personal_leave_days, 0) AS personal, COALESCE(cu.vacation_leave_days, 0) AS vacation
         FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
        WHERE u.id = ? AND u.is_active = 1 AND u.deleted_at IS NULL LIMIT 1`, [companyId, me]);
        const entitlement = { sick: Number(entRow[0]?.sick ?? 0), personal: Number(entRow[0]?.personal ?? 0), vacation: Number(entRow[0]?.vacation ?? 0) };
        const [usage] = await db.query(`SELECT lt.balance_bucket,
              SUM(CASE WHEN r.status = 'approved' THEN COALESCE(r.days, 0) ELSE 0 END) AS used,
              SUM(CASE WHEN r.status IN ('pending_mgr','pending_exec','pending_hr') THEN COALESCE(r.days, 0) ELSE 0 END) AS pending
         FROM employee_requests r
         JOIN employee_request_leave_details dl ON dl.request_id = r.id
         JOIN leave_types lt ON lt.id = dl.leave_type_id
        WHERE r.company_id = ? AND r.employee_user_id = ? AND r.kind = 'leave' AND r.status <> 'cancelled' AND r.start_date BETWEEN ? AND ?
        GROUP BY lt.balance_bucket`, [companyId, me, policy.yearStart, policy.yearEnd]);
        const byBucket = {};
        for (const row of usage)
            byBucket[String(row.balance_bucket)] = { used: Number(row.used), pending: Number(row.pending) };
        const labelTh = { sick: 'ลาป่วย', personal: 'ลากิจ', vacation: 'ลาพักร้อน' };
        for (const bucket of ['sick', 'personal', 'vacation']) {
            const total = entitlement[bucket];
            const used = byBucket[bucket]?.used ?? 0, pending = byBucket[bucket]?.pending ?? 0;
            balances.push({ id: bucket, title: labelTh[bucket] ? `${labelTh[bucket]}คงเหลือ` : bucket, total, used, pending, remaining: Math.max(0, total - used - pending) });
        }
    }
    res.json({
        stats: {
            total: Number(stats[0]?.total ?? 0), pending: Number(stats[0]?.pending ?? 0),
            approved: Number(stats[0]?.approved ?? 0), rejected: Number(stats[0]?.rejected ?? 0),
        },
        balances,
        recent: [],
    });
}
// ---------- รายชื่อพนักงาน + โควตาลา (หน้า ledger) ----------
// มองเห็น: admin/HR เห็นทั้งบริษัท · ผู้จัดการเห็นลูกน้องในแผนกตัวเอง · คนอื่นเห็นตัวเอง
export async function people(req, res) {
    needDocumentModule(req);
    const me = req.user.id, companyId = companyIdOf(req), today = todayBangkok();
    // HR = มีสิทธิ์พิจารณา + อยู่แผนก HR Div.
    const isHr = has(req, PERM.review) && String(req.user?.department ?? '').trim().toLowerCase() === 'hr div.';
    const myRole = String(req.user.role?.name ?? '');
    const seeAll = isHr || req.user.isSystemAdmin;
    const isManager = myRole === 'manager';
    const managerDepartmentId = isManager ? await myManagedDeptId(db, req) : null;
    const [policyRows] = await db.query(`${POLICY_SELECT} WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC LIMIT 1`, [companyId, today, today]);
    const policy = policyRows[0] ? policyRow(policyRows[0]) : null;
    const [rows] = await db.query(`SELECT u.id, u.name, u.email, (u.is_active AND cu.membership_status = 'active') AS is_active,
            dep.name AS department_name, cu.employee_code, cu.email_notifications_enabled,
            COALESCE(cu.sick_leave_days, 0) AS sick, COALESCE(cu.personal_leave_days, 0) AS personal,
            COALESCE(cu.vacation_leave_days, 0) AS vacation, COALESCE(cu.other_leave_days, 0) AS other,
            DATE_FORMAT(cu.employment_start_date,'%Y-%m-%d') AS start_date,
            DATE_FORMAT(cu.appointed_date,'%Y-%m-%d') AS appointed_date
       FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ?
       JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
       JOIN company_roles employee_role ON employee_role.id = cur.company_role_id AND employee_role.company_id = cu.company_id
       LEFT JOIN departments dep ON dep.id = cu.department_id AND dep.company_id = cu.company_id
      WHERE u.deleted_at IS NULL AND u.is_active = 1 AND cu.membership_status = 'active'
        AND LOWER(TRIM(employee_role.name)) <> 'admin'
        AND ${seeAll
        ? '1 = 1'
        : isManager
            ? '(u.id = ? OR cu.department_id = ?)'
            : 'u.id = ?'}
      ORDER BY u.name`, seeAll ? [companyId] : isManager ? [companyId, me, managerDepartmentId ?? -1] : [companyId, me]);
    const [usageRows] = policy ? await db.query(`SELECT r.employee_user_id,
            SUM(CASE WHEN lt.balance_bucket = 'sick' AND r.status = 'approved' THEN COALESCE(r.days, 0) ELSE 0 END) AS sick_used,
            SUM(CASE WHEN lt.balance_bucket = 'sick' AND r.status IN ('pending_mgr','pending_exec','pending_hr') THEN COALESCE(r.days, 0) ELSE 0 END) AS sick_pending,
            SUM(CASE WHEN lt.balance_bucket = 'personal' AND r.status = 'approved' THEN COALESCE(r.days, 0) ELSE 0 END) AS personal_used,
            SUM(CASE WHEN lt.balance_bucket = 'personal' AND r.status IN ('pending_mgr','pending_exec','pending_hr') THEN COALESCE(r.days, 0) ELSE 0 END) AS personal_pending,
            SUM(CASE WHEN lt.balance_bucket = 'vacation' AND r.status = 'approved' THEN COALESCE(r.days, 0) ELSE 0 END) AS vacation_used,
            SUM(CASE WHEN lt.balance_bucket = 'vacation' AND r.status IN ('pending_mgr','pending_exec','pending_hr') THEN COALESCE(r.days, 0) ELSE 0 END) AS vacation_pending
       FROM employee_requests r
       JOIN employee_request_leave_details dl ON dl.request_id = r.id
       JOIN leave_types lt ON lt.id = dl.leave_type_id
      WHERE r.company_id = ? AND r.kind = 'leave' AND r.status <> 'cancelled'
        AND r.start_date BETWEEN ? AND ?
      GROUP BY r.employee_user_id`, [companyId, policy.yearStart, policy.yearEnd]) : [[]];
    const usageByEmployee = new Map(usageRows.map((row) => [Number(row.employee_user_id), row]));
    res.json(rows.map((row) => ({
        ...camelize(row), isActive: Boolean(row.is_active),
        emailNotificationsEnabled: row.email_notifications_enabled === null ? null : Boolean(row.email_notifications_enabled),
        sick: Number(row.sick), personal: Number(row.personal), vacation: Number(row.vacation), other: Number(row.other),
        sickUsed: policy ? Number(usageByEmployee.get(Number(row.id))?.sick_used ?? 0) : null,
        sickPending: policy ? Number(usageByEmployee.get(Number(row.id))?.sick_pending ?? 0) : null,
        personalUsed: policy ? Number(usageByEmployee.get(Number(row.id))?.personal_used ?? 0) : null,
        personalPending: policy ? Number(usageByEmployee.get(Number(row.id))?.personal_pending ?? 0) : null,
        vacationUsed: policy ? Number(usageByEmployee.get(Number(row.id))?.vacation_used ?? 0) : null,
        vacationPending: policy ? Number(usageByEmployee.get(Number(row.id))?.vacation_pending ?? 0) : null,
    })));
}
export async function outingReport(req, res) {
    needDocumentModule(req);
    need(req, PERM.report);
    const companyId = companyIdOf(req), me = req.user.id;
    const departmentName = String(req.user.department ?? '').trim().toLowerCase();
    const canSelectEmployee = req.user.isSystemAdmin || departmentName === 'hr div.';
    const from = String(req.query.from ?? '');
    const to = String(req.query.to ?? '');
    const isDate = (value) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
            return false;
        const date = new Date(`${value}T00:00:00Z`);
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    if (!isDate(from) || !isDate(to) || from > to)
        throw httpError(400, 'ช่วงวันที่รายงานไม่ถูกต้อง');
    const requestedEmployeeId = req.query.employeeId === undefined ? me : Number(req.query.employeeId);
    if (!Number.isSafeInteger(requestedEmployeeId) || requestedEmployeeId < 1)
        throw httpError(400, 'รหัสพนักงานไม่ถูกต้อง');
    if (!canSelectEmployee && requestedEmployeeId !== me) {
        const [relatedRows] = await db.query(`SELECT 1
         FROM employee_requests related
         JOIN employee_request_signatures signature
           ON signature.request_id = related.id AND signature.signer_user_id = ? AND signature.action = 'approved'
        WHERE related.company_id = ? AND related.employee_user_id = ?
          AND related.kind = 'outing' AND related.status = 'approved'
        LIMIT 1`, [me, companyId, requestedEmployeeId]);
        if (!relatedRows.length)
            throw httpError(403, 'ไม่มีสิทธิ์ดูรายงานของพนักงานคนนี้');
    }
    const relatedRequestsOnly = !canSelectEmployee && requestedEmployeeId !== me
        ? `AND EXISTS (
         SELECT 1 FROM employee_request_signatures related
          WHERE related.request_id = r.id AND related.signer_user_id = ? AND related.action = 'approved'
       )`
        : '';
    const relatedRequestParams = relatedRequestsOnly ? [me] : [];
    const [outingRows] = await db.query(`SELECT 'outing' AS report_kind, r.id, r.request_no, r.status,
            DATE_FORMAT(COALESCE(r.start_date, o.outing_date), '%Y-%m-%d') AS from_date,
            DATE_FORMAT(COALESCE(r.end_date, o.outing_date), '%Y-%m-%d') AS to_date,
            TIME_FORMAT(o.out_time, '%H:%i') AS out_time, TIME_FORMAT(o.back_time, '%H:%i') AS back_time,
            u.name AS employee_name, o.company_name, o.address, o.province, o.district, o.subdistrict,
            o.postal_code, o.country, o.latitude, o.longitude, o.project_name, o.customer_name,
            o.customer_position, o.phone, o.work_details, o.remark,
            submitter_image.signature_image AS submitter_signature_image,
            approved.signer_name AS approved_by, approved_image.signature_image AS approved_signature_image
       FROM employee_requests r
       JOIN employee_request_outing_details o ON o.request_id = r.id
       JOIN users u ON u.id = r.employee_user_id
       LEFT JOIN employee_request_signatures submitter
         ON submitter.request_id = r.id AND submitter.stage = 'submitter' AND submitter.action = 'submitted'
       LEFT JOIN employee_request_signatures approved
         ON approved.id = (
           SELECT latest.id FROM employee_request_signatures latest
            WHERE latest.request_id = r.id AND latest.action = 'approved'
            ORDER BY latest.signed_at DESC, latest.id DESC LIMIT 1
         )
       LEFT JOIN signature_images submitter_image ON submitter_image.id = submitter.signature_file_id
       LEFT JOIN signature_images approved_image ON approved_image.id = approved.signature_file_id
      WHERE r.company_id = ? AND r.kind = 'outing' AND r.status = 'approved'
         AND r.employee_user_id = ? ${relatedRequestsOnly} AND COALESCE(r.start_date, o.outing_date) <= ?
        AND COALESCE(r.end_date, o.outing_date) >= ?
      ORDER BY COALESCE(r.start_date, o.outing_date), o.out_time, r.id`, [companyId, requestedEmployeeId, ...relatedRequestParams, to, from]);
    const rows = outingRows.sort((a, b) => String(a.from_date).localeCompare(String(b.from_date))
        || String(a.out_time ?? '').localeCompare(String(b.out_time ?? ''))
        || Number(a.id) - Number(b.id));
    const [signatureRows] = await db.query(`SELECT image.signature_image FROM user_saved_signatures saved
       JOIN signature_images image ON image.id = saved.signature_file_id
       JOIN users u ON u.id = saved.user_id AND u.deleted_at IS NULL
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
      WHERE saved.user_id = ? LIMIT 1`, [companyId, requestedEmployeeId]);
    const [pendingRows] = await db.query(`SELECT COUNT(*) AS total FROM employee_requests r
       LEFT JOIN employee_request_outing_details o ON o.request_id = r.id
      WHERE r.company_id = ? AND r.kind = 'outing'
        AND r.status IN ('pending_mgr','pending_exec','pending_hr')
        AND r.employee_user_id = ? ${relatedRequestsOnly}
        AND COALESCE(r.start_date, o.outing_date) <= ? AND COALESCE(r.end_date, o.outing_date) >= ?`, [companyId, requestedEmployeeId, ...relatedRequestParams, to, from]);
    let employees = [];
    if (canSelectEmployee) {
        const [peopleRows] = await db.query(`SELECT u.id, u.name, departments.name AS department
         FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
         LEFT JOIN departments ON departments.id = cu.department_id AND departments.company_id = cu.company_id
        WHERE u.deleted_at IS NULL AND u.is_active = 1
        ORDER BY u.name`, [companyId]);
        employees = peopleRows;
    }
    else {
        const [peopleRows] = await db.query(`SELECT DISTINCT u.id, u.name, departments.name AS department
         FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
         LEFT JOIN departments ON departments.id = cu.department_id AND departments.company_id = cu.company_id
        WHERE u.deleted_at IS NULL AND u.is_active = 1
          AND (u.id = ? OR EXISTS (
            SELECT 1
              FROM employee_requests related
              JOIN employee_request_signatures signature
                ON signature.request_id = related.id AND signature.signer_user_id = ? AND signature.action = 'approved'
             WHERE related.company_id = cu.company_id AND related.employee_user_id = u.id
               AND related.kind = 'outing' AND related.status = 'approved'
          ))
        ORDER BY u.name`, [companyId, me, me]);
        employees = peopleRows;
    }
    res.json({
        data: rows.map((row) => camelize(row)),
        pendingCount: Number(pendingRows[0]?.total ?? 0),
        employees,
        submitterSignature: signatureRows[0]?.signature_image ?? null,
    });
}
//# sourceMappingURL=employee-requests.controller.js.map