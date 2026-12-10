import { db } from '../../../../config/database.js'
import { httpError } from '../../../../middleware/errors.js'
import type { RowDataPacket } from 'mysql2/promise'

export interface MembershipRow extends RowDataPacket {
  id: number
  companyId: number
  company: string
  status: 'active' | 'suspended' | 'ended'
  departmentId: number | null
  department: string | null
  employeeCode: string | null
  employmentStartDate: string | null
  employmentEndDate: string | null
  roleNames: string | null
}

export async function findForUser(userId: number | string): Promise<MembershipRow[]> {
  const [rows] = await db.execute<MembershipRow[]>(
    `SELECT cu.id, cu.company_id AS companyId, c.name AS company,
            cu.membership_status AS status, cu.department_id AS departmentId,
            d.name AS department, cu.employee_code AS employeeCode,
            DATE_FORMAT(cu.employment_start_date, '%Y-%m-%d') AS employmentStartDate,
            DATE_FORMAT(cu.employment_end_date, '%Y-%m-%d') AS employmentEndDate,
            GROUP_CONCAT(DISTINCT cr.name ORDER BY cr.name SEPARATOR ',') AS roleNames
       FROM company_users cu JOIN companies c ON c.id = cu.company_id
       LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
       LEFT JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
       LEFT JOIN company_roles cr ON cr.id = cur.company_role_id AND cr.company_id = cu.company_id
      WHERE cu.user_id = ?
      GROUP BY cu.id, cu.company_id, c.name, cu.membership_status,
               cu.department_id, d.name, cu.employee_code,
               cu.employment_start_date, cu.employment_end_date
      ORDER BY c.name, c.id`, [userId]);
  return rows
}

