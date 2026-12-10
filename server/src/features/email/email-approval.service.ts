import { createHash, randomBytes } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { db } from '../../config/database.js'
import { env } from '../../config/env.js'
import * as authRepository from '../auth/repositories/auth.repository.js'
import type { AuthenticatedUser } from '../auth/services/auth.service.js'
import { canActAtStage } from '../employee requests/services/approval-workflow.service.js'

export type ApprovalStage = 'manager' | 'executive' | 'hr'
export type ApprovalAction = 'approve' | 'reject'
export type EmailApprovalLinks = { approve: string; reject: string }

export type ApprovalTokenSnapshot = {
  stage: ApprovalStage
  action: ApprovalAction
  expiresAt: Date | string
  usedAt: Date | string | null
  revokedAt: Date | string | null
}

export function hashEmailApprovalToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function tokenStateIsUsable(token: ApprovalTokenSnapshot, now = Date.now()): boolean {
  const expiry = token.expiresAt instanceof Date ? token.expiresAt.getTime() : new Date(token.expiresAt).getTime()
  return Number.isFinite(expiry) && expiry > now && token.usedAt === null && token.revokedAt === null
}

export function stageMatchesRequest(stage: ApprovalStage, status: string): boolean {
  return (stage === 'manager' && status === 'pending_mgr')
    || (stage === 'executive' && status === 'pending_exec')
    || (stage === 'hr' && status === 'pending_hr')
}

function actorCanApproveCurrentStage(row: ApprovalPreviewRow): boolean {
  const departmentMatches = row.department_id !== null
    && Number(row.department_id) === Number(row.request_department_id)
  return canActAtStage(row.stage, {
    userId: Number(row.approver_user_id),
    roleName: row.role_name,
    isHrMember: String(row.department_name ?? '').trim().toLowerCase() === 'hr div.',
    managesRequestDepartment: row.role_name === 'manager' && departmentMatches,
  }, {
    managerUserId: row.manager_user_id === null ? null : Number(row.manager_user_id),
    hasOtherHrApprovers: Number(row.hr_approver_count) > 0,
  })
}

export function tokenScopeMatches(
  token: { request_id: number; approver_user_id: number; stage: ApprovalStage; action: ApprovalAction },
  expected: { requestId: number; approverUserId: number; stage: ApprovalStage; action: ApprovalAction },
): boolean {
  return token.request_id === expected.requestId && token.approver_user_id === expected.approverUserId
    && token.stage === expected.stage && token.action === expected.action
}

function tokenLink(baseUrl: URL, token: string, action: ApprovalAction): string {
  const url = new URL(baseUrl.toString())
  // Fragment tokens are not sent in HTTP requests, access logs, or referrer headers.
  url.hash = `email-approval/${token}?action=${action}`
  return url.toString()
}

const EMAIL_APPROVAL_TOKEN_TX_RETRIES = 3

