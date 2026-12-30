import { closeSync, openSync, readSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import type { Request, RequestHandler } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { db } from '../../../config/database.js'
import { httpError } from '../../../middleware/errors.js'
import { emitNotificationChanged } from '../../realtime/notification-events.js'
import { logActivity } from '../../settings/activity/repositories/activity.repository.js'
import { avatarUrlOf } from '../../settings/users/middleware/avatar-upload.middleware.js'
import { payslipDirectory } from '../middleware/payslip-upload.middleware.js'

type UploadedFile = Express.Multer.File

const normalize = (value: string) => value.normalize('NFC').trim().toLowerCase().replace(/[_\s]+/g, ' ')

function companyIdOf(req: Request): number {
  const id = Number(req.user?.company?.id)
  if (!Number.isSafeInteger(id) || id < 1) throw httpError(403, 'ไม่พบบริษัทของผู้ใช้')
  return id
}

// จัดการสลิปได้เฉพาะ admin และสมาชิกแผนก HR Div.
function canManage(req: Request): boolean {
  const department = String(req.user?.department ?? '').trim().toLowerCase()
  return Boolean(req.user?.isSystemAdmin)
    || (department === 'hr div.' && req.user?.permissions.some((permission) => permission.name === 'จัดการสลิปเงินเดือน') === true)
}

function needManager(req: Request) {
  if (!canManage(req)) throw httpError(403, 'ไม่มีสิทธิ์จัดการสลิปเงินเดือน')
}

function parsePeriod(rawYear: unknown, rawMonth: unknown): { year: number; month: number } {
  const year = Number(rawYear)
  const month = Number(rawMonth)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw httpError(400, 'ปีไม่ถูกต้อง')
  if (!Number.isInteger(month) || month < 1 || month > 12) throw httpError(400, 'เดือนไม่ถูกต้อง')
  return { year, month }
}

function parseTaxYear(rawYear: unknown): number {
  const year = Number(rawYear)
  if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) {
    throw httpError(400, 'ปีภาษีไม่ถูกต้อง')
  }
  return year
}

function parseId(raw: unknown): number {
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id < 1) throw httpError(400, 'รหัสไม่ถูกต้อง')
  return id
}

function resolveStoredPath(fileName: string): string {
  const resolved = path.resolve(payslipDirectory, path.basename(fileName))
  if (path.dirname(resolved) !== payslipDirectory) throw httpError(400, 'พาธไฟล์ไม่ถูกต้อง')
  return resolved
}

async function removeStored(fileName: string | null | undefined) {
  if (!fileName) return
  await rm(resolveStoredPath(fileName), { force: true }).catch(() => undefined)
}

async function discard(files: UploadedFile[]) {
  await Promise.all(files.map((file) => removeStored(file.filename)))
}

