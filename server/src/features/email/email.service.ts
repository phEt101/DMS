import nodemailer, { type Transporter } from 'nodemailer'
import type { RowDataPacket } from 'mysql2'
import { env } from '../../config/env.js'
import { db } from '../../config/database.js'
import { documentEmail, passwordResetEmail, passwordResetSuccessEmail } from './email.templates.js'
import { createEmailApprovalLinks, type ApprovalStage } from './email-approval.service.js'

const INTERNAL_DOMAIN = 'boswell.co.th'
let transporter: Transporter | null = null

export function isInternalEmail(value: string): boolean {
  const email = value.trim().toLowerCase()
  const at = email.lastIndexOf('@')
  return at > 0 && email.indexOf('@') === at && email.slice(at + 1) === INTERNAL_DOMAIN && !/\s/.test(email)
}

function smtpTransport(): Transporter {
  if (transporter) return transporter
  const { host, port, secure, user, password, fromEmail } = env.smtp
  if (!host || !user || !password || !fromEmail || port !== 465 || !secure) {
    throw new Error('SMTP configuration is incomplete or does not use SSL/TLS port 465')
  }
  transporter = nodemailer.createTransport({
    host, port, secure, auth: { user, pass: password }, connectionTimeout: 10_000, socketTimeout: 15_000,
  })
  return transporter
}

export async function verifySmtp(): Promise<void> {
  await smtpTransport().verify()
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  await sendInternalEmail({ to: [to], ...passwordResetEmail(resetUrl) })
}

export async function sendPasswordResetSuccessEmail(to: string): Promise<void> {
  await sendInternalEmail({ to: [to], ...passwordResetSuccessEmail() })
}

export async function sendInternalEmail(input: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; html: string; text: string }): Promise<void> {
  const recipients = [...new Set(input.to.map((address) => address.trim().toLowerCase()))]
  const cc = [...new Set((input.cc ?? []).map((address) => address.trim().toLowerCase()))]
  const bcc = [...new Set((input.bcc ?? []).map((address) => address.trim().toLowerCase()))]
  if (!recipients.length || [...recipients, ...cc, ...bcc].some((address) => !isInternalEmail(address))) {
    throw new Error('RECIPIENT_DOMAIN_REJECTED')
  }
  const sender = env.smtp.fromEmail
  if (!isInternalEmail(sender)) throw new Error('SENDER_DOMAIN_REJECTED')
  try {
    const url = new URL(env.appUrl)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error()
  } catch {
    throw new Error('APP_URL is not configured with a valid HTTP(S) URL')
  }
  await smtpTransport().sendMail({
    from: { name: env.smtp.fromName, address: sender }, to: recipients,
    ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}),
    subject: input.subject, html: input.html, text: input.text,
  })
}

type Event = 'submitted' | 'approved' | 'rejected'
type NotificationRow = RowDataPacket & {
  id: number; request_id: number; recipient_user_id: number
  recipient_email: string; email_notifications_enabled: number | null
  email_status: 'pending' | 'sent' | 'failed' | 'skipped'
  approval_stage: ApprovalStage | null
  event: Event; kind: string; request_no: string; submitter_name: string
  submitted_at: string; status: string; reason: string | null; rejection_note: string | null
}

function safeLogError(error: unknown): string {
  if (error instanceof Error && error.message === 'RECIPIENT_DOMAIN_REJECTED') return 'Recipient domain rejected; only @boswell.co.th is allowed'
  if (error instanceof Error && error.message === 'SENDER_DOMAIN_REJECTED') return 'Sender domain rejected; only @boswell.co.th is allowed'
  if (error instanceof Error && error.message.startsWith('APP_URL')) return 'APP_URL must be configured with an HTTP(S) URL'
  if (error instanceof Error) {
    const code = (error as Error & { code?: unknown }).code
    const safeCode = typeof code === 'string' && /^[A-Z0-9_-]{1,32}$/.test(code) ? ` (${code})` : ''
    return `${error.name}${safeCode}: email delivery failed`.slice(0, 240)
  }
  return 'Email delivery failed'
}

