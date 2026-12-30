import { Router } from 'express';
import { db } from '../../config/database.js';
import { asyncHandler, httpError } from '../../middleware/errors.js';
import { checkSignature, decideLinkedEmployeeRequest, publishEmployeeRequestRecipientChanges, rememberUserSignature, resolveEmployeeRequestFlow, storeSignatureImage, } from '../employee requests/controllers/employee-requests.controller.js';
export const saleActivityRouter = Router();
const dateValid = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const bangkokToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const recordVersionOf = (req) => {
    const value = Number(req.body?.recordVersion ?? req.body?.record_version);
    if (!Number.isSafeInteger(value) || value < 1)
        throw httpError(400, 'กรุณาโหลดข้อมูลรายการล่าสุดก่อนดำเนินการ');
    return value;
};
async function assertActivityDateWithinPolicy(companyId, activityDate) {
    const today = bangkokToday();
    const [policyRows] = await db.query(`SELECT timefix_max_days_back AS fix_days
       FROM leave_policies
      WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC
      LIMIT 1`, [companyId, today, today]);
    const fixDays = Math.max(0, Number(policyRows[0]?.fix_days ?? 7));
    const daysBack = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${activityDate}T00:00:00Z`)) / 86400000);
    if (daysBack > fixDays)
        throw httpError(400, `วันที่บันทึกการทำงานย้อนหลังได้ไม่เกิน ${fixDays} วัน`);
}
/**
 * สร้างคำขอเอกสารต้นทางสำหรับบันทึกนอกสถานที่จาก SALE
 *
 * รายการนอกสถานที่ที่ผู้ใช้สร้างจากเมนู SALE ต้องเป็นคำขอเดียวกับ
 * employee_requests เพื่อให้ผู้จัดการ/HR เห็นและอนุมัติจาก flow เดียวกัน
 * ฟังก์ชันนี้ต้องถูกเรียกภายใน transaction เดียวกับการสร้าง sale_activity
 */
async function createOutsideEmployeeRequest(conn, user, values, signature, rememberSignature) {
    const notificationRecipients = new Set();
    const [date = '', start = '', end = '', customerCompany = '', address = '', project = '', customerName = '', position = '', phone = '', details = '', notes = ''] = values;
    const [userRows] = await conn.query(`SELECT u.id, u.name, u.department_id, u.role_id, r.name AS role_name,
            dep.name AS department_name, dep.name = 'HR Div.' AS isHrDept
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN departments dep ON dep.id = u.department_id
      WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL
      LIMIT 1`, [user.id, user.company.id]);
    const submitter = userRows[0];
    if (!submitter)
        throw httpError(404, 'ไม่พบข้อมูลผู้ยื่น');
    // ใช้ Flow เดียวกับ employee_requests.store() ไม่กำหนดสถานะแยกเอง
    // เช่น Sales user = pending_mgr → pending_hr
    // และ Sales manager = pending_exec → pending_hr
    const flow = await resolveEmployeeRequestFlow(conn, user.company.id, {
        ...submitter,
        id: Number(submitter.id),
        role_name: String(submitter.role_name ?? ''),
        isHrDept: Boolean(Number(submitter.isHrDept)),
    }, 'outing');
    const requestStatus = flow.firstStage;
    const saleStatus = requestStatus === 'pending_mgr'
        ? 'pending_manager'
        : requestStatus === 'pending_exec' ? 'pending_executive' : 'pending_hr';
    const managerUserId = flow.managerUserId;
    const today = bangkokToday();
    const [policyRows] = await conn.query(`SELECT id, policy_year
       FROM leave_policies
      WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC
      LIMIT 1`, [user.company.id, today, today]);
    const policy = policyRows[0];
    const policyYear = Number(policy?.policy_year ?? (String(date).slice(0, 4) || new Date().getFullYear()));
    await conn.execute(`INSERT INTO employee_request_sequences (company_id, prefix, policy_year, last_no)
     VALUES (?, 'OUT', ?, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)`, [user.company.id, policyYear]);
    const [sequenceRows] = await conn.query('SELECT LAST_INSERT_ID() AS n');
    const requestNo = `OUT-${policyYear}-${String(sequenceRows[0]?.n ?? 1).padStart(4, '0')}`;
    const [requestResult] = await conn.execute(`INSERT INTO employee_requests
      (company_id, request_no, kind, employee_user_id, department_id, manager_user_id,
       executive_user_id, policy_id, status, flow_json, start_date, end_date, days, reason)
     VALUES (?, ?, 'outing', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`, [user.company.id, requestNo, user.id, submitter.department_id ?? null, managerUserId, flow.executiveUserId,
        policy?.id ?? null, requestStatus, flow.flowJson, date, date, details || project || customerCompany || null]);
    const requestId = Number(requestResult.insertId);
    await conn.execute(`INSERT INTO employee_request_outing_details
      (request_id, outing_date, out_time, back_time, place, company_name, address, project_name,
       customer_name, customer_position, phone, work_details, remark)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [requestId, date, start, end || null, address || customerCompany || '-', customerCompany || null,
        address || null, project || null, customerName || null, position || null, phone || null,
        details || null, notes || null]);
    const signatureFileId = signature
        ? await storeSignatureImage(conn, signature, {
            department: submitter.department_name,
            userName: submitter.name,
            userId: user.id,
        })
        : null;
    await conn.execute(`INSERT INTO employee_request_signatures
      (request_id, stage, action, signer_user_id, signer_name, signature_file_id, note)
     VALUES (?, 'submitter', 'submitted', ?, ?, ?, NULL)`, [requestId, user.id, submitter.name, signatureFileId]);
    if (rememberSignature && signatureFileId !== null) {
        await rememberUserSignature(conn, Number(user.id), signatureFileId);
    }
    if (requestStatus === 'pending_mgr') {
        const [managerRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'manager'
        WHERE u.company_id = ? AND u.department_id = ?
          AND u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?`, [user.company.id, submitter.department_id ?? null, user.id]);
        const managerIds = new Set(managerRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0));
        if (managerUserId !== null && Number.isSafeInteger(managerUserId) && managerUserId > 0)
            managerIds.add(managerUserId);
        managerIds.forEach((id) => notificationRecipients.add(id));
        if (managerIds.size)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [[...managerIds].map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    else if (requestStatus === 'pending_exec') {
        const [execRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'executive'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id]);
        const configuredExecutiveId = Number(flow.executiveUserId);
        const execIds = Number.isSafeInteger(configuredExecutiveId) && configuredExecutiveId > 0
            ? [configuredExecutiveId]
            : execRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
        execIds.forEach((id) => notificationRecipients.add(id));
        if (execIds.length)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [execIds.map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    else {
        const [hrRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN departments d ON d.id = u.department_id AND d.name = 'HR Div.'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id]);
        const hrIds = hrRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
        hrIds.forEach((id) => notificationRecipients.add(id));
        if (hrIds.length)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [hrIds.map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    return {
        requestId,
        saleStatus,
        managerUserId,
        executiveUserId: flow.executiveUserId,
        firstStage: flow.firstStage,
        notificationRecipients: [...notificationRecipients],
    };
}
/**
 * แก้ไขและยื่นใหม่คำขอนอกสถานที่เดิมจาก SALE
 *
 * การยื่นใหม่ต้องคง request_id/request_no และ sale_activity.id เดิมไว้
 * เพียงบันทึกรอบเก่าเป็นประวัติ แล้วล้างผลพิจารณาเพื่อเริ่มรอบใหม่
 */
async function resubmitOutsideEmployeeRequest(conn, user, requestId, expectedRequestVersion, values, signature, rememberSignature) {
    const notificationRecipients = new Set();
    const [date = '', start = '', end = '', customerCompany = '', address = '', project = '', customerName = '', position = '', phone = '', details = '', notes = ''] = values;
    const [requestRows] = await conn.query(`SELECT r.id, r.request_no, r.kind, r.employee_user_id, r.department_id,
            r.manager_user_id, r.executive_user_id, r.policy_id, r.status,
            r.record_version, r.revision_no, r.rejected_stage, r.rejection_note,
            r.submitted_at, r.last_rejected_at, r.start_date, r.end_date, r.days, r.reason,
            u.name AS employee_name, dep.name AS department_name
       FROM employee_requests r
       JOIN users u ON u.id = r.employee_user_id
       LEFT JOIN departments dep ON dep.id = r.department_id
      WHERE r.id = ? AND r.company_id = ?
      FOR UPDATE`, [requestId, user.company.id]);
    const request = requestRows[0];
    if (!request)
        throw httpError(404, 'ไม่พบเอกสารต้นฉบับ');
    if (Number(request.employee_user_id) !== Number(user.id))
        throw httpError(403, 'ยื่นแก้ไขได้เฉพาะรายการของตนเอง');
    if (request.kind !== 'outing' || request.status !== 'rejected')
        throw httpError(409, 'รายการนี้ยังไม่อยู่ในสถานะที่ยื่นใหม่ได้');
    if (Number(request.record_version) !== expectedRequestVersion)
        throw httpError(409, 'ข้อมูลเอกสารล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    const [submitterRows] = await conn.query(`SELECT u.id, u.name, u.department_id, u.role_id, r.name AS role_name,
            dep.name AS department_name, dep.name = 'HR Div.' AS isHrDept
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN departments dep ON dep.id = u.department_id
      WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL
      LIMIT 1`, [user.id, user.company.id]);
    const submitter = submitterRows[0];
    if (!submitter)
        throw httpError(404, 'ไม่พบข้อมูลผู้ยื่น');
    const flow = await resolveEmployeeRequestFlow(conn, user.company.id, {
        ...submitter,
        id: Number(submitter.id),
        role_name: String(submitter.role_name ?? ''),
        isHrDept: Boolean(Number(submitter.isHrDept)),
    }, 'outing');
    const requestStatus = flow.firstStage;
    const saleStatus = requestStatus === 'pending_mgr'
        ? 'pending_manager'
        : requestStatus === 'pending_exec' ? 'pending_executive' : 'pending_hr';
    const currentApproverId = requestStatus === 'pending_mgr'
        ? flow.managerUserId
        : requestStatus === 'pending_exec' ? flow.executiveUserId : null;
    const [detailRows] = await conn.query(`SELECT outing_date, out_time, back_time, place, company_name, address, project_name,
            customer_name, customer_position, phone, work_details, remark
       FROM employee_request_outing_details
      WHERE request_id = ?`, [requestId]);
    const [signatureRows] = await conn.query(`SELECT stage, action, signer_name, note,
            DATE_FORMAT(signed_at,'%Y-%m-%dT%H:%i:%s') AS signed_at
       FROM employee_request_signatures
      WHERE request_id = ? ORDER BY signed_at, id`, [requestId]);
    const requestSnapshot = JSON.stringify({
        startDate: request.start_date,
        endDate: request.end_date,
        days: request.days === null ? null : Number(request.days),
        reason: request.reason,
        detail: detailRows[0] ?? null,
    });
    const decisionsSnapshot = JSON.stringify(signatureRows.map((row) => ({
        stage: row.stage,
        action: row.action,
        signerName: row.signer_name,
        note: row.note,
        signedAt: row.signed_at,
    })));
    const roundNo = Number(request.revision_no ?? 0) + 1;
    await conn.execute(`INSERT INTO employee_request_rounds
      (request_id, round_no, close_action, requested_stage, request_info_note,
       rejected_stage, rejection_note, submitted_at, rejected_at, resubmitted_at,
       request_snapshot, decisions_snapshot)
     VALUES (?, ?, 'rejected', NULL, NULL, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP, ?, ?)`, [requestId, roundNo, request.rejected_stage ?? null, request.rejection_note ?? null,
        request.submitted_at ?? null, request.last_rejected_at ?? null, requestSnapshot, decisionsSnapshot]);
    await conn.execute('DELETE FROM employee_request_signatures WHERE request_id = ?', [requestId]);
    const [updatedRequest] = await conn.execute(`UPDATE employee_requests
        SET status = ?, manager_user_id = ?, executive_user_id = ?, policy_id = ?, flow_json = ?,
            start_date = ?, end_date = ?, reason = ?, rejected_stage = NULL, rejection_note = NULL,
            info_request_stage = NULL, info_request_note = NULL, info_requested_by = NULL,
            info_requested_at = NULL, revision_no = revision_no + 1, resubmitted_at = CURRENT_TIMESTAMP,
            submitted_at = CURRENT_TIMESTAMP, decided_at = NULL, record_version = record_version + 1
      WHERE id = ? AND company_id = ? AND employee_user_id = ? AND status = 'rejected' AND record_version = ?`, [requestStatus, flow.managerUserId, flow.executiveUserId, request.policy_id ?? null, flow.flowJson,
        date, date, details || project || customerCompany || null, requestId, user.company.id, user.id, expectedRequestVersion]);
    if (!updatedRequest.affectedRows)
        throw httpError(409, 'ข้อมูลเอกสารล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    await conn.execute(`UPDATE employee_request_outing_details
        SET outing_date = ?, out_time = ?, back_time = ?, place = ?, company_name = ?, address = ?,
            project_name = ?, customer_name = ?, customer_position = ?, phone = ?, work_details = ?, remark = ?
      WHERE request_id = ?`, [date, start, end || null, address || customerCompany || '-', customerCompany || null,
        address || null, project || null, customerName || null, position || null, phone || null,
        details || null, notes || null, requestId]);
    const signatureFileId = signature
        ? await storeSignatureImage(conn, signature, {
            department: submitter.department_name,
            userName: submitter.name,
            userId: user.id,
        })
        : null;
    await conn.execute(`INSERT INTO employee_request_signatures
      (request_id, stage, action, signer_user_id, signer_name, signature_file_id, note)
     VALUES (?, 'submitter', 'submitted', ?, ?, ?, NULL)`, [requestId, user.id, submitter.name, signatureFileId]);
    if (rememberSignature && signatureFileId !== null) {
        await rememberUserSignature(conn, Number(user.id), signatureFileId);
    }
    if (requestStatus === 'pending_mgr') {
        const [managerRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'manager'
        WHERE u.company_id = ? AND u.department_id = ?
          AND u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?`, [user.company.id, submitter.department_id ?? null, user.id]);
        const managerIds = new Set(managerRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0));
        if (flow.managerUserId !== null && Number.isSafeInteger(flow.managerUserId) && flow.managerUserId > 0)
            managerIds.add(flow.managerUserId);
        managerIds.forEach((id) => notificationRecipients.add(id));
        if (managerIds.size)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [[...managerIds].map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    else if (requestStatus === 'pending_exec') {
        const [execRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'executive'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id]);
        const configuredExecutiveId = Number(flow.executiveUserId);
        const execIds = Number.isSafeInteger(configuredExecutiveId) && configuredExecutiveId > 0
            ? [configuredExecutiveId]
            : execRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
        execIds.forEach((id) => notificationRecipients.add(id));
        if (execIds.length)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [execIds.map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    else {
        const [hrRows] = await conn.query(`SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN departments d ON d.id = u.department_id AND d.name = 'HR Div.'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id]);
        const hrIds = hrRows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
        hrIds.forEach((id) => notificationRecipients.add(id));
        if (hrIds.length)
            await conn.query(`INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`, [hrIds.map((recipientId) => [recipientId, requestId, 'submitted'])]);
    }
    return {
        requestId,
        requestNo: request.request_no,
        saleStatus,
        currentApproverId,
        firstStage: requestStatus,
        recordVersion: expectedRequestVersion + 1,
        notificationRecipients: [...notificationRecipients],
    };
}
saleActivityRouter.use((req, _res, next) => {
    const user = req.user;
    if (user.role.name.toLowerCase() !== 'admin' && !['Sales Div.', 'Deputy Managing Director'].includes(user.department ?? ''))
        return next(httpError(403, 'ไม่มีสิทธิ์เข้าถึงบันทึกการทำงาน'));
    next();
});
saleActivityRouter.get('/', asyncHandler(async (req, res) => {
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();
    const mine = String(req.query.mine ?? '') === '1' || String(req.query.mine ?? '').toLowerCase() === 'true';
    const related = String(req.query.related ?? '') === '1' || String(req.query.related ?? '').toLowerCase() === 'true';
    if ((from && !dateValid(from)) || (to && !dateValid(to)) || (from && to && from > to))
        throw httpError(400, 'ช่วงวันที่ไม่ถูกต้อง');
    if (statusFilter && !['pending', 'draft', 'pending_manager', 'pending_hr', 'pending_executive', 'approved', 'rejected', 'cancelled'].includes(statusFilter))
        throw httpError(400, 'สถานะไม่ถูกต้อง');
    const conditions = ['a.company_id = ?'];
    const queryParams = [req.user.company.id];
    if (mine) {
        conditions.push('a.user_id = ?');
        queryParams.push(req.user.id);
    }
    else if (related) {
        const roleName = req.user.role.name.trim().toLowerCase();
        const department = req.user.department ?? '';
        // ผู้ดูแลระบบเห็นรายการในบริษัททั้งหมด ส่วนผู้จัดการ Sales Div.
        // เห็นรายการของตนเอง รายการในแผนก และรายการที่รอการตรวจจากตนเอง
        if (roleName === 'admin') {
            // ไม่เพิ่มเงื่อนไขเพิ่มเติม: รายการทั้งหมดในบริษัท
        }
        else if (roleName === 'manager' && department === 'Sales Div.') {
            conditions.push('(a.user_id = ? OR a.current_approver_id = ? OR d.name = ?)');
            queryParams.push(req.user.id, req.user.id, 'Sales Div.');
        }
        else {
            conditions.push('(a.user_id = ? OR a.current_approver_id = ?)');
            queryParams.push(req.user.id, req.user.id);
        }
    }
    if (from) {
        conditions.push('a.activity_date >= ?');
        queryParams.push(from);
    }
    if (to) {
        conditions.push('a.activity_date <= ?');
        queryParams.push(to);
    }
    if (statusFilter === 'pending') {
        const roleName = req.user.role.name.trim().toLowerCase();
        const department = req.user.department ?? '';
        if (roleName === 'admin') {
            // คิวอนุมัติของ SALE ใช้เฉพาะรายการของ Sales Div.
            // รายการของแผนกอื่น (เช่น Admin/IT) ให้ไปอยู่ใน flow จัดการเอกสาร
            conditions.push("d.name = 'Sales Div.'");
            conditions.push("a.status IN ('pending_manager', 'pending_executive')");
        }
        else if (roleName === 'manager' && department === 'Sales Div.') {
            conditions.push("d.name = 'Sales Div.'");
            conditions.push("a.status = 'pending_manager'");
        }
        else if (department === 'Deputy Managing Director') {
            // งานนอกสถานที่ที่สร้างจากจัดการเอกสารและงานที่สร้างจาก SALE
            // ใช้ขั้นผู้บริหารเดียวกัน จึงต้องแสดงทั้งสอง source_type
            conditions.push("d.name = 'Sales Div.'");
            conditions.push("a.activity_type = 'outside'");
            conditions.push("a.status = 'pending_executive'");
        }
        else {
            conditions.push('1 = 0');
        }
    }
    else if (statusFilter) {
        conditions.push('a.status = ?');
        queryParams.push(statusFilter);
    }
    const [rows] = await db.query(`SELECT a.*, DATE_FORMAT(a.activity_date, '%Y-%m-%d') AS activity_date,
            u.name AS employee_name, d.name AS employee_department,
            er.revision_no AS source_revision_no,
            er.rejection_note AS source_rejection_note,
            er.rejected_stage AS source_rejected_stage,
            er.request_no AS source_request_no
     FROM sale_activity a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     LEFT JOIN employee_requests er
       ON er.id = a.source_id AND a.source_type = 'document'
     WHERE ${conditions.join(' AND ')} ORDER BY a.activity_date DESC, a.start_time DESC, a.id DESC`, queryParams);
    const activityIds = rows
        .map((row) => Number(row.id))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
    const documentActivityIds = new Set(rows
        .filter((row) => row.source_type === 'document' && Number(row.source_id) > 0)
        .map((row) => Number(row.id)));
    const reviewHistoryByActivity = new Map();
    const addReviewEvent = (activityId, event) => {
        const current = reviewHistoryByActivity.get(activityId) ?? [];
        current.push(event);
        reviewHistoryByActivity.set(activityId, current);
    };
    if (activityIds.length) {
        const placeholders = activityIds.map(() => '?').join(',');
        const [logRows] = await db.query(`SELECT l.id, l.activity_id, l.stage, l.action, l.note,
              DATE_FORMAT(l.created_at, '%Y-%m-%dT%H:%i:%s') AS created_at,
              u.name AS actor_name
         FROM sale_activity_approval_logs l
         LEFT JOIN users u ON u.id = l.approver_id
        WHERE l.activity_id IN (${placeholders})
        ORDER BY l.created_at ASC, l.id ASC`, activityIds);
        for (const event of logRows) {
            // รายการนอกสถานที่ที่สร้างจาก “จัดการเอกสาร” ใช้ employee_request_rounds
            // เป็นประวัติการพิจารณาหลักอยู่แล้ว หากนำ log ของ SALE มารวมอีกชุดจะทำให้
            // การส่งคำขอ/ไม่อนุมัติแสดงซ้ำในหน้ารายละเอียด
            if (documentActivityIds.has(Number(event.activity_id)))
                continue;
            addReviewEvent(Number(event.activity_id), {
                id: Number(event.id),
                stage: event.stage ?? null,
                action: event.action ?? null,
                note: event.note ?? null,
                created_at: event.created_at ?? null,
                actor_name: event.actor_name ?? null,
            });
        }
        // งานนอกสถานที่จากจัดการเอกสารใช้รอบของ employee_requests เป็นประวัติหลัก
        // ตารางนี้อาจยังไม่มีในฐานข้อมูลรุ่นเก่า จึงไม่ให้ประวัติเสริมทำให้รายการ SALE ล่ม
        const documentRequestIds = [...new Set(rows
                .filter((row) => row.source_type === 'document' && Number(row.source_id) > 0)
                .map((row) => Number(row.source_id)))];
        if (documentRequestIds.length) {
            try {
                const requestPlaceholders = documentRequestIds.map(() => '?').join(',');
                const [roundRows] = await db.query(`SELECT request_id, round_no, close_action, requested_stage, request_info_note,
                  rejected_stage, rejection_note,
                  DATE_FORMAT(submitted_at, '%Y-%m-%dT%H:%i:%s') AS submitted_at,
                  DATE_FORMAT(rejected_at, '%Y-%m-%dT%H:%i:%s') AS rejected_at,
                  DATE_FORMAT(resubmitted_at, '%Y-%m-%dT%H:%i:%s') AS resubmitted_at,
                  decisions_snapshot
             FROM employee_request_rounds
            WHERE request_id IN (${requestPlaceholders})
            ORDER BY round_no ASC, id ASC`, documentRequestIds);
                const activitiesByRequest = new Map();
                for (const row of rows) {
                    if (row.source_type !== 'document' || Number(row.source_id) <= 0)
                        continue;
                    const requestId = Number(row.source_id);
                    const activityId = Number(row.id);
                    const activityList = activitiesByRequest.get(requestId) ?? [];
                    activityList.push(activityId);
                    activitiesByRequest.set(requestId, activityList);
                }
                for (const round of roundRows) {
                    const activityList = activitiesByRequest.get(Number(round.request_id)) ?? [];
                    for (const activityId of activityList) {
                        let decisions = [];
                        if (round.decisions_snapshot) {
                            try {
                                const parsed = typeof round.decisions_snapshot === 'string'
                                    ? JSON.parse(round.decisions_snapshot)
                                    : round.decisions_snapshot;
                                if (Array.isArray(parsed))
                                    decisions = parsed;
                            }
                            catch {
                                decisions = [];
                            }
                        }
                        // ใช้ snapshot ที่บันทึกจาก employee_request_signatures โดยตรง
                        // เพื่อให้ชื่อผู้พิจารณา การกระทำ และเหตุผลอยู่ในเหตุการณ์เดียวกัน
                        for (const decision of decisions) {
                            addReviewEvent(activityId, {
                                round_no: Number(round.round_no),
                                stage: decision.stage ?? null,
                                action: decision.action ?? null,
                                created_at: decision.signedAt ?? decision.signed_at ?? null,
                                actor_name: decision.signerName ?? decision.signer_name ?? null,
                                note: decision.note ?? null,
                            });
                        }
                        // รองรับรอบเก่าที่ไม่มี decisions_snapshot (เช่นข้อมูลก่อนเพิ่มฟิลด์นี้)
                        if (!decisions.length && round.rejected_at)
                            addReviewEvent(activityId, {
                                round_no: Number(round.round_no),
                                action: round.close_action === 'requested_info' ? 'requested_info' : 'rejected',
                                stage: round.requested_stage ?? round.rejected_stage ?? null,
                                created_at: round.rejected_at,
                                actor_name: null,
                                note: round.close_action === 'requested_info' ? (round.request_info_note ?? null) : (round.rejection_note ?? null),
                            });
                    }
                }
            }
            catch {
                // ประวัติรอบเป็นข้อมูลเสริม ไม่ควรทำให้ endpoint รายการใช้งานไม่ได้
            }
        }
    }
    const enrichedRows = rows.map((row) => {
        const recordVersion = Number(row.record_version ?? 1);
        const sourceRevision = row.source_type === 'document' ? Number(row.source_revision_no ?? 0) : 0;
        const revisionNo = row.source_type === 'document'
            ? (Number.isFinite(sourceRevision) ? sourceRevision : 0)
            : Math.max(0, recordVersion - 1);
        const history = reviewHistoryByActivity.get(Number(row.id)) ?? [];
        history.sort((left, right) => String(left.created_at ?? '').localeCompare(String(right.created_at ?? '')));
        return {
            ...row,
            revision_no: revisionNo,
            source_rejection_note: row.source_rejection_note ?? null,
            review_history: history,
        };
    });
    const [employees] = await db.query(`SELECT u.id, u.name FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     JOIN roles r ON r.id = u.role_id
     WHERE u.company_id = ? AND LOWER(TRIM(r.name)) <> 'admin' AND (
       (u.deleted_at IS NULL AND u.is_active = 1 AND d.name = 'Sales Div.')
       OR EXISTS (SELECT 1 FROM sale_activity a WHERE a.user_id = u.id AND a.company_id = ?)
     ) ORDER BY u.name, u.id`, [req.user.company.id, req.user.company.id]);
    res.json({ data: enrichedRows, employees });
}));
saleActivityRouter.post('/', asyncHandler(async (req, res) => {
    const user = req.user;
    if (user.role.name.toLowerCase() !== 'admin' && user.department !== 'Sales Div.')
        throw httpError(403, 'เฉพาะ Admin และ Sales Div. สามารถเพิ่มบันทึกได้');
    const body = req.body ?? {};
    const activityType = body.activity_type === 'internal' ? 'internal' : body.activity_type === 'outside' ? 'outside' : null;
    if (!activityType)
        throw httpError(400, 'ประเภทการทำงานไม่ถูกต้อง');
    const submitterSignature = activityType === 'outside'
        ? checkSignature(body.signature, false)
        : null;
    const rememberSignature = body.rememberSignature === true || body.rememberSignature === 'true';
    const fields = ['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'position', 'phone', 'details', 'notes'];
    const limits = [10, 5, 5, 255, 4000, 255, 255, 255, 10, 10000, 4000];
    // รายการภายในใช้ขั้นผู้จัดการเป็นค่าเริ่มต้น ส่วนรายการนอกสถานที่จะใช้
    // ขั้นแรกจาก employee_requests (อาจเป็น manager หรือ executive)
    const initialStatus = 'pending_manager';
    const normalize = (source) => fields.map((field, index) => {
        const raw = source[field] ?? '';
        if (typeof raw !== 'string' || raw.length > limits[index])
            throw httpError(400, `ข้อมูล ${field} ไม่ถูกต้อง`);
        return raw.trim();
    });
    const items = activityType === 'internal' && Array.isArray(body.items) ? body.items : [body];
    if (!items.length)
        throw httpError(400, 'ต้องมีรายการงานอย่างน้อย 1 รายการ');
    const normalizedItems = [];
    for (const item of items) {
        const itemSource = activityType === 'internal'
            ? { ...item, activity_date: body.activity_date }
            : item;
        const values = normalize(itemSource);
        const [date = '', start = '', end = ''] = values;
        const requiredValues = activityType === 'internal'
            ? [values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[8], values[9]]
            : [values[3], values[4], values[5], values[6], values[8], values[9]];
        if (!dateValid(date) || !/^([01]\d|2[0-3]):(00|30)$/.test(start) || !/^([01]\d|2[0-3]):(00|30)$/.test(end) || start >= end || requiredValues.some((value) => !value) || !/^(?:\d{1,10}|-)$/.test(values[8] ?? ''))
            throw httpError(400, 'รูปแบบเบอร์โทรไม่ถูกต้อง');
        await assertActivityDateWithinPolicy(user.company.id, date);
        normalizedItems.push(values);
    }
    const conn = await db.getConnection();
    let batchId = null;
    const notificationChanges = [];
    try {
        await conn.beginTransaction();
        for (let index = 0; index < normalizedItems.length; index += 1) {
            const values = normalizedItems[index];
            let sourceType = 'sale';
            let sourceId = null;
            let status = initialStatus;
            let currentApproverId = null;
            // ผู้จัดการ Sales Div. ที่บันทึกงานภายในบริษัทเอง
            // ต้องเห็นรายการในเมนูรออนุมัติและยืนยันได้ด้วยตนเอง
            if (activityType === 'internal'
                && user.role.name.trim().toLowerCase() === 'manager'
                && user.department === 'Sales Div.') {
                currentApproverId = user.id;
            }
            // นอกสถานที่จาก SALE จะสร้าง employee_requests เป็นเอกสารต้นทาง
            // แล้วผูก sale_activity กลับด้วย source_type/source_id ใน transaction เดียวกัน
            if (activityType === 'outside') {
                const linked = await createOutsideEmployeeRequest(conn, user, values, submitterSignature, rememberSignature);
                sourceType = 'document';
                sourceId = linked.requestId;
                notificationChanges.push({ requestId: linked.requestId, recipientIds: linked.notificationRecipients });
                status = linked.saleStatus;
                currentApproverId = linked.firstStage === 'pending_mgr'
                    ? linked.managerUserId
                    : linked.firstStage === 'pending_exec' ? linked.executiveUserId : null;
            }
            const itemNo = activityType === 'internal' ? index + 1 : null;
            const [insertedResult] = await conn.execute(`INSERT INTO sale_activity
          (company_id, user_id, batch_id, item_no, activity_type, status, source_type, source_id,
           created_by, submitted_by, current_approver_id, submitted_at, ${fields.join(', ')})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ${fields.map(() => '?').join(', ')})`, [user.company.id, user.id, batchId, itemNo, activityType, status, sourceType, sourceId,
                user.id, user.id, currentApproverId, ...values]);
            const inserted = insertedResult;
            // ใช้ id ของรายการแรกเป็น batch id จริง ไม่ใช้ timestamp ซึ่งชนกันได้
            // และทำให้ทุกแถวในชุดเดียวกันอ้างอิงกลุ่มเดียวกัน
            if (activityType === 'internal' && batchId === null) {
                batchId = Number(inserted.insertId);
                await conn.execute(`UPDATE sale_activity SET batch_id = ? WHERE id = ? AND company_id = ?`, [batchId, inserted.insertId, user.company.id]);
            }
            await conn.execute(`INSERT INTO sale_activity_approval_logs (activity_id, approver_id, stage, action)
         VALUES (?, ?, ?, 'submitted')`, [inserted.insertId, user.id, status === 'pending_executive' ? 'executive' : 'manager']);
        }
        await conn.commit();
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
    for (const change of notificationChanges) {
        void publishEmployeeRequestRecipientChanges(change.requestId, user.company.id, change.recipientIds)
            .catch((error) => console.error('Unable to publish SALE employee request notification event', error));
    }
    res.status(201).json({ message: 'บันทึกเรียบร้อยแล้ว' });
}));
saleActivityRouter.post('/:id/cancel', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id))
        throw httpError(400, 'รายการไม่ถูกต้อง');
    const user = req.user;
    const roleName = user.role.name.trim().toLowerCase();
    const pendingStatuses = ['draft', 'pending_manager', 'pending_hr', 'pending_executive'];
    const expectedVersion = recordVersionOf(req);
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [selectedRows] = await conn.query(`SELECT a.id, a.user_id, a.activity_type, a.batch_id, a.source_type, a.source_id, a.status, a.record_version,
              employee.department_id AS employee_department_id,
              employee_department.name AS employee_department
         FROM sale_activity a
         JOIN users employee ON employee.id = a.user_id
         LEFT JOIN departments employee_department ON employee_department.id = employee.department_id
        WHERE a.id = ? AND a.company_id = ? FOR UPDATE`, [id, user.company.id]);
        const selected = selectedRows[0];
        if (!selected)
            throw httpError(404, 'ไม่พบรายการ');
        if (Number(selected.record_version) !== expectedVersion)
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        if (!pendingStatuses.includes(String(selected.status)))
            throw httpError(400, 'รายการนี้ไม่อยู่ในสถานะที่ยกเลิกได้');
        const isOwner = Number(selected.user_id) === Number(user.id);
        const isSalesManager = roleName === 'manager' && user.department === 'Sales Div.'
            && selected.employee_department === user.department;
        // เมื่อส่งต่อถึง HR แล้ว ผู้ยื่นยกเลิกเองไม่ได้ ต้องให้ผู้จัดการแผนกจัดการตาม Flow เอกสาร
        const ownerCanCancel = isOwner && String(selected.status) !== 'pending_hr';
        const canCancel = roleName === 'admin' || ownerCanCancel || isSalesManager;
        if (!canCancel)
            throw httpError(403, 'เฉพาะผู้บันทึกหรือผู้จัดการแผนกเท่านั้นที่ยกเลิกรายการนี้ได้');
        if (String(selected.source_type) === 'document' && Number(selected.source_id) > 0) {
            // รายการนอกสถานที่จาก SALE ใช้ employee_requests เป็นเอกสารต้นทาง
            // จึงต้องยกเลิกทั้งสองตารางพร้อมกัน ไม่ให้สถานะแยกกัน
            const [requestRows] = await conn.query(`SELECT id, employee_user_id, manager_user_id, department_id, status, record_version
           FROM employee_requests
          WHERE id = ? AND company_id = ? FOR UPDATE`, [selected.source_id, user.company.id]);
            const requestRow = requestRows[0];
            if (!requestRow || !pendingStatuses.includes(String(requestRow.status)))
                throw httpError(409, 'คำขอเอกสารถูกดำเนินการไปแล้ว');
            const requestIsOwner = Number(requestRow.employee_user_id) === Number(user.id)
                && String(requestRow.status) !== 'pending_hr';
            const requestCanManagerCancel = isSalesManager && Number(requestRow.department_id) === Number(selected.employee_department_id);
            if (roleName !== 'admin' && !requestIsOwner && !requestCanManagerCancel)
                throw httpError(403, 'ไม่มีสิทธิ์ยกเลิกคำขอนี้');
            const requestExpectedVersion = Number(requestRow.record_version ?? 1);
            const [requestResult] = await conn.execute(`UPDATE employee_requests
            SET status = 'cancelled', decided_at = CURRENT_TIMESTAMP, record_version = record_version + 1
          WHERE id = ? AND company_id = ? AND status = ? AND record_version = ?`, [requestRow.id, user.company.id, requestRow.status, requestExpectedVersion]);
            if (!requestResult.affectedRows)
                throw httpError(409, 'ข้อมูลคำขอล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
            const [linkedRows] = await conn.query(`SELECT id, record_version, status
           FROM sale_activity
          WHERE company_id = ? AND source_type = 'document' AND source_id = ?
            AND status IN (${pendingStatuses.map(() => '?').join(',')})
          FOR UPDATE`, [user.company.id, requestRow.id, ...pendingStatuses]);
            const linked = linkedRows.find((entry) => Number(entry.id) === id);
            if (!linked || Number(linked.record_version) !== expectedVersion)
                throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
            await conn.execute(`UPDATE sale_activity SET status = 'cancelled', current_approver_id = NULL, record_version = record_version + 1
          WHERE company_id = ? AND source_type = 'document' AND source_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})`, [user.company.id, requestRow.id, ...pendingStatuses]);
        }
        else {
            const target = selected.activity_type === 'internal' && selected.batch_id != null ? selected.batch_id : id;
            const targetCondition = selected.activity_type === 'internal' && selected.batch_id != null ? 'batch_id = ?' : 'id = ?';
            const [targetRows] = await conn.query(`SELECT id, record_version, status FROM sale_activity
          WHERE ${targetCondition} AND company_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})
          FOR UPDATE`, [target, user.company.id, ...pendingStatuses]);
            if (!targetRows.length || targetRows.some((entry) => Number(entry.record_version) !== expectedVersion))
                throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
            const [result] = await conn.execute(`UPDATE sale_activity SET status = 'cancelled', record_version = record_version + 1
          WHERE ${targetCondition} AND company_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})`, [target, user.company.id, ...pendingStatuses]);
            if (!result.affectedRows)
                throw httpError(400, 'ไม่สามารถยกเลิกรายการนี้ได้');
        }
        await conn.commit();
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
    res.json({ message: 'ยกเลิกรายการแล้ว', recordVersion: expectedVersion + 1 });
}));
async function decideSaleActivity(req, res, action) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id))
        throw httpError(400, 'รายการไม่ถูกต้อง');
    const expectedVersion = recordVersionOf(req);
    const user = req.user;
    const roleName = user.role.name.trim().toLowerCase();
    // ผู้ดูแลระบบมีสิทธิ์ดูรายการ SALE ได้ แต่ไม่ใช่ผู้อนุมัติของ workflow
    // การตรวจสิทธิ์นี้อยู่ที่ API ด้วย เพื่อไม่ให้เรียก endpoint โดยตรงข้าม UI ได้
    if (roleName === 'admin')
        throw httpError(403, 'ผู้ดูแลระบบมีสิทธิ์ดูรายการ แต่ไม่มีสิทธิ์อนุมัติรายการบันทึกการทำงาน SALE');
    const [rows] = await db.query(`SELECT a.id, a.user_id, a.batch_id, a.activity_type, a.status, a.record_version, a.source_type, a.source_id,
            a.current_approver_id,
            u.department_id, d.name AS employee_department
     FROM sale_activity a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE a.id = ? AND a.company_id = ?`, [id, user.company.id]);
    const row = rows[0];
    if (!row)
        throw httpError(404, 'ไม่พบรายการ');
    if (Number(row.record_version) !== expectedVersion)
        throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    // รายการนอกสถานที่ที่มาจากจัดการเอกสารใช้ employee_requests เป็น workflow
    // หลักเสมอ ไม่ให้ SALE คำนวณสถานะ/ผู้อนุมัติซ้ำอีกชุดหนึ่ง
    if (String(row.source_type) === 'document' && Number(row.source_id) > 0) {
        const result = await decideLinkedEmployeeRequest(req, Number(row.source_id), action);
        const [linkedRows] = await db.query(`SELECT status, record_version
         FROM sale_activity
        WHERE id = ? AND company_id = ?
        LIMIT 1`, [id, user.company.id]);
        const linked = linkedRows[0];
        if (!linked)
            throw httpError(404, 'ไม่พบรายการ');
        res.json({
            status: String(linked.status),
            recordVersion: Number(linked.record_version),
            requestStatus: result.status,
            requestId: Number(row.source_id),
            message: action === 'approve' ? 'อนุมัติรายการแล้ว' : 'ไม่อนุมัติรายการแล้ว',
        });
        return;
    }
    if (!['pending_manager', 'pending_executive'].includes(String(row.status)))
        throw httpError(409, 'รายการนี้ไม่อยู่ในสถานะรออนุมัติ');
    if (row.activity_type === 'internal' && String(row.status) !== 'pending_manager')
        throw httpError(409, 'รายการภายในบริษัทไม่อยู่ในสถานะรออนุมัติ');
    const canApproveOwnInternal = row.activity_type === 'internal'
        && roleName === 'manager'
        && user.department === 'Sales Div.';
    if (action === 'approve' && Number(row.user_id) === Number(user.id) && !canApproveOwnInternal) {
        throw httpError(403, 'ผู้ยื่นไม่สามารถอนุมัติรายการของตนเอง');
    }
    const canReviewManager = String(row.status) === 'pending_manager' && roleName === 'manager' && user.department === 'Sales Div.'
        && (user.department === row.employee_department || Number(row.current_approver_id) === Number(user.id));
    const canReviewExecutive = row.activity_type === 'outside'
        && String(row.status) === 'pending_executive' && user.department === 'Deputy Managing Director';
    if (!(canReviewManager || canReviewExecutive))
        throw httpError(403, 'ไม่มีสิทธิ์พิจารณารายการนี้');
    const note = String(req.body?.note ?? '').trim();
    if (action === 'reject' && !note) {
        throw httpError(400, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
    }
    const signature = action === 'approve' ? checkSignature(req.body?.signature, false) : null;
    const rememberSignature = action === 'approve'
        && (req.body?.rememberSignature === true || req.body?.rememberSignature === 'true');
    const nextStatus = action === 'reject'
        ? 'rejected'
        : row.activity_type === 'internal' || String(row.status) === 'pending_executive' ? 'approved' : 'pending_hr';
    const stage = String(row.status) === 'pending_manager' ? 'manager' : 'executive';
    const targetCondition = row.activity_type === 'internal' && row.batch_id != null ? 'batch_id = ?' : 'id = ?';
    const targetValue = row.activity_type === 'internal' && row.batch_id != null ? row.batch_id : id;
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const signatureFileId = signature
            ? await storeSignatureImage(conn, signature, {
                department: user.department,
                userName: user.name,
                userId: user.id,
            })
            : null;
        if (rememberSignature && signatureFileId !== null) {
            await rememberUserSignature(conn, Number(user.id), signatureFileId);
        }
        const [targetRows] = await conn.query(`SELECT id, record_version FROM sale_activity WHERE company_id = ? AND ${targetCondition} AND status = ? AND source_type = 'sale' FOR UPDATE`, [user.company.id, targetValue, row.status]);
        if (!targetRows.length || targetRows.some((target) => Number(target.record_version) !== expectedVersion))
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        const updateParts = ['status = ?', 'current_approver_id = NULL'];
        const updateParams = [nextStatus];
        if (action === 'approve') {
            updateParts.push('approved_by = ?', 'approved_at = CURRENT_TIMESTAMP');
            updateParams.push(user.id);
        }
        else if (action === 'reject') {
            updateParts.push('rejected_by = ?', 'rejection_reason = ?', 'rejected_at = CURRENT_TIMESTAMP');
            updateParams.push(user.id, note);
        }
        updateParams.push(user.company.id, targetValue, row.status);
        updateParts.push('record_version = record_version + 1');
        const [updated] = await conn.execute(`UPDATE sale_activity SET ${updateParts.join(', ')}
       WHERE company_id = ? AND ${targetCondition} AND status = ? AND source_type = 'sale'`, updateParams);
        if (!updated.affectedRows)
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        const logAction = action === 'approve' ? 'approved' : 'rejected';
        for (const target of targetRows) {
            await conn.execute(`INSERT INTO sale_activity_approval_logs
          (activity_id, approver_id, stage, action, signature_file_id, note)
         VALUES (?, ?, ?, ?, ?, ?)`, [target.id, user.id, stage, logAction, signatureFileId, note || null]);
        }
        await conn.commit();
        res.json({
            status: nextStatus,
            recordVersion: expectedVersion + 1,
            message: action === 'approve' ? 'อนุมัติรายการแล้ว' : action === 'reject' ? 'ไม่อนุมัติรายการแล้ว' : 'ส่งกลับให้ผู้กรอกแก้ไขแล้ว',
        });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}
saleActivityRouter.post('/:id/approve', asyncHandler(async (req, res) => decideSaleActivity(req, res, 'approve')));
saleActivityRouter.post('/:id/reject', asyncHandler(async (req, res) => decideSaleActivity(req, res, 'reject')));
// ยื่นใหม่สำหรับรายการนอกสถานที่ที่ผูกกับ employee_requests เดิม
// แก้ข้อมูลในคำขอ/รายการเดิม แล้วเริ่มรอบอนุมัติใหม่ โดยไม่สร้างเลขหรือแถวใหม่
saleActivityRouter.post('/:id/resubmit', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id))
        throw httpError(400, 'รายการไม่ถูกต้อง');
    const user = req.user;
    if (user.role.name.toLowerCase() !== 'admin' && user.department !== 'Sales Div.')
        throw httpError(403, 'ไม่มีสิทธิ์แก้ไขรายการ');
    const expectedVersion = recordVersionOf(req);
    const body = req.body ?? {};
    const fields = ['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'position', 'phone', 'details', 'notes'];
    const limits = [10, 5, 5, 255, 4000, 255, 255, 255, 10, 10000, 4000];
    const values = fields.map((field) => String(body[field] ?? '').trim());
    const [date = '', start = '', end = ''] = values;
    if (body.activity_type !== 'outside')
        throw httpError(400, 'รายการนี้ไม่ใช่งานนอกสถานที่');
    const required = [values[3], values[4], values[5], values[6], values[8], values[9]];
    if (values.some((value, index) => value.length > limits[index])
        || !dateValid(date)
        || !/^([01]\d|2[0-3]):(00|30)$/.test(start)
        || !/^([01]\d|2[0-3]):(00|30)$/.test(end)
        || start >= end
        || required.some((value) => !value)
        || !/^(?:\d{1,10}|-)$/.test(values[8] ?? '')) {
        throw httpError(400, 'รูปแบบข้อมูลหรือเบอร์โทรไม่ถูกต้อง');
    }
    await assertActivityDateWithinPolicy(user.company.id, date);
    const signature = checkSignature(body.signature, false);
    const rememberSignature = body.rememberSignature === true || body.rememberSignature === 'true';
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [candidateRows] = await conn.query(`SELECT id, user_id, status, source_type, source_id, record_version
         FROM sale_activity
        WHERE id = ? AND company_id = ? AND user_id = ?
        LIMIT 1`, [id, user.company.id, user.id]);
        const candidate = candidateRows[0];
        if (!candidate)
            throw httpError(404, 'ไม่พบรายการ หรือรายการนี้ไม่ใช่ของคุณ');
        if (String(candidate.source_type) !== 'document' || !Number(candidate.source_id))
            throw httpError(409, 'รายการนี้ไม่มีเอกสารต้นทางสำหรับยื่นใหม่');
        const [requestRows] = await conn.query(`SELECT id, request_no, record_version
         FROM employee_requests
        WHERE id = ? AND company_id = ? AND employee_user_id = ? AND status = 'rejected'
        FOR UPDATE`, [Number(candidate.source_id), user.company.id, user.id]);
        const request = requestRows[0];
        if (!request)
            throw httpError(404, 'ไม่พบเอกสารต้นฉบับ หรือเอกสารนี้ไม่ใช่ของคุณ');
        // ใช้ลำดับล็อกเดียวกับเส้นทางอนุมัติของเอกสาร: employee_requests แล้วจึง sale_activity
        const [oldRows] = await conn.query(`SELECT id, user_id, status, source_type, source_id, record_version
         FROM sale_activity
        WHERE id = ? AND company_id = ? AND user_id = ? AND source_type = 'document'
        FOR UPDATE`, [id, user.company.id, user.id]);
        const old = oldRows[0];
        if (!old || Number(old.source_id) !== Number(candidate.source_id))
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        if (Number(old.record_version) !== expectedVersion)
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        if (String(old.status) !== 'rejected')
            throw httpError(409, 'รายการนี้ยังไม่อยู่ในสถานะที่ยื่นใหม่ได้');
        const linked = await resubmitOutsideEmployeeRequest(conn, user, Number(old.source_id), Number(request.record_version), values, signature, rememberSignature);
        const [updated] = await conn.execute(`UPDATE sale_activity
          SET status = ?, current_approver_id = ?, submitted_by = ?, submitted_at = CURRENT_TIMESTAMP,
              approved_by = NULL, approved_at = NULL, rejected_by = NULL,
              rejection_reason = NULL, rejected_at = NULL,
              record_version = record_version + 1,
              ${fields.map((field) => `${field} = ?`).join(', ')}
        WHERE id = ? AND company_id = ? AND user_id = ? AND source_type = 'document'
          AND source_id = ? AND status = 'rejected' AND record_version = ?`, [linked.saleStatus, linked.currentApproverId, user.id, ...values,
            id, user.company.id, user.id, Number(old.source_id), expectedVersion]);
        if (!updated.affectedRows)
            throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
        await conn.execute(`INSERT INTO sale_activity_approval_logs (activity_id, approver_id, stage, action)
       VALUES (?, ?, ?, 'resubmitted')`, [id, user.id, linked.firstStage === 'pending_exec' ? 'executive' : 'manager']);
        await conn.commit();
        void publishEmployeeRequestRecipientChanges(linked.requestId, user.company.id, linked.notificationRecipients)
            .catch((error) => console.error('Unable to publish SALE employee request notification event', error));
        res.json({
            id,
            requestId: linked.requestId,
            requestNo: linked.requestNo,
            status: linked.saleStatus,
            recordVersion: expectedVersion + 1,
            message: 'แก้ไขและยื่นใหม่แล้ว',
        });
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}));
saleActivityRouter.put('/:id', asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id))
        throw httpError(400, 'รายการไม่ถูกต้อง');
    const user = req.user;
    if (user.role.name.toLowerCase() !== 'admin' && user.department !== 'Sales Div.')
        throw httpError(403, 'ไม่มีสิทธิ์แก้ไขรายการ');
    const body = req.body ?? {};
    const expectedVersion = recordVersionOf(req);
    const [existingRows] = await db.query(`SELECT id, user_id, activity_type, status, record_version, batch_id, item_no, source_type, info_requested_stage FROM sale_activity WHERE id = ? AND company_id = ? AND user_id = ?`, [id, user.company.id, user.id]);
    const existing = existingRows[0];
    if (!existing)
        throw httpError(404, 'ไม่พบรายการ');
    if (Number(existing.record_version) !== expectedVersion)
        throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    if (existing.source_type === 'document')
        throw httpError(409, 'รายการนี้เชื่อมกับเอกสารต้นทาง ให้แก้ไขจากเอกสารต้นทาง');
    if (existing?.status === 'approved' || existing?.status === 'cancelled')
        throw httpError(400, 'รายการนี้ไม่สามารถแก้ไขได้');
    const activityType = body.activity_type === 'internal' || body.activity_type === 'outside' ? body.activity_type : existing?.activity_type;
    const resubmitStatus = existing.status === 'rejected' ? 'pending_manager' : existing.status;
    const approvalReset = existing.status === 'rejected'
        ? ', current_approver_id = NULL, approved_by = NULL, approved_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejected_at = NULL, submitted_at = CURRENT_TIMESTAMP'
        : '';
    const fields = ['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'position', 'phone', 'details', 'notes'];
    const limits = [10, 5, 5, 255, 4000, 255, 255, 255, 10, 10000, 4000];
    const validateValues = (source) => {
        const values = fields.map((field) => String(source[field] ?? '').trim());
        const [date = '', start = '', end = ''] = values;
        const required = activityType === 'internal'
            ? [values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[8], values[9]]
            : [values[3], values[4], values[5], values[6], values[8], values[9]];
        if (values.some((value, index) => value.length > limits[index]) || !dateValid(date) || !/^([01]\d|2[0-3]):(00|30)$/.test(start) || !/^([01]\d|2[0-3]):(00|30)$/.test(end) || start >= end || required.some((item) => !item) || !/^(?:\d{1,10}|-)$/.test(values[8] ?? ''))
            throw httpError(400, 'รูปแบบเบอร์โทรไม่ถูกต้อง');
        return values;
    };
    if (activityType === 'internal' && existing.batch_id != null && Array.isArray(body.items)) {
        await assertActivityDateWithinPolicy(user.company.id, String(body.activity_date ?? ''));
        const items = body.items;
        if (!items.length)
            throw httpError(400, 'ต้องมีรายการงานอย่างน้อย 1 รายการ');
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();
            const [batchRows] = await conn.query(`SELECT id, status, record_version
           FROM sale_activity
          WHERE batch_id = ? AND company_id = ?
          ORDER BY item_no, id
          FOR UPDATE`, [existing.batch_id, user.company.id]);
            if (batchRows.some((row) => row.status === 'approved' || row.status === 'cancelled'))
                throw httpError(400, 'รายการนี้ไม่สามารถแก้ไขได้');
            if (batchRows.some((row) => Number(row.record_version) !== expectedVersion))
                throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
            for (let index = 0; index < items.length; index += 1) {
                const values = validateValues({ ...items[index], activity_date: body.activity_date });
                const target = batchRows[index];
                if (target) {
                    const [updated] = await conn.execute(`UPDATE sale_activity
                SET activity_type = ?, item_no = ?, status = ?, submitted_by = ?${approvalReset}, record_version = record_version + 1,
                    ${fields.map((field) => `${field} = ?`).join(', ')}
              WHERE id = ? AND company_id = ? AND record_version = ?`, [activityType, index + 1, resubmitStatus, user.id, ...values, target.id, user.company.id, expectedVersion]);
                    if (!updated.affectedRows)
                        throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
                }
                else {
                    await conn.execute(`INSERT INTO sale_activity
              (company_id, user_id, batch_id, item_no, activity_type, status, record_version, source_type,
               created_by, submitted_by, submitted_at, ${fields.join(', ')})
             VALUES (?, ?, ?, ?, ?, ?, ?, 'sale', ?, ?, CURRENT_TIMESTAMP, ${fields.map(() => '?').join(', ')})`, [user.company.id, existing.user_id, existing.batch_id, index + 1, activityType, resubmitStatus,
                        expectedVersion + 1, existing.user_id, user.id, ...values]);
                }
            }
            if (items.length < batchRows.length) {
                const ids = batchRows.slice(items.length).map((row) => Number(row.id)).filter(Number.isInteger);
                if (ids.length)
                    await conn.execute(`DELETE FROM sale_activity WHERE company_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [user.company.id, ...ids]);
            }
            await conn.commit();
        }
        catch (error) {
            await conn.rollback();
            throw error;
        }
        finally {
            conn.release();
        }
        res.json({ message: 'แก้ไขรายการแล้ว', status: resubmitStatus, recordVersion: expectedVersion + 1 });
        return;
    }
    const source = activityType === 'internal' && Array.isArray(body.items) ? { ...(body.items[0] ?? {}), activity_date: body.activity_date } : body;
    const values = validateValues(source);
    await assertActivityDateWithinPolicy(user.company.id, values[0] ?? '');
    const [updated] = await db.execute(`UPDATE sale_activity SET activity_type = ?, status = ?, submitted_by = ?${approvalReset}, record_version = record_version + 1, ${fields.map((field) => `${field} = ?`).join(', ')} WHERE id = ? AND company_id = ? AND user_id = ? AND record_version = ?`, [activityType, resubmitStatus, user.id, ...values, id, user.company.id, user.id, expectedVersion]);
    if (!updated.affectedRows)
        throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ');
    res.json({ message: 'แก้ไขรายการแล้ว', status: resubmitStatus, recordVersion: expectedVersion + 1 });
}));
//# sourceMappingURL=routes.js.map