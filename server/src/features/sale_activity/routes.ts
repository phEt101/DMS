import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { db } from '../../config/database.js'
import { asyncHandler, httpError } from '../../middleware/errors.js'
import {
  checkSignature,
  rememberUserSignature,
  resolveEmployeeRequestFlow,
  storeSignatureImage,
} from '../employee requests/controllers/employee-requests.controller.js'

export const saleActivityRouter = Router()
const dateValid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const bangkokToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const recordVersionOf = (req: any) => {
  const value = Number(req.body?.recordVersion ?? req.body?.record_version)
  if (!Number.isSafeInteger(value) || value < 1) throw httpError(400, 'กรุณาโหลดข้อมูลรายการล่าสุดก่อนดำเนินการ')
  return value
}

async function assertActivityDateWithinPolicy(companyId: number, activityDate: string) {
  const today = bangkokToday()
  const [policyRows] = await db.query<RowDataPacket[]>(
    `SELECT timefix_max_days_back AS fix_days
       FROM leave_policies
      WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC
      LIMIT 1`,
    [companyId, today, today],
  )
  const fixDays = Math.max(0, Number(policyRows[0]?.fix_days ?? 7))
  const daysBack = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${activityDate}T00:00:00Z`)) / 86400000)
  if (daysBack > fixDays) throw httpError(400, `วันที่บันทึกการทำงานย้อนหลังได้ไม่เกิน ${fixDays} วัน`)
}

/**
 * สร้างคำขอเอกสารต้นทางสำหรับบันทึกนอกสถานที่จาก SALE
 *
 * รายการนอกสถานที่ที่ผู้ใช้สร้างจากเมนู SALE ต้องเป็นคำขอเดียวกับ
 * employee_requests เพื่อให้ผู้จัดการ/HR เห็นและอนุมัติจาก flow เดียวกัน
 * ฟังก์ชันนี้ต้องถูกเรียกภายใน transaction เดียวกับการสร้าง sale_activity
 */
async function createOutsideEmployeeRequest(
  conn: any,
  user: any,
  values: string[],
  signature: string | null,
  rememberSignature: boolean,
) {
  const [date = '', start = '', end = '', customerCompany = '', address = '', project = '', customerName = '', position = '', phone = '', details = '', notes = ''] = values
  const [userRows] = await conn.query(
    `SELECT u.id, u.name, u.department_id, u.role_id, r.name AS role_name,
            dep.name AS department_name, dep.name = 'HR Div.' AS isHrDept
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN departments dep ON dep.id = u.department_id
      WHERE u.id = ? AND u.company_id = ? AND u.deleted_at IS NULL
      LIMIT 1`, [user.id, user.company.id],
  )
  const submitter = userRows[0]
  if (!submitter) throw httpError(404, 'ไม่พบข้อมูลผู้ยื่น')

  // ใช้ Flow เดียวกับ employee_requests.store() ไม่กำหนดสถานะแยกเอง
  // เช่น Sales user = pending_mgr → pending_hr
  // และ Sales manager = pending_exec → pending_hr
  const flow = await resolveEmployeeRequestFlow(conn, user.company.id, {
    ...submitter,
    id: Number(submitter.id),
    role_name: String(submitter.role_name ?? ''),
    isHrDept: Boolean(Number(submitter.isHrDept)),
  }, 'outing')
  const requestStatus = flow.firstStage
  const saleStatus = requestStatus === 'pending_mgr'
    ? 'pending_manager'
    : requestStatus === 'pending_exec' ? 'pending_executive' : 'pending_hr'
  const managerUserId = flow.managerUserId

  const today = bangkokToday()
  const [policyRows] = await conn.query(
    `SELECT id, policy_year
       FROM leave_policies
      WHERE company_id = ? AND is_active = 1
      ORDER BY (year_start <= ? AND year_end >= ?) DESC, policy_year DESC
      LIMIT 1`, [user.company.id, today, today],
  )
  const policy = policyRows[0]
  const policyYear = Number(policy?.policy_year ?? (String(date).slice(0, 4) || new Date().getFullYear()))
  await conn.execute(
    `INSERT INTO employee_request_sequences (company_id, prefix, policy_year, last_no)
     VALUES (?, 'OUT', ?, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)`,
    [user.company.id, policyYear],
  )
  const [sequenceRows] = await conn.query('SELECT LAST_INSERT_ID() AS n')
  const requestNo = `OUT-${policyYear}-${String(sequenceRows[0]?.n ?? 1).padStart(4, '0')}`
  const [requestResult] = await conn.execute(
    `INSERT INTO employee_requests
      (company_id, request_no, kind, employee_user_id, department_id, manager_user_id,
       executive_user_id, policy_id, status, flow_json, start_date, end_date, days, reason, resubmitted_from_id)
     VALUES (?, ?, 'outing', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)`,
    [user.company.id, requestNo, user.id, submitter.department_id ?? null, managerUserId, flow.executiveUserId,
      policy?.id ?? null, requestStatus, flow.flowJson, date, date, details || project || customerCompany || null],
  )
  const requestId = Number((requestResult as ResultSetHeader).insertId)
  await conn.execute(
    `INSERT INTO employee_request_outing_details
      (request_id, outing_date, out_time, back_time, place, company_name, address, project_name,
       customer_name, customer_position, phone, work_details, remark)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [requestId, date, start, end || null, address || customerCompany || '-', customerCompany || null,
      address || null, project || null, customerName || null, position || null, phone || null,
      details || null, notes || null],
  )
  const signatureFileId = signature
    ? await storeSignatureImage(conn, signature, {
        department: submitter.department_name,
        userName: submitter.name,
        userId: user.id,
      })
    : null
  await conn.execute(
    `INSERT INTO employee_request_signatures
      (request_id, stage, action, signer_user_id, signer_name, signature_file_id, note)
     VALUES (?, 'submitter', 'submitted', ?, ?, ?, NULL)`,
    [requestId, user.id, submitter.name, signatureFileId],
  )
  if (rememberSignature && signatureFileId !== null) {
    await rememberUserSignature(conn, Number(user.id), signatureFileId)
  }

  if (requestStatus === 'pending_mgr') {
    const [managerRows] = await conn.query(
      `SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'manager'
        WHERE u.company_id = ? AND u.department_id = ?
          AND u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?`,
      [user.company.id, submitter.department_id ?? null, user.id],
    )
    const managerIds = new Set<number>((managerRows as any[]).map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0))
    if (managerUserId !== null && Number.isSafeInteger(managerUserId) && managerUserId > 0) managerIds.add(managerUserId)
    if (managerIds.size) await conn.query(
      `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`,
      [[...managerIds].map((recipientId) => [recipientId, requestId, 'submitted'])],
    )
  } else if (requestStatus === 'pending_exec') {
    const [execRows] = await conn.query(
      `SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'executive'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id],
    )
    const configuredExecutiveId = Number(flow.executiveUserId)
    const execIds = Number.isSafeInteger(configuredExecutiveId) && configuredExecutiveId > 0
      ? [configuredExecutiveId]
      : (execRows as any[]).map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
    if (execIds.length) await conn.query(
      `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`,
      [execIds.map((recipientId) => [recipientId, requestId, 'submitted'])],
    )
  } else {
    const [hrRows] = await conn.query(
      `SELECT u.id FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN departments d ON d.id = u.department_id AND d.name = 'HR Div.'
        WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id],
    )
    const hrIds = (hrRows as any[]).map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
    if (hrIds.length) await conn.query(
      `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`,
      [hrIds.map((recipientId) => [recipientId, requestId, 'submitted'])],
    )
  }

  return {
    requestId,
    saleStatus,
    managerUserId,
    executiveUserId: flow.executiveUserId,
    firstStage: flow.firstStage,
  }
}