function safeOriginalName(value: string): string {
  const name = path.basename(value.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return Array.from(name || 'payslip-file').slice(0, 255).join('')
}

function contentDispositionFilename(value: string): string {
  const name = safeOriginalName(value)
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`
}

function previewMimeType(filePath: string, originalName: string): string | null {
  const extension = path.extname(originalName).toLowerCase()
  const fd = openSync(filePath, 'r')
  try {
    const header = Buffer.alloc(12)
    const length = readSync(fd, header, 0, header.length, 0)
    const bytes = header.subarray(0, length)
    if (extension === '.pdf' && bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf'
    if (extension === '.png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
    if (['.jpg', '.jpeg'].includes(extension) && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
    if (extension === '.gif' && ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'))) return 'image/gif'
    if (extension === '.webp' && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
    return null
  } finally {
    closeSync(fd)
  }
}

function noteOf(raw: unknown): string | null {
  const note = typeof raw === 'string' ? raw.trim() : ''
  if (note.length > 255) throw httpError(400, 'หมายเหตุยาวเกินไป')
  return note || null
}

interface SaveInput {
  companyId: number
  userId: number
  year: number
  month: number
  note: string | null
  file: UploadedFile
  uploadedBy: number
}

async function savePayslip(input: SaveInput): Promise<{ id: number; replaced: boolean }> {
  const [existing] = await db.execute<RowDataPacket[]>(
    'SELECT id, file_path AS filePath FROM payslips WHERE company_id = ? AND user_id = ? AND period_year = ? AND period_month = ?',
    [input.companyId, input.userId, input.year, input.month],
  )
  await db.execute(
    `INSERT INTO payslips (company_id, user_id, period_year, period_month, note, file_path, original_name, file_size, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE note = VALUES(note), file_path = VALUES(file_path), original_name = VALUES(original_name),
       file_size = VALUES(file_size), uploaded_by = VALUES(uploaded_by), viewed_at = NULL`,
    [input.companyId, input.userId, input.year, input.month, input.note, input.file.filename,
      safeOriginalName(input.file.originalname), input.file.size, input.uploadedBy],
  )
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM payslips WHERE company_id = ? AND user_id = ? AND period_year = ? AND period_month = ?',
    [input.companyId, input.userId, input.year, input.month],
  )
  if (existing[0]) await removeStored(existing[0].filePath as string)
  return { id: Number(rows[0]?.id), replaced: Boolean(existing[0]) }
}

export const mine: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, period_year AS year, period_month AS month, note, original_name AS fileName, file_size AS fileSize,
            viewed_at AS viewedAt, updated_at AS updatedAt
       FROM payslips WHERE company_id = ? AND user_id = ? ORDER BY period_year DESC, period_month DESC`,
    [companyIdOf(req), req.user.id],
  )
  res.json({ data: rows })
}

export const myTaxCertificates: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, tax_year AS taxYear, requested_at AS requestedAt, original_name AS fileName,
            request_reason AS requestReason, file_size AS fileSize, updated_at AS updatedAt
       FROM tax_certificates WHERE company_id = ? AND user_id = ? ORDER BY tax_year DESC`,
    [companyIdOf(req), req.user.id],
  )
  res.json({ data: rows })
}

export const requestTaxCertificate: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const taxYear = parseTaxYear(req.body?.year)
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
  if (reason.length < 3) throw httpError(400, 'กรุณาระบุเหตุผลในการขอทวิ 50')
  if (reason.length > 500) throw httpError(400, 'เหตุผลยาวเกิน 500 ตัวอักษร')
  const companyId = companyIdOf(req)
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [existing] = await connection.execute<RowDataPacket[]>(
      'SELECT id, file_path AS filePath FROM tax_certificates WHERE company_id = ? AND user_id = ? AND tax_year = ? FOR UPDATE',
      [companyId, req.user.id, taxYear],
    )
    if (existing[0]?.filePath) throw httpError(409, 'ทวิ 50 ปีนี้พร้อมให้ดาวน์โหลดแล้ว')
    await connection.execute(
      `INSERT INTO tax_certificates (company_id, user_id, tax_year, requested_at, request_reason)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)
       ON DUPLICATE KEY UPDATE
         request_reason = IF(file_path IS NULL AND (requested_at IS NULL OR request_reason IS NULL), VALUES(request_reason), request_reason),
         requested_at = IF(file_path IS NULL, COALESCE(requested_at, CURRENT_TIMESTAMP), requested_at)`,
      [companyId, req.user.id, taxYear, reason],
    )
    const [certificates] = await connection.execute<RowDataPacket[]>(
      'SELECT id FROM tax_certificates WHERE company_id = ? AND user_id = ? AND tax_year = ?',
      [companyId, req.user.id, taxYear],
    )
    const certificateId = Number(certificates[0]?.id)
    if (!Number.isSafeInteger(certificateId) || certificateId < 1) throw httpError(500, 'บันทึกคำขอทวิ 50 ไม่สำเร็จ')
    const [recipients] = await connection.execute<RowDataPacket[]>(
      `SELECT DISTINCT u.id
         FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
         LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id AND d.deleted_at IS NULL
        WHERE u.is_active = 1 AND u.deleted_at IS NULL AND u.id <> ?
          AND LOWER(d.name) = 'hr div.'`,
      [companyId, req.user.id],
    )
    const recipientIds = recipients.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
    if (recipientIds.length) {
      await connection.query(
        'INSERT IGNORE INTO tax_certificate_notifications (recipient_user_id, tax_certificate_id) VALUES ?',
        [recipientIds.map((recipientId) => [recipientId, certificateId])],
      )
    }
    await connection.commit()
    void publishTaxCertificateNotificationChanges(certificateId, companyId)
      .catch((error) => console.error('Unable to publish tax certificate notification event', error))
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  res.status(202).json({ data: { year: taxYear, requested: true } })
}

async function publishTaxCertificateNotificationChanges(certificateId: number, companyId: number): Promise<void> {
  const [rows] = await db.execute<(RowDataPacket & { recipientUserId: number })[]>(
    `SELECT DISTINCT n.recipient_user_id AS recipientUserId
       FROM tax_certificate_notifications n
       JOIN tax_certificates t ON t.id = n.tax_certificate_id
      WHERE n.tax_certificate_id = ? AND t.company_id = ?`,
    [certificateId, companyId],
  )
  emitNotificationChanged(rows.map((row) => Number(row.recipientUserId)))
}

export const manageTaxCertificates: RequestHandler = async (req, res) => {
  needManager(req)
  const taxYear = parseTaxYear(req.query.year)
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT u.id AS userId, u.name, u.email, d.name AS department,
            t.id, t.requested_at AS requestedAt, t.original_name AS fileName,
            t.request_reason AS requestReason, t.file_size AS fileSize, t.updated_at AS updatedAt
       FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id AND d.deleted_at IS NULL
       LEFT JOIN tax_certificates t ON t.user_id = u.id AND t.company_id = cu.company_id AND t.tax_year = ?
      WHERE u.is_active = 1 AND u.deleted_at IS NULL
      ORDER BY (t.requested_at IS NOT NULL AND t.file_path IS NULL) DESC, u.name ASC`,
    [companyIdOf(req), taxYear],
  )
  res.json({ data: rows.map((row) => ({ ...row, taxYear })) })
}