export async function add(userId: number | string, input: {
  companyId: number; role: string; departmentId?: number | null; employeeCode?: string | null;
  employmentStartDate?: string | null;
}) {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [users] = await connection.execute<RowDataPacket[]>(
      `SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`, [userId])
    if (!users[0]) throw httpError(404, 'User not found')
    const [companies] = await connection.execute<RowDataPacket[]>(
      `SELECT id FROM companies WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1`, [input.companyId])
    if (!companies[0]) throw httpError(400, 'Invalid company')
    if (input.departmentId != null) {
      const [departments] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM departments WHERE id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`, [input.departmentId, input.companyId])
      if (!departments[0]) throw httpError(400, 'Invalid department')
    }
    const roleName = input.role.trim()
    if (!roleName || roleName.toLowerCase() === 'admin') throw httpError(400, 'System Admin is assigned separately')
    const [roles] = await connection.execute<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM company_roles WHERE company_id = ? AND name = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1`, [input.companyId, roleName])
    if (!roles[0]) throw httpError(400, 'Invalid company role')
    await connection.execute(
      `INSERT INTO company_users (company_id, user_id, membership_status, department_id,
         employee_code, employment_start_date)
       VALUES (?, ?, 'active', ?, ?, ?)
       ON DUPLICATE KEY UPDATE membership_status = 'active', ended_at = NULL,
         department_id = VALUES(department_id), employee_code = VALUES(employee_code),
         employment_start_date = VALUES(employment_start_date)`,
      [input.companyId, userId, input.departmentId ?? null, input.employeeCode ?? null, input.employmentStartDate ?? null])
    const [memberships] = await connection.execute<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM company_users WHERE company_id = ? AND user_id = ? LIMIT 1`, [input.companyId, userId])
    const membershipId = Number(memberships[0]?.id)
    await connection.execute(`DELETE FROM company_user_roles WHERE company_user_id = ? AND company_id = ?`, [membershipId, input.companyId])
    await connection.execute(
      `INSERT INTO company_user_roles (company_id, company_user_id, company_role_id) VALUES (?, ?, ?)`,
      [input.companyId, membershipId, roles[0].id])
    await connection.commit()
    return membershipId
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function patch(userId: number | string, membershipId: number, input: {
  role?: string; departmentId?: number | null; employeeCode?: string | null;
  employmentStartDate?: string | null; employmentEndDate?: string | null;
  status?: 'active' | 'suspended' | 'ended';
}, allowedCompanyId: number) {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute<(RowDataPacket & { id: number; companyId: number })[]>(
      `SELECT id, company_id AS companyId FROM company_users
        WHERE id = ? AND user_id = ? AND company_id = ? LIMIT 1 FOR UPDATE`, [membershipId, userId, allowedCompanyId])
    const membership = rows[0]
    if (!membership) throw httpError(404, 'Membership not found')
    if (input.departmentId != null) {
      const [departments] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM departments WHERE id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`, [input.departmentId, membership.companyId])
      if (!departments[0]) throw httpError(400, 'Invalid department')
    }
    const columns: Record<string, string> = {
      departmentId: 'department_id', employeeCode: 'employee_code',
      employmentStartDate: 'employment_start_date', employmentEndDate: 'employment_end_date', status: 'membership_status',
    }
    const sets: string[] = []
    const values: Array<number | string | null> = []
    for (const [field, column] of Object.entries(columns)) {
      if (!Object.hasOwn(input, field)) continue
      sets.push(`${column} = ?`)
      const value = (input as Record<string, unknown>)[field]
      values.push(value == null ? null : value as number | string)
    }
    if (Object.hasOwn(input, 'status')) {
      sets.push('ended_at = ?')
      values.push(input.status === 'ended' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null)
    }
    if (sets.length) await connection.execute(
      `UPDATE company_users SET ${sets.join(', ')} WHERE id = ? AND company_id = ?`, [...values, membershipId, membership.companyId])
    if (input.status && input.status !== 'active') {
      await connection.execute(`UPDATE approval_assignments SET is_active = 0 WHERE user_id = ? AND company_id = ?`, [userId, membership.companyId])
    }
    if (input.role !== undefined) {
      const roleName = input.role.trim()
      if (roleName.toLowerCase() === 'admin') throw httpError(400, 'System Admin is assigned separately')
      const [roles] = await connection.execute<(RowDataPacket & { id: number })[]>(
        `SELECT id FROM company_roles WHERE company_id = ? AND name = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1`, [membership.companyId, roleName])
      if (!roles[0]) throw httpError(400, 'Invalid company role')
      await connection.execute(`DELETE FROM company_user_roles WHERE company_user_id = ? AND company_id = ?`, [membershipId, membership.companyId])
      await connection.execute(
        `INSERT INTO company_user_roles (company_id, company_user_id, company_role_id) VALUES (?, ?, ?)`,
        [membership.companyId, membershipId, roles[0].id])
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function endForCompany(userId: number | string, companyId: number) {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM company_users WHERE user_id = ? AND company_id = ? LIMIT 1 FOR UPDATE`, [userId, companyId])
    const membershipId = Number(rows[0]?.id)
    if (!membershipId) throw httpError(404, 'Membership not found')
    await connection.execute(
      `UPDATE company_users SET membership_status = 'ended', ended_at = CURRENT_TIMESTAMP,
         employment_end_date = COALESCE(employment_end_date, CURRENT_DATE)
       WHERE id = ? AND company_id = ?`, [membershipId, companyId])
    await connection.execute(
      `UPDATE approval_assignments SET is_active = 0 WHERE user_id = ? AND company_id = ?`, [userId, companyId])
    await connection.commit()
    return membershipId
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function findApprovalAssignmentsForUser(userId: number | string) {
  const [rows] = await db.execute<(RowDataPacket & {
    id: number; companyId: number; company: string; moduleId: number; module: string;
    stage: string; documentKind: string; departmentId: number | null; department: string | null;
    isActive: number; effectiveFrom: string | null; effectiveTo: string | null;
  })[]>(
    `SELECT aa.id, aa.company_id AS companyId, c.name AS company, aa.module_id AS moduleId,
            pm.name AS module, aa.approval_stage AS stage, aa.document_kind AS documentKind,
            aa.department_id AS departmentId, d.name AS department, aa.is_active AS isActive,
            DATE_FORMAT(aa.effective_from, '%Y-%m-%d') AS effectiveFrom,
            DATE_FORMAT(aa.effective_to, '%Y-%m-%d') AS effectiveTo
       FROM approval_assignments aa JOIN companies c ON c.id = aa.company_id
       JOIN permission_modules pm ON pm.id = aa.module_id
       LEFT JOIN departments d ON d.id = aa.department_id AND d.company_id = aa.company_id
      WHERE aa.user_id = ? ORDER BY c.name, pm.sort_order, aa.approval_stage`, [userId])
  return rows
}