saleActivityRouter.use((req, _res, next) => {
  const user = req.user!
  if (user.role.name.toLowerCase() !== 'admin' && !['Sales Div.', 'Deputy Managing Director'].includes(user.department ?? '')) return next(httpError(403, 'ไม่มีสิทธิ์เข้าถึงบันทึกการทำงาน'))
  next()
})

saleActivityRouter.get('/', asyncHandler(async (req, res) => {
  const from = String(req.query.from ?? '').trim()
  const to = String(req.query.to ?? '').trim()
  const statusFilter = String(req.query.status ?? '').trim()
  const mine = String(req.query.mine ?? '') === '1' || String(req.query.mine ?? '').toLowerCase() === 'true'
  const related = String(req.query.related ?? '') === '1' || String(req.query.related ?? '').toLowerCase() === 'true'
  if ((from && !dateValid(from)) || (to && !dateValid(to)) || (from && to && from > to)) throw httpError(400, 'ช่วงวันที่ไม่ถูกต้อง')
  if (statusFilter && !['pending', 'draft', 'pending_manager', 'pending_hr', 'pending_executive', 'approved', 'rejected', 'cancelled'].includes(statusFilter)) throw httpError(400, 'สถานะไม่ถูกต้อง')
  const conditions = ['a.company_id = ?']
  const queryParams: unknown[] = [req.user!.company.id]
  if (mine) {
    conditions.push('a.user_id = ?')
    queryParams.push(req.user!.id)
  } else if (related) {
    const roleName = req.user!.role.name.trim().toLowerCase()
    const department = req.user!.department ?? ''
    // ผู้ดูแลระบบเห็นรายการในบริษัททั้งหมด ส่วนผู้จัดการ Sales Div.
    // เห็นรายการของตนเอง รายการในแผนก และรายการที่รอการตรวจจากตนเอง
    if (roleName === 'admin') {
      // ไม่เพิ่มเงื่อนไขเพิ่มเติม: รายการทั้งหมดในบริษัท
    } else if (roleName === 'manager' && department === 'Sales Div.') {
      conditions.push('(a.user_id = ? OR a.current_approver_id = ? OR d.name = ?)')
      queryParams.push(req.user!.id, req.user!.id, 'Sales Div.')
    } else {
      conditions.push('(a.user_id = ? OR a.current_approver_id = ?)')
      queryParams.push(req.user!.id, req.user!.id)
    }
  }
  if (from) {
    conditions.push('a.activity_date >= ?')
    queryParams.push(from)
  }
  if (to) {
    conditions.push('a.activity_date <= ?')
    queryParams.push(to)
  }
  if (statusFilter === 'pending') {
    const roleName = req.user!.role.name.trim().toLowerCase()
    const department = req.user!.department ?? ''
    if (roleName === 'admin') {
      conditions.push("a.status IN ('pending_manager', 'pending_executive')")
    } else if (roleName === 'manager' && department === 'Sales Div.') {
      conditions.push("a.status = 'pending_manager'")
    } else if (department === 'Deputy Managing Director') {
      // งานนอกสถานที่ที่สร้างจากจัดการเอกสารและงานที่สร้างจาก SALE
      // ใช้ขั้นผู้บริหารเดียวกัน จึงต้องแสดงทั้งสอง source_type
      conditions.push("a.activity_type = 'outside'")
      conditions.push("a.status = 'pending_executive'")
    } else {
      conditions.push('1 = 0')
    }
  } else if (statusFilter) {
    conditions.push('a.status = ?')
    queryParams.push(statusFilter)
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.*, DATE_FORMAT(a.activity_date, '%Y-%m-%d') AS activity_date,
            u.name AS employee_name, d.name AS employee_department
     FROM sale_activity a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE ${conditions.join(' AND ')} ORDER BY a.activity_date DESC, a.start_time DESC, a.id DESC`,
    queryParams,
  )
  const [employees] = await db.query<RowDataPacket[]>(
    `SELECT u.id, u.name FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     JOIN roles r ON r.id = u.role_id
     WHERE u.company_id = ? AND LOWER(TRIM(r.name)) <> 'admin' AND (
       (u.deleted_at IS NULL AND u.is_active = 1 AND d.name = 'Sales Div.')
       OR EXISTS (SELECT 1 FROM sale_activity a WHERE a.user_id = u.id AND a.company_id = ?)
     ) ORDER BY u.name, u.id`,
    [req.user!.company.id, req.user!.company.id],
  )
  res.json({ data: rows, employees })
}))

saleActivityRouter.post('/', asyncHandler(async (req, res) => {
  const user = req.user!
  if (user.role.name.toLowerCase() !== 'admin' && user.department !== 'Sales Div.') throw httpError(403, 'เฉพาะ Admin และ Sales Div. สามารถเพิ่มบันทึกได้')
  const body = req.body ?? {}
  const activityType = body.activity_type === 'internal' ? 'internal' : body.activity_type === 'outside' ? 'outside' : null
  if (!activityType) throw httpError(400, 'ประเภทการทำงานไม่ถูกต้อง')
  const submitterSignature = activityType === 'outside'
    ? checkSignature(body.signature, false)
    : null
  const rememberSignature = body.rememberSignature === true || body.rememberSignature === 'true'
  const fields = ['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'position', 'phone', 'details', 'notes'] as const
  const limits = [10, 5, 5, 255, 4000, 255, 255, 255, 10, 10000, 4000]
  // รายการภายในใช้ขั้นผู้จัดการเป็นค่าเริ่มต้น ส่วนรายการนอกสถานที่จะใช้
  // ขั้นแรกจาก employee_requests (อาจเป็น manager หรือ executive)
  const initialStatus = 'pending_manager'
  const normalize = (source: Record<string, unknown>) => fields.map((field, index) => {
    const raw = source[field] ?? ''
    if (typeof raw !== 'string' || raw.length > limits[index]!) throw httpError(400, `ข้อมูล ${field} ไม่ถูกต้อง`)
    return raw.trim()
  })
  const items = activityType === 'internal' && Array.isArray(body.items) ? body.items : [body]
  if (!items.length) throw httpError(400, 'ต้องมีรายการงานอย่างน้อย 1 รายการ')
  const normalizedItems: string[][] = []
  for (const item of items) {
    const itemSource = activityType === 'internal'
      ? { ...(item as Record<string, unknown>), activity_date: body.activity_date }
      : item as Record<string, unknown>
    const values = normalize(itemSource)
    const [date = '', start = '', end = ''] = values
    const requiredValues = activityType === 'internal'
      ? [values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[8], values[9]]
      : [values[3], values[4], values[5], values[6], values[8], values[9]]
    if (!dateValid(date) || !/^([01]\d|2[0-3]):(00|30)$/.test(start) || !/^([01]\d|2[0-3]):(00|30)$/.test(end) || start >= end || requiredValues.some((value) => !value) || !/^\d{1,10}$/.test(values[8] ?? '')) throw httpError(400, 'รูปแบบเบอร์โทรไม่ถูกต้อง')
    await assertActivityDateWithinPolicy(user.company.id, date)
    normalizedItems.push(values)
  }

  const conn = await db.getConnection()
  let batchId: number | null = null
  try {
    await conn.beginTransaction()
    for (let index = 0; index < normalizedItems.length; index += 1) {
      const values = normalizedItems[index]!
      let sourceType: 'sale' | 'document' = 'sale'
      let sourceId: number | null = null
      let status = initialStatus
      let currentApproverId: number | null = null

      // ผู้จัดการ Sales Div. ที่บันทึกงานภายในบริษัทเอง
      // ต้องเห็นรายการในเมนูรออนุมัติและยืนยันได้ด้วยตนเอง
      if (activityType === 'internal'
        && user.role.name.trim().toLowerCase() === 'manager'
        && user.department === 'Sales Div.') {
        currentApproverId = user.id
      }

      // นอกสถานที่จาก SALE จะสร้าง employee_requests เป็นเอกสารต้นทาง
      // แล้วผูก sale_activity กลับด้วย source_type/source_id ใน transaction เดียวกัน
      if (activityType === 'outside') {
        const linked = await createOutsideEmployeeRequest(
          conn,
          user,
          values,
          submitterSignature,
          rememberSignature,
        )
        sourceType = 'document'
        sourceId = linked.requestId
        status = linked.saleStatus
        currentApproverId = linked.firstStage === 'pending_mgr'
          ? linked.managerUserId
          : linked.firstStage === 'pending_exec' ? linked.executiveUserId : null
      }

      const itemNo = activityType === 'internal' ? index + 1 : null
      const [insertedResult] = await conn.execute(
        `INSERT INTO sale_activity
          (company_id, user_id, batch_id, item_no, activity_type, status, source_type, source_id,
           created_by, submitted_by, current_approver_id, submitted_at, ${fields.join(', ')})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ${fields.map(() => '?').join(', ')})`,
        [user.company.id, user.id, batchId, itemNo, activityType, status, sourceType, sourceId,
          user.id, user.id, currentApproverId, ...values],
      ) as [ResultSetHeader, unknown]
      const inserted = insertedResult
      // ใช้ id ของรายการแรกเป็น batch id จริง ไม่ใช้ timestamp ซึ่งชนกันได้
      // และทำให้ทุกแถวในชุดเดียวกันอ้างอิงกลุ่มเดียวกัน
      if (activityType === 'internal' && batchId === null) {
        batchId = Number(inserted.insertId)
        await conn.execute(`UPDATE sale_activity SET batch_id = ? WHERE id = ? AND company_id = ?`, [batchId, inserted.insertId, user.company.id])
      }
      await conn.execute(
        `INSERT INTO sale_activity_approval_logs (activity_id, approver_id, stage, action)
         VALUES (?, ?, ?, 'submitted')`, [inserted.insertId, user.id, status === 'pending_executive' ? 'executive' : 'manager'],
      )
    }
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
  res.status(201).json({ message: 'บันทึกเรียบร้อยแล้ว' })
}))

saleActivityRouter.post('/:id/cancel', asyncHandler(async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) throw httpError(400, 'รายการไม่ถูกต้อง')
  const user = req.user!
  const roleName = user.role.name.trim().toLowerCase()
  const pendingStatuses = ['draft', 'pending_manager', 'pending_hr', 'pending_executive']
  const expectedVersion = recordVersionOf(req)
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()
    const [selectedRows] = await conn.query<RowDataPacket[]>(
      `SELECT a.id, a.user_id, a.activity_type, a.batch_id, a.source_type, a.source_id, a.status, a.record_version,
              employee.department_id AS employee_department_id,
              employee_department.name AS employee_department
         FROM sale_activity a
         JOIN users employee ON employee.id = a.user_id
         LEFT JOIN departments employee_department ON employee_department.id = employee.department_id
        WHERE a.id = ? AND a.company_id = ? FOR UPDATE`, [id, user.company.id],
    )
    const selected = selectedRows[0]
    if (!selected) throw httpError(404, 'ไม่พบรายการ')
    if (Number(selected.record_version) !== expectedVersion) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
    if (!pendingStatuses.includes(String(selected.status))) throw httpError(400, 'รายการนี้ไม่อยู่ในสถานะที่ยกเลิกได้')
    const isOwner = Number(selected.user_id) === Number(user.id)
    const isSalesManager = roleName === 'manager' && user.department === 'Sales Div.'
      && selected.employee_department === user.department
    // เมื่อส่งต่อถึง HR แล้ว ผู้ยื่นยกเลิกเองไม่ได้ ต้องให้ผู้จัดการแผนกจัดการตาม Flow เอกสาร
    const ownerCanCancel = isOwner && String(selected.status) !== 'pending_hr'
    const canCancel = roleName === 'admin' || ownerCanCancel || isSalesManager
    if (!canCancel) throw httpError(403, 'เฉพาะผู้บันทึกหรือผู้จัดการแผนกเท่านั้นที่ยกเลิกรายการนี้ได้')

    if (String(selected.source_type) === 'document' && Number(selected.source_id) > 0) {
      // รายการนอกสถานที่จาก SALE ใช้ employee_requests เป็นเอกสารต้นทาง
      // จึงต้องยกเลิกทั้งสองตารางพร้อมกัน ไม่ให้สถานะแยกกัน
      const [requestRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, employee_user_id, manager_user_id, department_id, status, record_version
           FROM employee_requests
          WHERE id = ? AND company_id = ? FOR UPDATE`, [selected.source_id, user.company.id],
      )
      const requestRow = requestRows[0]
      if (!requestRow || !pendingStatuses.includes(String(requestRow.status))) throw httpError(409, 'คำขอเอกสารถูกดำเนินการไปแล้ว')
      const requestIsOwner = Number(requestRow.employee_user_id) === Number(user.id)
        && String(requestRow.status) !== 'pending_hr'
      const requestCanManagerCancel = isSalesManager && Number(requestRow.department_id) === Number(selected.employee_department_id)
      if (roleName !== 'admin' && !requestIsOwner && !requestCanManagerCancel) throw httpError(403, 'ไม่มีสิทธิ์ยกเลิกคำขอนี้')
      const requestExpectedVersion = Number(requestRow.record_version ?? 1)
      const [requestResult] = await conn.execute<any>(
        `UPDATE employee_requests
            SET status = 'cancelled', decided_at = CURRENT_TIMESTAMP, record_version = record_version + 1
          WHERE id = ? AND company_id = ? AND status = ? AND record_version = ?`,
        [requestRow.id, user.company.id, requestRow.status, requestExpectedVersion],
      )
      if (!requestResult.affectedRows) throw httpError(409, 'ข้อมูลคำขอล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      const [linkedRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, record_version, status
           FROM sale_activity
          WHERE company_id = ? AND source_type = 'document' AND source_id = ?
            AND status IN (${pendingStatuses.map(() => '?').join(',')})
          FOR UPDATE`, [user.company.id, requestRow.id, ...pendingStatuses],
      )
      const linked = linkedRows.find((entry) => Number(entry.id) === id)
      if (!linked || Number(linked.record_version) !== expectedVersion) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      await conn.execute(
        `UPDATE sale_activity SET status = 'cancelled', current_approver_id = NULL, record_version = record_version + 1
          WHERE company_id = ? AND source_type = 'document' AND source_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})`,
        [user.company.id, requestRow.id, ...pendingStatuses],
      )
    } else {
      const target = selected.activity_type === 'internal' && selected.batch_id != null ? selected.batch_id : id
      const targetCondition = selected.activity_type === 'internal' && selected.batch_id != null ? 'batch_id = ?' : 'id = ?'
      const [targetRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, record_version, status FROM sale_activity
          WHERE ${targetCondition} AND company_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})
          FOR UPDATE`, [target, user.company.id, ...pendingStatuses],
      )
      if (!targetRows.length || targetRows.some((entry) => Number(entry.record_version) !== expectedVersion)) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      const [result] = await conn.execute<any>(
        `UPDATE sale_activity SET status = 'cancelled', record_version = record_version + 1
          WHERE ${targetCondition} AND company_id = ? AND status IN (${pendingStatuses.map(() => '?').join(',')})`,
        [target, user.company.id, ...pendingStatuses],
      )
      if (!result.affectedRows) throw httpError(400, 'ไม่สามารถยกเลิกรายการนี้ได้')
    }
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
  res.json({ message: 'ยกเลิกรายการแล้ว', recordVersion: expectedVersion + 1 })
}))