export const taxCertificateNotifications: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT n.id AS notificationId, n.tax_certificate_id AS taxCertificateId, n.is_read AS isRead,
            n.created_at AS createdAt, t.tax_year AS taxYear, t.request_reason AS requestReason,
            u.name AS employeeName
       FROM tax_certificate_notifications n
       JOIN tax_certificates t ON t.id = n.tax_certificate_id
       JOIN users u ON u.id = t.user_id
      WHERE n.recipient_user_id = ? AND t.company_id = ?
      ORDER BY n.created_at DESC, n.id DESC LIMIT 200`,
    [req.user.id, companyIdOf(req)],
  )
  res.json({ data: rows.map((row) => ({ ...row, isRead: Boolean(row.isRead) })) })
}

export const readTaxCertificateNotifications: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const id = req.body?.id === undefined ? null : Number(req.body.id)
  if (id !== null && (!Number.isSafeInteger(id) || id < 1)) throw httpError(400, 'รหัสแจ้งเตือนไม่ถูกต้อง')
  await db.execute(
    `UPDATE tax_certificate_notifications n
       JOIN tax_certificates t ON t.id = n.tax_certificate_id
        SET n.is_read = 1, n.read_at = CURRENT_TIMESTAMP
      WHERE n.recipient_user_id = ? AND t.company_id = ? AND n.is_read = 0 ${id === null ? '' : 'AND n.id = ?'}`,
    id === null ? [req.user.id, companyIdOf(req)] : [req.user.id, companyIdOf(req), id],
  )
  emitNotificationChanged([req.user.id])
  res.status(204).end()
}

export const uploadTaxCertificate: RequestHandler = async (req, res) => {
  const uploaded = req.file ? [req.file] : []
  let savedToDatabase = false
  try {
    needManager(req)
    if (!req.file) throw httpError(400, 'กรุณาเลือกไฟล์')
    const taxYear = parseTaxYear(req.query.year)
    const userId = parseId(req.params.userId)
    const companyId = companyIdOf(req)
    const [users] = await db.execute<RowDataPacket[]>(
      `SELECT u.id, u.name FROM users u JOIN company_users cu ON cu.user_id = u.id
        WHERE u.id = ? AND cu.company_id = ? AND cu.membership_status = 'active' AND u.is_active = 1 AND u.deleted_at IS NULL`,
      [userId, companyId],
    )
    if (!users[0]) throw httpError(404, 'ไม่พบพนักงาน')
    const [existing] = await db.execute<RowDataPacket[]>(
      'SELECT id, file_path AS filePath FROM tax_certificates WHERE company_id = ? AND user_id = ? AND tax_year = ?',
      [companyId, userId, taxYear],
    )
    await db.execute(
      `INSERT INTO tax_certificates (company_id, user_id, tax_year, file_path, original_name, file_size, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE file_path = VALUES(file_path), original_name = VALUES(original_name),
         file_size = VALUES(file_size), uploaded_by = VALUES(uploaded_by)`,
      [companyId, userId, taxYear, req.file.filename, safeOriginalName(req.file.originalname), req.file.size, req.user!.id],
    )
    savedToDatabase = true
    if (existing[0]?.filePath) await removeStored(existing[0].filePath as string)
    const [saved] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM tax_certificates WHERE company_id = ? AND user_id = ? AND tax_year = ?',
      [companyId, userId, taxYear],
    )
    await logActivity({
      userId: req.user!.id,
      module: 'payslips',
      action: existing[0]?.filePath ? 'updated' : 'created',
      entityType: 'tax_certificate',
      entityId: Number(saved[0]?.id),
      details: { employee: users[0].name, taxYear },
      ipAddress: req.ip,
    })
    res.status(existing[0]?.filePath ? 200 : 201).json({ data: { id: Number(saved[0]?.id), replaced: Boolean(existing[0]?.filePath) } })
  } catch (error) {
    if (!savedToDatabase) await discard(uploaded)
    throw error
  }
}

export const taxCertificateFile: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const id = parseId(req.params.id)
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT t.user_id AS userId, t.company_id AS companyId, t.file_path AS filePath,
            t.original_name AS originalName, t.tax_year AS taxYear, u.name AS employee
       FROM tax_certificates t JOIN users u ON u.id = t.user_id WHERE t.id = ? LIMIT 1`,
    [id],
  )
  const row = rows[0]
  const isOwner = Number(row?.userId) === req.user.id && Number(row?.companyId) === companyIdOf(req)
  if (!row || !row.filePath || !(isOwner || (canManage(req) && Number(row.companyId) === companyIdOf(req)))) {
    throw httpError(404, 'ไม่พบหนังสือรับรองการหักภาษี ณ ที่จ่าย')
  }
  const originalName = String(row.originalName ?? 'tax-certificate')
  const preview = req.query.preview === '1'
  const mimeType = preview ? previewMimeType(resolveStoredPath(row.filePath as string), originalName) : null
  if (preview && !mimeType) throw httpError(415, 'ไฟล์ชนิดนี้ไม่รองรับการแสดงตัวอย่าง กรุณาดาวน์โหลดไฟล์')
  await logActivity({
    userId: req.user.id,
    module: 'payslips',
    action: preview ? 'viewed' : 'downloaded',
    entityType: 'tax_certificate',
    entityId: id,
    details: { employee: row.employee, taxYear: row.taxYear },
    ipAddress: req.ip,
  })
  res.setHeader('Content-Type', mimeType ?? 'application/octet-stream')
  res.setHeader('Content-Disposition', preview ? 'inline' : contentDispositionFilename(originalName))
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, no-store')
  res.sendFile(resolveStoredPath(row.filePath as string), (error) => {
    if (error && !res.headersSent) res.status(404).json({ message: 'ไม่พบไฟล์ทวิ 50' })
  })
}