function isRetryableTransactionError(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error
    ? (error as { code?: unknown }).code
    : undefined
  return code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT'
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export async function createEmailApprovalLinks(input: {
  requestId: number; approverUserId: number; stage: ApprovalStage
}): Promise<EmailApprovalLinks> {
  const baseUrl = new URL(env.appUrl)
  const rawTokens = { approve: randomBytes(32).toString('base64url'), reject: randomBytes(32).toString('base64url') }
  const links = { approve: tokenLink(baseUrl, rawTokens.approve, 'approve'), reject: tokenLink(baseUrl, rawTokens.reject, 'reject') }

  for (let attempt = 0; attempt < EMAIL_APPROVAL_TOKEN_TX_RETRIES; attempt += 1) {
    const conn = await db.getConnection()
    let retry = false
    try {
      await conn.beginTransaction()
      await conn.execute(
        `UPDATE employee_request_email_approval_tokens
            SET revoked_at = CURRENT_TIMESTAMP
          WHERE request_id = ? AND approver_user_id = ? AND stage = ?
            AND used_at IS NULL AND revoked_at IS NULL`,
        [input.requestId, input.approverUserId, input.stage],
      )
      for (const action of ['approve', 'reject'] as const) {
        await conn.execute(
          `INSERT INTO employee_request_email_approval_tokens
            (token_hash, request_id, approver_user_id, stage, action, expires_at)
           VALUES (?, ?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))`,
          [hashEmailApprovalToken(rawTokens[action]), input.requestId, input.approverUserId, input.stage, action],
        )
      }
      await conn.commit()
      return links
    } catch (error) {
      try { await conn.rollback() } catch { /* the server may already have rolled back the transaction */ }
      if (!isRetryableTransactionError(error) || attempt === EMAIL_APPROVAL_TOKEN_TX_RETRIES - 1) throw error
      retry = true
    } finally {
      conn.release()
    }

    if (retry) await wait(50 * (attempt + 1))
  }

  throw new Error('EMAIL_APPROVAL_TOKEN_TRANSACTION_FAILED')
}

type ApprovalPreviewRow = RowDataPacket & {
  id: number; request_id: number; approver_user_id: number; stage: ApprovalStage; action: ApprovalAction
  expires_at: Date; used_at: Date | null; revoked_at: Date | null; company_id: number
  request_department_id: number | null; manager_user_id: number | null; employee_user_id: number; hr_approver_count: number
  request_no: string; kind: string; status: string; submitted_at: Date | string; reason: string | null
  submitter_name: string; user_email: string; user_name: string; role_id: number; role_name: string
  user_company_id: number
  user_active: number; role_active: number; department_id: number | null; department_name: string | null
  company_active: number
}

export type EmailApprovalContext = {
  tokenHash: string
  action: ApprovalAction
  requestId: number
  companyId: number
  actor: AuthenticatedUser
  preview: {
    requestNo: string; kind: string; status: string; submittedAt: string
    submitterName: string; reason: string | null; stage: ApprovalStage
  }
}

export async function inspectEmailApprovalToken(token: string, action: ApprovalAction): Promise<EmailApprovalContext | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const tokenHash = hashEmailApprovalToken(token)
  const [rows] = await db.query<ApprovalPreviewRow[]>(
    `SELECT t.id, t.request_id, t.approver_user_id, t.stage, t.action, t.expires_at, t.used_at, t.revoked_at,
            r.company_id, r.request_no, r.kind, r.status, r.manager_user_id,
            r.department_id AS request_department_id, r.employee_user_id,
            (SELECT COUNT(*) FROM users hr_user
               JOIN company_users hr_cu
                 ON hr_cu.user_id = hr_user.id
                AND hr_cu.membership_status = 'active'
               JOIN departments hr_department
                 ON hr_department.id = hr_cu.department_id AND hr_department.company_id = hr_cu.company_id
              WHERE hr_user.is_active = 1 AND hr_user.deleted_at IS NULL
                AND hr_cu.company_id = r.company_id
                AND LOWER(TRIM(hr_department.name)) = 'hr div.' AND hr_department.deleted_at IS NULL
                AND hr_user.id <> r.employee_user_id) AS hr_approver_count,
            DATE_FORMAT(r.submitted_at, '%Y-%m-%d %H:%i') AS submitted_at, r.reason,
            COALESCE(NULLIF(submitter.name, ''), CONCAT_WS(' ', submitter.first_name, submitter.last_name)) AS submitter_name,
            approver.email AS user_email, approver.name AS user_name, approver.role_id, approver.company_id AS user_company_id,
            role.name AS role_name, approver.is_active AS user_active, role.is_active AS role_active,
            approver.department_id, department.name AS department_name, company.is_active AS company_active
       FROM employee_request_email_approval_tokens t
       JOIN employee_requests r ON r.id = t.request_id
       JOIN users approver ON approver.id = t.approver_user_id
       JOIN roles role ON role.id = approver.role_id AND role.deleted_at IS NULL
       JOIN companies company ON company.id = r.company_id AND company.deleted_at IS NULL
       LEFT JOIN departments department ON department.id = approver.department_id AND department.deleted_at IS NULL
       JOIN users submitter ON submitter.id = r.employee_user_id
      WHERE t.token_hash = ? AND t.action = ? LIMIT 1`, [tokenHash, action],
  )
  const row = rows[0]
  if (!row || !tokenStateIsUsable({
    stage: row.stage, action: row.action, expiresAt: row.expires_at, usedAt: row.used_at, revokedAt: row.revoked_at,
  }) || !row.user_active || !row.role_active || !row.company_active
    || Number(row.user_company_id) !== Number(row.company_id)
    || !/^[^\s@]+@boswell\.co\.th$/i.test(row.user_email)
    || !stageMatchesRequest(row.stage, row.status) || !actorCanApproveCurrentStage(row)) return null
  const isSystemAdmin = await authRepository.isSystemAdmin(row.approver_user_id)
  const membership = await authRepository.findCompanyMembership(row.approver_user_id, row.company_id)
  const assignment = membership || isSystemAdmin
    ? null
    : await authRepository.findActiveCrossCompanyAccess(row.approver_user_id, row.company_id)
  if (!membership && !isSystemAdmin && !assignment) return null
  const [permissions, departmentModules, enabledCompanyModules, memberships, assignedCompanies] = await Promise.all([
    membership
      ? authRepository.findCompanyPermissions(Number(membership.companyUserId))
      : assignment
        ? Promise.resolve(assignment.permissions)
        : authRepository.findEffectivePermissionsByUserId(row.role_id, row.approver_user_id),
    membership
      ? authRepository.findCompanyModuleNames(Number(membership.companyUserId), membership.departmentId)
      : assignment
        ? Promise.resolve(assignment.modules)
        : authRepository.findEffectiveModuleNames(row.department_id, row.approver_user_id),
    authRepository.findEnabledCompanyModuleNames(row.company_id),
    authRepository.findCompanyMemberships(row.approver_user_id),
    isSystemAdmin
      ? authRepository.findAllActiveCompanies()
      : authRepository.findAssignedCompanies(row.approver_user_id),
  ])
  if (!permissions.some((permission) => permission.name === 'พิจารณาเอกสาร')
    || !departmentModules.some((module) => module === 'documents' || module.startsWith('documents_') || module === 'report')) return null
  const companyRows = await db.query<(RowDataPacket & { id: number; name: string; logo_url: string | null })[]>(
    'SELECT id, name, logo_url FROM companies WHERE id = ? LIMIT 1', [row.company_id],
  )
  const company = companyRows[0][0]
  if (!company) return null
  const availableCompanies = isSystemAdmin
    ? assignedCompanies.map((item) => ({ id: Number(item.id), name: item.name, logoUrl: item.logoUrl }))
    : [
      ...memberships.map((item) => ({ id: Number(item.companyId), name: item.companyName, logoUrl: item.companyLogoUrl })),
      ...assignedCompanies
        .filter((item) => !memberships.some((membershipItem) => Number(membershipItem.companyId) === Number(item.id)))
        .map((item) => ({ id: Number(item.id), name: item.name, logoUrl: item.logoUrl })),
    ]
  const actor: AuthenticatedUser = {
    id: Number(row.approver_user_id), email: row.user_email, name: row.user_name,
    isSystemAdmin,
    companyUserId: membership ? Number(membership.companyUserId) : null,
    companyContextType: membership ? 'membership' : isSystemAdmin ? 'system' : 'assignment',
    availableCompanies,
    avatarUrl: null,
    company: { id: Number(company.id), name: company.name, logoUrl: company.logo_url },
    department: membership?.departmentName ?? row.department_name, departmentModules, enabledCompanyModules,
    role: { id: Number(row.role_id), name: row.role_name }, permissions,
  }
  return {
    tokenHash, action, requestId: Number(row.request_id), companyId: Number(row.company_id), actor,
    preview: {
      requestNo: row.request_no, kind: row.kind, status: row.status,
      submittedAt: String(row.submitted_at), submitterName: row.submitter_name,
      reason: row.reason, stage: row.stage,
    },
  }
}

export async function lockAndConsumeEmailApprovalToken(
  conn: PoolConnection,
  input: { tokenHash: string; requestId: number; approverUserId: number; stage: ApprovalStage; action: ApprovalAction },
): Promise<void> {
  const [rows] = await conn.query<(RowDataPacket & ApprovalTokenSnapshot & { id: number; request_id: number; approver_user_id: number })[]>(
    `SELECT id, request_id, approver_user_id, stage, action, expires_at AS expiresAt, used_at AS usedAt, revoked_at AS revokedAt
       FROM employee_request_email_approval_tokens WHERE token_hash = ? FOR UPDATE`, [input.tokenHash],
  )
  const token = rows[0]
  if (!token || !tokenScopeMatches(token, input) || !tokenStateIsUsable(token)) {
    throw new Error('EMAIL_APPROVAL_TOKEN_INVALID')
  }
  const [result] = await conn.execute(
    `UPDATE employee_request_email_approval_tokens SET used_at = CURRENT_TIMESTAMP
      WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP`, [token.id],
  )
  if (!('affectedRows' in result) || result.affectedRows !== 1) throw new Error('EMAIL_APPROVAL_TOKEN_INVALID')
}