async function decideSaleActivity(req: any, res: any, action: 'approve' | 'reject') {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) throw httpError(400, 'รายการไม่ถูกต้อง')
  const expectedVersion = recordVersionOf(req)
  const user = req.user!
  const roleName = user.role.name.trim().toLowerCase()
  // ผู้ดูแลระบบมีสิทธิ์ดูรายการ SALE ได้ แต่ไม่ใช่ผู้อนุมัติของ workflow
  // การตรวจสิทธิ์นี้อยู่ที่ API ด้วย เพื่อไม่ให้เรียก endpoint โดยตรงข้าม UI ได้
  if (roleName === 'admin') throw httpError(403, 'ผู้ดูแลระบบมีสิทธิ์ดูรายการ แต่ไม่มีสิทธิ์อนุมัติรายการบันทึกการทำงาน SALE')
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.id, a.user_id, a.batch_id, a.activity_type, a.status, a.record_version, a.source_type, a.source_id,
            a.current_approver_id,
            u.department_id, d.name AS employee_department
     FROM sale_activity a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE a.id = ? AND a.company_id = ?`,
    [id, user.company.id],
  )
  const row = rows[0]
  if (!row) throw httpError(404, 'ไม่พบรายการ')
  if (Number(row.record_version) !== expectedVersion) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
  if (!['pending_manager', 'pending_executive'].includes(String(row.status))) throw httpError(409, 'รายการนี้ไม่อยู่ในสถานะรออนุมัติ')
  if (row.activity_type === 'internal' && String(row.status) !== 'pending_manager') throw httpError(409, 'รายการภายในบริษัทไม่อยู่ในสถานะรออนุมัติ')
  const canApproveOwnInternal = row.activity_type === 'internal'
    && roleName === 'manager'
    && user.department === 'Sales Div.'
  if (action === 'approve' && Number(row.user_id) === Number(user.id) && !canApproveOwnInternal) {
    throw httpError(403, 'ผู้ยื่นไม่สามารถอนุมัติรายการของตนเอง')
  }
  const canReviewManager = String(row.status) === 'pending_manager' && roleName === 'manager' && user.department === 'Sales Div.'
    && (user.department === row.employee_department || Number(row.current_approver_id) === Number(user.id))
  const canReviewExecutive = row.activity_type === 'outside'
    && String(row.status) === 'pending_executive' && user.department === 'Deputy Managing Director'
  if (!(canReviewManager || canReviewExecutive)) throw httpError(403, 'ไม่มีสิทธิ์พิจารณารายการนี้')
  const note = String(req.body?.note ?? '').trim()
  if (action === 'reject' && !note) {
    throw httpError(400, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ')
  }

  // รายการนอกสถานที่ที่สร้างจากจัดการเอกสารเป็นรายการเดียวกัน ไม่สร้าง
  // workflow ชุดที่สองใน SALE: การตัดสินใจจากเมนู SALE จะอัปเดตเอกสารต้นทาง
  // ให้ไปขั้นถัดไป/ไม่อนุมัติพร้อมกัน
  if (String(row.source_type) === 'document' && Number(row.source_id) > 0) {
    if (!['pending_manager', 'pending_executive'].includes(String(row.status))) throw httpError(409, 'รายการนี้ไม่อยู่ในสถานะรอพิจารณาแล้ว')
    const conn = await db.getConnection()
    try {
      await conn.beginTransaction()
      const [requestRows] = await conn.query<RowDataPacket[]>(
        `SELECT r.id, r.employee_user_id, r.manager_user_id, r.executive_user_id, r.status, r.flow_json, u.name AS employee_name
           FROM employee_requests r
           JOIN users u ON u.id = r.employee_user_id
          WHERE r.id = ? AND r.company_id = ? FOR UPDATE`,
        [row.source_id, user.company.id],
      )
      const requestRow = requestRows[0]
      if (!requestRow || !['pending_mgr', 'pending_exec'].includes(String(requestRow.status))) throw httpError(409, 'คำขอเอกสารถูกพิจารณาไปแล้ว')
      if (Number(requestRow.employee_user_id) === Number(user.id)) throw httpError(403, 'ผู้ยื่นไม่สามารถอนุมัติรายการของตนเอง')
      const stage = String(requestRow.status) === 'pending_mgr' ? 'manager' : 'executive'
      // รายการที่ผูกกับ employee_requests ต้องเคารพผู้อนุมัติรายตัวจาก flow snapshot
      // ถ้าไม่ได้กำหนดรายตัวจึงใช้สิทธิ์ตามบทบาท/แผนกเหมือนเดิม
      const assignedManagerId = Number(requestRow.manager_user_id ?? 0)
      const assignedExecutiveId = Number(requestRow.executive_user_id ?? 0)
      const canReviewAssignedManager = canReviewManager && (!assignedManagerId || assignedManagerId === Number(user.id))
      const canReviewAssignedExecutive = canReviewExecutive && (!assignedExecutiveId || assignedExecutiveId === Number(user.id))
      if (stage === 'manager' && !canReviewAssignedManager) throw httpError(403, 'ไม่มีสิทธิ์พิจารณารายการนี้')
      if (stage === 'executive' && !canReviewAssignedExecutive) throw httpError(403, 'ไม่มีสิทธิ์พิจารณารายการนี้')
      // ล็อกเอกสารต้นทางก่อนรายการ SALE ให้ตรงกับลำดับล็อกของฝั่งจัดการเอกสาร
      // ลดโอกาสเกิด deadlock เมื่อผู้จัดการกดพิจารณาพร้อมกับผู้ยื่นแก้เอกสาร
      const [saleRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, record_version, status FROM sale_activity
          WHERE id = ? AND company_id = ? AND source_type = 'document' FOR UPDATE`,
        [id, user.company.id],
      )
      const saleRow = saleRows[0]
      const expectedSaleStatus = String(requestRow.status) === 'pending_mgr' ? 'pending_manager' : 'pending_executive'
      if (!saleRow || Number(saleRow.record_version) !== expectedVersion || String(saleRow.status) !== expectedSaleStatus) {
        throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      }
      const flow = typeof requestRow.flow_json === 'string' ? (() => { try { return JSON.parse(requestRow.flow_json) } catch { return null } })() : requestRow.flow_json
      const requiresHr = !flow || flow.hr === true || (Array.isArray(flow.stages) && flow.stages.includes('pending_hr'))
      // ขั้น HR ไม่ได้ถูกพิจารณาจากเมนู SALE; ถ้า flow ต้องผ่าน HR
      // จึงยังไม่ถือว่าขั้น manager/executive เป็นขั้นจบรายการ
      const isRecordStage = !requiresHr && flow?.recordAfterStage === stage
      const nextRequestStatus = action === 'reject' ? 'rejected'
        : isRecordStage ? 'approved'
          : requestRow.status === 'pending_mgr' && flow?.executive === true ? 'pending_exec'
            : requestRow.status !== 'pending_hr' && requiresHr ? 'pending_hr'
              : 'approved'
      const [updatedRequest] = await conn.execute<any>(
        `UPDATE employee_requests
            SET status = ?, rejected_stage = IF(? = 'rejected', ?, NULL),
                rejection_note = IF(? = 'rejected', ?, NULL),
                last_rejected_at = IF(? = 'rejected', CURRENT_TIMESTAMP, last_rejected_at),
                decided_at = IF(? IN ('approved','rejected'), CURRENT_TIMESTAMP, NULL),
                record_version = record_version + 1
          WHERE id = ? AND company_id = ? AND status = ?`,
        [nextRequestStatus, nextRequestStatus, stage, nextRequestStatus, action === 'reject' ? note : null,
          nextRequestStatus, nextRequestStatus, row.source_id, user.company.id, requestRow.status],
      )
      if (!updatedRequest.affectedRows) throw httpError(409, 'คำขอเอกสารถูกแก้ไขแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      const [names] = await conn.query<RowDataPacket[]>('SELECT name FROM users WHERE id = ? LIMIT 1', [user.id])
      await conn.execute(
        `INSERT INTO employee_request_signatures (request_id, stage, action, signer_user_id, signer_name, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [row.source_id, stage, action === 'approve' ? 'approved' : 'rejected', user.id, names[0]?.name ?? '', action === 'reject' ? note : null],
      )
      const nextSaleStatus = action === 'reject' ? 'rejected'
        : nextRequestStatus === 'pending_exec' ? 'pending_executive'
          : nextRequestStatus === 'pending_hr' ? 'pending_hr' : 'approved'
      const nextApproverId = nextRequestStatus === 'pending_exec' ? (requestRow.executive_user_id ?? null) : null
      const [updatedSale] = await conn.execute<any>(
        `UPDATE sale_activity
            SET status = ?, current_approver_id = ?, record_version = record_version + 1,
                approved_by = IF(? = 'approved', ?, approved_by),
                approved_at = IF(? = 'approved', CURRENT_TIMESTAMP, approved_at),
                rejected_by = IF(? = 'rejected', ?, rejected_by),
                rejection_reason = IF(? = 'rejected', ?, rejection_reason),
                rejected_at = IF(? = 'rejected', CURRENT_TIMESTAMP, rejected_at)
          WHERE id = ? AND company_id = ? AND source_type = 'document' AND status = ? AND record_version = ?`,
        [nextSaleStatus, nextApproverId, nextSaleStatus, user.id, nextSaleStatus, nextSaleStatus, user.id, nextSaleStatus, note, nextSaleStatus, id, user.company.id, expectedSaleStatus, expectedVersion],
      )
      if (!updatedSale.affectedRows) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      await conn.execute(
        `INSERT INTO sale_activity_approval_logs (activity_id, approver_id, stage, action, note)
         VALUES (?, ?, ?, ?, ?)`,
        [id, user.id, stage, action === 'approve' ? 'approved' : 'rejected', note || null],
      )
      // ให้การอนุมัติจากเมนู SALE เดินต่อในกล่องงานเอกสารเหมือนการอนุมัติ
      // จากเมนูจัดการเอกสาร: แจ้งผู้ยื่นเมื่อจบ/ถูกปฏิเสธ และแจ้ง HR เมื่อส่งต่อ
      const requestEvent = action === 'reject'
        ? 'rejected'
        : nextRequestStatus === 'pending_exec' ? 'forwarded_to_exec'
          : nextRequestStatus === 'pending_hr' ? 'forwarded_to_hr' : 'approved'
      if (requestEvent === 'forwarded_to_exec') {
        const [execRows] = await conn.query(
          `SELECT u.id FROM users u
             JOIN roles r ON r.id = u.role_id AND LOWER(TRIM(r.name)) = 'executive'
            WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`, [user.company.id],
        )
        const configuredExecutiveId = Number(requestRow.executive_user_id)
        const execIds = Number.isSafeInteger(configuredExecutiveId) && configuredExecutiveId > 0
          ? [configuredExecutiveId]
          : (execRows as any[]).map((exec) => Number(exec.id)).filter((execId) => Number.isSafeInteger(execId) && execId > 0)
        if (execIds.length) await conn.query(
          `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`,
          [execIds.map((execId) => [execId, Number(row.source_id), 'submitted'])],
        )
      } else if (requestEvent === 'forwarded_to_hr') {
        const [hrRows] = await conn.query(
          `SELECT u.id FROM users u
             JOIN departments d ON d.id = u.department_id AND d.name = 'HR Div.'
            WHERE u.company_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL
              AND u.id <> ?`, [user.company.id, requestRow.employee_user_id],
        )
        const hrIds = (hrRows as any[]).map((hr) => Number(hr.id)).filter((hrId) => Number.isSafeInteger(hrId) && hrId > 0)
        if (hrIds.length) await conn.query(
          `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES ?`,
          [hrIds.map((hrId) => [hrId, Number(row.source_id), 'submitted'])],
        )
      } else {
        await conn.query(
          `INSERT INTO employee_request_notifications (recipient_user_id, request_id, event) VALUES (?, ?, ?)`,
          [requestRow.employee_user_id, Number(row.source_id), requestEvent],
        )
      }
      await conn.commit()
      res.json({ status: nextSaleStatus, recordVersion: expectedVersion + 1, message: action === 'approve' ? 'อนุมัติรายการแล้ว' : 'ไม่อนุมัติรายการแล้ว' })
      return
    } catch (error) {
      await conn.rollback()
      throw error
    } finally {
      conn.release()
    }
  }
  const nextStatus = action === 'reject'
    ? 'rejected'
    : row.activity_type === 'internal' || String(row.status) === 'pending_executive' ? 'approved' : 'pending_hr'
  const stage = String(row.status) === 'pending_manager' ? 'manager' : 'executive'
  const targetCondition = row.activity_type === 'internal' && row.batch_id != null ? 'batch_id = ?' : 'id = ?'
  const targetValue = row.activity_type === 'internal' && row.batch_id != null ? row.batch_id : id
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()
    const [targetRows] = await conn.query<RowDataPacket[]>(`SELECT id, record_version FROM sale_activity WHERE company_id = ? AND ${targetCondition} AND status = ? AND source_type = 'sale' FOR UPDATE`, [user.company.id, targetValue, row.status])
    if (!targetRows.length || targetRows.some((target) => Number(target.record_version) !== expectedVersion)) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
    const updateParts = ['status = ?', 'current_approver_id = NULL']
    const updateParams: any[] = [nextStatus]
    if (action === 'approve') {
      updateParts.push('approved_by = ?', 'approved_at = CURRENT_TIMESTAMP')
      updateParams.push(user.id)
    } else if (action === 'reject') {
      updateParts.push('rejected_by = ?', 'rejection_reason = ?', 'rejected_at = CURRENT_TIMESTAMP')
      updateParams.push(user.id, note)
    }
    updateParams.push(user.company.id, targetValue, row.status)
    updateParts.push('record_version = record_version + 1')
    const [updated] = await conn.execute<any>(
      `UPDATE sale_activity SET ${updateParts.join(', ')}
       WHERE company_id = ? AND ${targetCondition} AND status = ? AND source_type = 'sale'`,
      updateParams,
    )
    if (!updated.affectedRows) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
    const logAction = action === 'approve' ? 'approved' : 'rejected'
    for (const target of targetRows) {
      await conn.execute(
        `INSERT INTO sale_activity_approval_logs (activity_id, approver_id, stage, action, note) VALUES (?, ?, ?, ?, ?)`,
        [target.id, user.id, stage, logAction, note || null],
      )
    }
    await conn.commit()
    res.json({
      status: nextStatus,
      recordVersion: expectedVersion + 1,
      message: action === 'approve' ? 'อนุมัติรายการแล้ว' : action === 'reject' ? 'ไม่อนุมัติรายการแล้ว' : 'ส่งกลับให้ผู้กรอกแก้ไขแล้ว',
    })
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
}

saleActivityRouter.post('/:id/approve', asyncHandler(async (req, res) => decideSaleActivity(req, res, 'approve')))
saleActivityRouter.post('/:id/reject', asyncHandler(async (req, res) => decideSaleActivity(req, res, 'reject')))

saleActivityRouter.put('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) throw httpError(400, 'รายการไม่ถูกต้อง')
  const user = req.user!
  if (user.role.name.toLowerCase() !== 'admin' && user.department !== 'Sales Div.') throw httpError(403, 'ไม่มีสิทธิ์แก้ไขรายการ')
  const body = req.body ?? {}
  const expectedVersion = recordVersionOf(req)
  const [existingRows] = await db.query<RowDataPacket[]>(`SELECT id, user_id, activity_type, status, record_version, batch_id, item_no, source_type, info_requested_stage FROM sale_activity WHERE id = ? AND company_id = ? AND (user_id = ? OR ? = 'admin')`, [id, user.company.id, user.id, user.role.name.toLowerCase()])
  const existing = existingRows[0]
  if (!existing) throw httpError(404, 'ไม่พบรายการ')
  if (Number(existing.record_version) !== expectedVersion) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
  if (existing.source_type === 'document') throw httpError(409, 'รายการนี้เชื่อมกับเอกสารต้นทาง ให้แก้ไขจากเอกสารต้นทาง')
  if (existing?.status === 'approved' || existing?.status === 'cancelled') throw httpError(400, 'รายการนี้ไม่สามารถแก้ไขได้')
  const activityType = body.activity_type === 'internal' || body.activity_type === 'outside' ? body.activity_type : existing?.activity_type
  const resubmitStatus = existing.status
  const fields = ['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'position', 'phone', 'details', 'notes'] as const
  const limits = [10, 5, 5, 255, 4000, 255, 255, 255, 10, 10000, 4000]
  const validateValues = (source: Record<string, unknown>) => {
    const values = fields.map((field) => String(source[field] ?? '').trim())
    const [date = '', start = '', end = ''] = values
    const required = activityType === 'internal'
      ? [values[0], values[1], values[2], values[3], values[4], values[5], values[6], values[8], values[9]]
      : [values[3], values[4], values[5], values[6], values[8], values[9]]
    if (values.some((value, index) => value.length > limits[index]!) || !dateValid(date) || !/^([01]\d|2[0-3]):(00|30)$/.test(start) || !/^([01]\d|2[0-3]):(00|30)$/.test(end) || start >= end || required.some((item) => !item) || !/^\d{1,10}$/.test(values[8] ?? '')) throw httpError(400, 'รูปแบบเบอร์โทรไม่ถูกต้อง')
    return values
  }

  if (activityType === 'internal' && existing.batch_id != null && Array.isArray(body.items)) {
    await assertActivityDateWithinPolicy(user.company.id, String(body.activity_date ?? ''))
    const items = body.items as Array<Record<string, unknown>>
    if (!items.length) throw httpError(400, 'ต้องมีรายการงานอย่างน้อย 1 รายการ')
    const conn = await db.getConnection()
    try {
      await conn.beginTransaction()
      const [batchRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, status, record_version
           FROM sale_activity
          WHERE batch_id = ? AND company_id = ?
          ORDER BY item_no, id
          FOR UPDATE`, [existing.batch_id, user.company.id],
      )
      if (batchRows.some((row) => row.status === 'approved' || row.status === 'cancelled')) throw httpError(400, 'รายการนี้ไม่สามารถแก้ไขได้')
      if (batchRows.some((row) => Number(row.record_version) !== expectedVersion)) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
      for (let index = 0; index < items.length; index += 1) {
        const values = validateValues({ ...items[index], activity_date: body.activity_date })
        const target = batchRows[index]
        if (target) {
          const [updated] = await conn.execute<any>(
            `UPDATE sale_activity
                SET activity_type = ?, item_no = ?, status = ?, submitted_by = ?, record_version = record_version + 1,
                    ${fields.map((field) => `${field} = ?`).join(', ')}
              WHERE id = ? AND company_id = ? AND record_version = ?`,
            [activityType, index + 1, resubmitStatus, user.id, ...values, target.id, user.company.id, expectedVersion],
          )
          if (!updated.affectedRows) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
        } else {
          await conn.execute(
            `INSERT INTO sale_activity
              (company_id, user_id, batch_id, item_no, activity_type, status, record_version, source_type,
               created_by, submitted_by, submitted_at, ${fields.join(', ')})
             VALUES (?, ?, ?, ?, ?, ?, ?, 'sale', ?, ?, CURRENT_TIMESTAMP, ${fields.map(() => '?').join(', ')})`,
            [user.company.id, existing.user_id, existing.batch_id, index + 1, activityType, resubmitStatus,
              expectedVersion + 1, existing.user_id, user.id, ...values],
          )
        }
      }
      if (items.length < batchRows.length) {
        const ids = batchRows.slice(items.length).map((row) => Number(row.id)).filter(Number.isInteger)
        if (ids.length) await conn.execute(`DELETE FROM sale_activity WHERE company_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [user.company.id, ...ids])
      }
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    } finally {
      conn.release()
    }
    res.json({ message: 'แก้ไขรายการแล้ว', status: resubmitStatus, recordVersion: expectedVersion + 1 })
    return
  }

  const source = activityType === 'internal' && Array.isArray(body.items) ? { ...(body.items[0] ?? {}), activity_date: body.activity_date } : body
  const values = validateValues(source)
  await assertActivityDateWithinPolicy(user.company.id, values[0] ?? '')
  const [updated] = await db.execute<any>(`UPDATE sale_activity SET activity_type = ?, status = ?, submitted_by = ?, record_version = record_version + 1, ${fields.map((field) => `${field} = ?`).join(', ')} WHERE id = ? AND company_id = ? AND record_version = ?`, [activityType, resubmitStatus, user.id, ...values, id, user.company.id, expectedVersion])
  if (!updated.affectedRows) throw httpError(409, 'ข้อมูลรายการล้าสมัย กรุณาโหลดข้อมูลล่าสุดก่อนดำเนินการ')
  res.json({ message: 'แก้ไขรายการแล้ว', status: resubmitStatus, recordVersion: expectedVersion + 1 })
}))