export const file: RequestHandler = async (req, res) => {
  if (!req.user) throw httpError(401, 'Authentication required')
  const id = parseId(req.params.id)
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT p.user_id AS userId, p.company_id AS companyId, p.file_path AS filePath, p.original_name AS originalName,
            p.period_year AS year, p.period_month AS month, p.viewed_at AS viewedAt, u.name AS employee
       FROM payslips p JOIN users u ON u.id = p.user_id WHERE p.id = ? LIMIT 1`,
    [id],
  )
  const row = rows[0]
  const isOwner = Number(row?.userId) === req.user.id && Number(row?.companyId) === companyIdOf(req)
  if (!row || !(isOwner || (canManage(req) && row.companyId === companyIdOf(req)))) {
    throw httpError(404, 'ไม่พบสลิปเงินเดือน')
  }

  if (isOwner && !row.viewedAt) {
    await db.execute('UPDATE payslips SET viewed_at = CURRENT_TIMESTAMP WHERE id = ? AND viewed_at IS NULL', [id])
  }

  const originalName = String(row.originalName ?? 'payslip-file')
  const preview = req.query.preview === '1'
  const mimeType = preview ? previewMimeType(resolveStoredPath(row.filePath as string), originalName) : null
  if (preview && !mimeType) throw httpError(415, 'ไฟล์ชนิดนี้ไม่รองรับการแสดงตัวอย่าง กรุณาดาวน์โหลดไฟล์')
  await logActivity({
    userId: req.user.id,
    module: 'payslips',
    action: preview ? 'viewed' : 'downloaded',
    entityType: 'payslip',
    entityId: id,
    details: { employee: row.employee, period: `${row.year}-${String(row.month).padStart(2, '0')}` },
    ipAddress: req.ip,
  })
  res.setHeader('Content-Type', mimeType ?? 'application/octet-stream')
  res.setHeader('Content-Disposition', `${preview ? 'inline' : contentDispositionFilename(originalName)}`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, no-store')
  res.sendFile(resolveStoredPath(row.filePath as string), (error) => {
    if (error && !res.headersSent) res.status(404).json({ message: 'ไม่พบไฟล์สลิปเงินเดือน' })
  })
}

export const manageList: RequestHandler = async (req, res) => {
  needManager(req)
  const { year, month } = parsePeriod(req.query.year, req.query.month)
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT u.id AS userId, u.name, u.email, u.avatar_path AS avatarPath, d.name AS department,
            p.id AS payslipId, p.original_name AS fileName, p.file_size AS fileSize, p.note,
            p.viewed_at AS viewedAt, p.updated_at AS updatedAt
       FROM users u JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id AND d.deleted_at IS NULL
       LEFT JOIN payslips p ON p.user_id = u.id AND p.company_id = cu.company_id AND p.period_year = ? AND p.period_month = ?
      WHERE u.is_active = 1 AND u.deleted_at IS NULL
      ORDER BY u.name ASC`,
    [companyIdOf(req), year, month],
  )
  res.json({ data: rows.map((row) => ({ ...row, avatarUrl: avatarUrlOf(row.avatarPath as string | null) })) })
}