export async function deliverEmployeeRequestEmail(notificationId: number): Promise<void> {
  const [rows] = await db.query<NotificationRow[]>(
    `SELECT n.id, n.request_id, n.recipient_user_id, n.event, n.email_status, n.approval_stage, u.email AS recipient_email,
            cu.email_notifications_enabled, r.kind, r.request_no,
            COALESCE(NULLIF(u_submit.name, ''), CONCAT_WS(' ', u_submit.first_name, u_submit.last_name)) AS submitter_name,
            DATE_FORMAT(r.submitted_at, '%Y-%m-%d %H:%i') AS submitted_at,
            r.status, r.reason, r.rejection_note
       FROM employee_request_notifications n
       JOIN users u ON u.id = n.recipient_user_id
       LEFT JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = r.company_id
       JOIN employee_requests r ON r.id = n.request_id
       JOIN users u_submit ON u_submit.id = r.employee_user_id
      WHERE n.id = ? LIMIT 1`, [notificationId],
  )
  const row = rows[0]
  if (!row || row.email_status !== 'pending') return
  if (!['submitted', 'approved', 'rejected'].includes(row.event)) {
    await db.execute("UPDATE employee_request_notifications SET email_status = 'skipped' WHERE id = ? AND email_status = 'pending'", [notificationId])
    return
  }
  if (row.email_notifications_enabled === 0) {
    await db.execute("UPDATE employee_request_notifications SET email_status = 'skipped' WHERE id = ? AND email_status = 'pending'", [notificationId])
    return
  }
  const event = row.event
  const appUrl = env.appUrl
  if (event === 'submitted' && row.approval_stage) {
    const expectedStatus = { manager: 'pending_mgr', executive: 'pending_exec', hr: 'pending_hr' }[row.approval_stage]
    if (row.status !== expectedStatus) {
      await db.execute("UPDATE employee_request_notifications SET email_status = 'skipped' WHERE id = ? AND email_status = 'pending'", [notificationId])
      return
    }
  }
  await db.execute("UPDATE employee_request_notifications SET email_attempts = email_attempts + 1 WHERE id = ? AND email_status = 'pending'", [notificationId])
  try {
    const approvalLinks = event === 'submitted' && row.approval_stage
      ? await createEmailApprovalLinks({
          requestId: Number(row.request_id), approverUserId: Number(row.recipient_user_id), stage: row.approval_stage,
        })
      : undefined
    const message = documentEmail(event, {
      kind: row.kind, requestNo: row.request_no, submitterName: row.submitter_name,
      submittedAt: row.submitted_at, status: row.status,
      details: row.reason ?? undefined,
      rejectionReason: event === 'rejected' ? row.rejection_note ?? undefined : undefined,
      appUrl, approvalLinks,
    })
    await sendInternalEmail({ to: [row.recipient_email], ...message })
    await db.execute("UPDATE employee_request_notifications SET email_status = 'sent', email_sent_at = CURRENT_TIMESTAMP, email_error = NULL WHERE id = ?", [notificationId])
  } catch (error) {
    await db.execute("UPDATE employee_request_notifications SET email_status = 'failed', email_error = ? WHERE id = ?", [safeLogError(error), notificationId])
    console.error(`Email notification ${notificationId} failed: ${safeLogError(error)}`)
  }
}

export async function sendTestEmail(to: string): Promise<void> {
  if (!isInternalEmail(to)) throw new Error('Test recipient must use @boswell.co.th')
  const message = documentEmail('submitted', {
    kind: 'leave', requestNo: 'SMTP-TEST', submitterName: 'Boswell DMS',
    submittedAt: new Date().toISOString(), status: 'ทดสอบระบบอีเมล',
    details: 'อีเมลทดสอบการเชื่อมต่อ SMTP', appUrl: env.appUrl,
  })
  await sendInternalEmail({ to: [to], ...message })
}

export async function retryFailedEmployeeRequestEmails(limit = 100): Promise<number> {
  const boundedLimit = Math.max(1, Math.min(500, Math.floor(limit)))
  const [rows] = await db.query<(RowDataPacket & { id: number })[]>(
    `SELECT id FROM employee_request_notifications WHERE email_status = 'failed'
      ORDER BY created_at ASC LIMIT ?`, [boundedLimit],
  )
  let processed = 0
  for (const row of rows) {
    const [result] = await db.execute(
      `UPDATE employee_request_notifications SET email_status = 'pending', email_error = NULL
        WHERE id = ? AND email_status = 'failed'`, [row.id],
    )
    if ('affectedRows' in result && result.affectedRows === 1) {
      processed += 1
      await deliverEmployeeRequestEmail(Number(row.id))
    }
  }
  return processed
}