export const upload: RequestHandler = async (req, res) => {
  const uploaded = req.file ? [req.file] : []
  try {
    needManager(req)
    const upload = req.file
    if (!upload) throw httpError(400, 'กรุณาเลือกไฟล์')
    const { year, month } = parsePeriod(req.query.year ?? req.body?.year, req.query.month ?? req.body?.month)
    const userId = parseId(req.params.userId)
    const companyId = companyIdOf(req)
    const [users] = await db.execute<RowDataPacket[]>(
      `SELECT u.id, u.name FROM users u JOIN company_users cu ON cu.user_id = u.id
        WHERE u.id = ? AND cu.company_id = ? AND cu.membership_status = 'active' AND u.is_active = 1 AND u.deleted_at IS NULL`,
      [userId, companyId],
    )
    if (!users[0]) throw httpError(404, 'ไม่พบพนักงาน')

    const saved = await savePayslip({ companyId, userId, year, month, note: noteOf(req.body?.note), file: upload, uploadedBy: req.user!.id })
    await logActivity({
      userId: req.user!.id,
      module: 'payslips',
      action: saved.replaced ? 'updated' : 'created',
      entityType: 'payslip',
      entityId: saved.id,
      details: { employee: users[0].name, period: `${year}-${String(month).padStart(2, '0')}` },
      ipAddress: req.ip,
    })
    res.status(saved.replaced ? 200 : 201).json({ data: { id: saved.id, replaced: saved.replaced } })
  } catch (error) {
    await discard(uploaded)
    throw error
  }
}

// จับคู่ไฟล์กับพนักงานจากชื่อไฟล์: ตรงกับอีเมล, ส่วนหน้า @ ของอีเมล หรือชื่อ-นามสกุล
export const bulkUpload: RequestHandler = async (req, res) => {
  const files = Array.isArray(req.files) ? (req.files as UploadedFile[]) : []
  try {
    needManager(req)
    if (files.length === 0) throw httpError(400, 'กรุณาเลือกไฟล์')
    const { year, month } = parsePeriod(req.body?.year, req.body?.month)
    const companyId = companyIdOf(req)

    const [users] = await db.execute<RowDataPacket[]>(
      `SELECT u.id, u.name, u.email FROM users u JOIN company_users cu ON cu.user_id = u.id
        WHERE cu.company_id = ? AND cu.membership_status = 'active' AND u.is_active = 1 AND u.deleted_at IS NULL`,
      [companyId],
    )
    const byKey = new Map<string, Array<{ id: number; name: string }>>()
    const addKey = (key: string, user: { id: number; name: string }) => {
      const list = byKey.get(key) ?? []
      if (!list.some((item) => item.id === user.id)) list.push(user)
      byKey.set(key, list)
    }
    for (const user of users) {
      const entry = { id: user.id as number, name: user.name as string }
      const email = normalize(String(user.email))
      addKey(email, entry)
      addKey(email.split('@')[0] ?? email, entry)
      addKey(normalize(String(user.name)), entry)
    }

    const saved: Array<{ file: string; employee: string }> = []
    const failed: Array<{ file: string; reason: string }> = []
    const usedUserIds = new Set<number>()
    const periodLabel = `${year}-${String(month).padStart(2, '0')}`

    for (const upload of files) {
      const display = upload.originalname
      const matches = byKey.get(normalize(path.basename(display, path.extname(display)))) ?? []
      const match = matches[0]
      if (matches.length !== 1 || !match) {
        failed.push({ file: display, reason: matches.length === 0 ? 'ไม่พบพนักงานที่ตรงกับชื่อไฟล์' : 'ชื่อไฟล์ตรงกับพนักงานหลายคน' })
        await removeStored(upload.filename)
      } else if (usedUserIds.has(match.id)) {
        failed.push({ file: display, reason: 'มีไฟล์อื่นของพนักงานคนนี้ในชุดเดียวกันแล้ว' })
        await removeStored(upload.filename)
      } else {
        usedUserIds.add(match.id)
        const result = await savePayslip({ companyId, userId: match.id, year, month, note: null, file: upload, uploadedBy: req.user!.id })
        await logActivity({
          userId: req.user!.id,
          module: 'payslips',
          action: result.replaced ? 'updated' : 'created',
          entityType: 'payslip',
          entityId: result.id,
          details: { employee: match.name, period: periodLabel },
          ipAddress: req.ip,
        })
        saved.push({ file: display, employee: match.name })
      }
    }
    res.json({ data: { saved, failed } })
  } catch (error) {
    await discard(files)
    throw error
  }
}

export const remove: RequestHandler = async (req, res) => {
  needManager(req)
  const id = parseId(req.params.id)
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT p.file_path AS filePath, p.period_year AS year, p.period_month AS month, u.name AS employee
       FROM payslips p JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.company_id = ?`,
    [id, companyIdOf(req)],
  )
  const row = rows[0]
  if (!row) throw httpError(404, 'ไม่พบสลิปเงินเดือน')

  const [result] = await db.execute<ResultSetHeader>('DELETE FROM payslips WHERE id = ?', [id])
  if (result.affectedRows > 0) await removeStored(row.filePath as string)
  await logActivity({
    userId: req.user!.id,
    module: 'payslips',
    action: 'deleted',
    entityType: 'payslip',
    entityId: id,
    details: { employee: row.employee, period: `${row.year}-${String(row.month).padStart(2, '0')}` },
    ipAddress: req.ip,
  })
  res.status(204).end()
}
