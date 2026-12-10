import { db } from "../../../../config/database.js";
import { httpError } from "../../../../middleware/errors.js";
import { avatarUrlOf } from "../middleware/avatar-upload.middleware.js";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

export interface UserRow extends RowDataPacket {
  id: number;
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  companyId: number;
  company: string;
  companyLogoUrl: string | null;
  role: string;
  department: string | null;
  phone: string | null;
  avatarPath: string | null;
  employeeCode: string | null;
  employmentStartDate: string | null;
  appointedDate: string | null;
  sickLeaveDays: number | null;
  personalLeaveDays: number | null;
  vacationLeaveDays: number | null;
  otherLeaveDays: number | null;
  emailNotificationsEnabled: boolean | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserWriteInput {
  email?: string;
  passwordHash?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  companyId?: number;
  role?: string;
  department?: string | null;
  phone?: string | null;
  avatarPath?: string | null;
  isActive?: boolean;
  employeeCode?: string | null;
  employmentStartDate?: string | null;
  appointedDate?: string | null;
  sickLeaveDays?: number | null;
  personalLeaveDays?: number | null;
  vacationLeaveDays?: number | null;
  otherLeaveDays?: number | null;
  emailNotificationsEnabled?: boolean | null;
}

interface CreateUserInput extends Required<Omit<UserWriteInput, "department" | "phone" | "avatarPath" | "passwordHash" | "employeeCode" | "employmentStartDate" | "appointedDate" | "sickLeaveDays" | "personalLeaveDays" | "vacationLeaveDays" | "otherLeaveDays" | "emailNotificationsEnabled">> {
  department: string | null;
  phone: string | null;
  avatarPath?: string | null;
  passwordHash: string;
  employeeCode?: string | null;
  employmentStartDate?: string | null;
  appointedDate?: string | null;
  sickLeaveDays?: number | null;
  personalLeaveDays?: number | null;
  vacationLeaveDays?: number | null;
  otherLeaveDays?: number | null;
  emailNotificationsEnabled?: boolean | null;
}

interface FindUsersOptions {
  search?: string;
  status?: "all" | "active" | "inactive";
  role?: string;
  companyId?: number;
  departmentId?: number;
  limit?: number;
  offset?: number;
}

const selectFields = `
  users.id, users.email, users.name, users.first_name AS firstName, users.last_name AS lastName,
  users.company_id AS companyId, companies.name AS company, companies.logo_url AS companyLogoUrl,
  roles.name AS role, departments.name AS department, users.phone, users.avatar_path AS avatarPath,
  employees.employee_code AS employeeCode,
  DATE_FORMAT(employees.employment_start_date, '%Y-%m-%d') AS employmentStartDate,
  DATE_FORMAT(employees.appointed_date, '%Y-%m-%d') AS appointedDate,
  employees.sick_leave_days AS sickLeaveDays, employees.personal_leave_days AS personalLeaveDays,
  employees.vacation_leave_days AS vacationLeaveDays, employees.other_leave_days AS otherLeaveDays,
  employees.email_notifications_enabled AS emailNotificationsEnabled,
  users.is_active AS isActive,
  users.created_at AS createdAt, users.updated_at AS updatedAt
`;

const joins = `
  FROM users
  INNER JOIN roles ON roles.id = users.role_id
  LEFT JOIN departments ON departments.id = users.department_id
  INNER JOIN companies ON companies.id = users.company_id
  LEFT JOIN employees ON employees.user_id = users.id
`;

async function resolveRoleId(name: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: number })[]>(
    "SELECT id FROM roles WHERE name = ? AND deleted_at IS NULL LIMIT 1",
    [name],
  );
  if (!rows[0]) throw httpError(400, "Invalid role");
  return rows[0].id;
}

async function resolveDepartmentId(name: string | null, companyId: number) {
  if (!name) return null;
  const [rows] = await db.execute<(RowDataPacket & { id: number })[]>(
    // ไม่บังคับ is_active เพื่อให้ยังอ้างอิงแผนกเดิมที่ถูกปิดใช้งานได้ (เช่นตอนแก้ไขพนักงานที่ยังสังกัดแผนกนั้น)
    "SELECT id FROM departments WHERE company_id = ? AND name = ? AND deleted_at IS NULL LIMIT 1",
    [companyId, name],
  );
  if (!rows[0]) throw httpError(400, "Invalid department");
  return rows[0].id;
}

async function resolveCompanyId(id: number) {
  const [rows] = await db.execute<(RowDataPacket & { id: number })[]>(
    'SELECT id FROM companies WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1', [id],
  )
  if (!rows[0]) throw httpError(400, 'Invalid company')
  return rows[0].id
}

// แปลง avatar_path ใน DB เป็น avatarUrl สำหรับส่งให้ frontend (และไม่ส่ง path จริงออกไป)
function withAvatarUrl<T extends { avatarPath?: string | null; avatarUrl?: string | null }>(row: T): T {
  if (!row) return row;
  const { avatarPath, ...rest } = row;
  return { ...rest, avatarUrl: avatarUrlOf(avatarPath) } as T;
}

export async function findAll({
  search = "",
  status = "all",
  role = "",
  companyId,
  departmentId,
  limit = 20,
  offset = 0,
}: FindUsersOptions = {}) {
  const conditions = ["users.deleted_at IS NULL"];
  const values: Array<string | number> = [];
  if (search) {
    conditions.push("(users.email LIKE ? OR users.name LIKE ? OR departments.name LIKE ? OR companies.name LIKE ? OR employees.employee_code LIKE ?)");
    values.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (status === "active") conditions.push("users.is_active = 1");
  if (status === "inactive") conditions.push("users.is_active = 0");
  if (role) {
    conditions.push("roles.name = ?");
    values.push(role);
  }
  if (companyId) {
    conditions.push("users.company_id = ?");
    values.push(companyId);
  }
  if (departmentId) {
    conditions.push("users.department_id = ?");
    values.push(departmentId);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const [countRows] = await db.query<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total ${joins} ${where}`,
    values,
  );
  const [rows] = await db.query<UserRow[]>(
    `SELECT ${selectFields} ${joins} ${where} ORDER BY users.created_at DESC, users.id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset],
  );
  return { rows: rows.map(withAvatarUrl), total: countRows[0]?.total ?? 0 };
}

export async function findAllForCompany(companyId: number, {
  search = '', status = 'all', role = '', departmentId, limit = 20, offset = 0,
}: FindUsersOptions = {}) {
  const where = ['users.deleted_at IS NULL', 'cu.company_id = ?'];
  const values: Array<string | number> = [companyId];
  if (search) {
    where.push('(users.email LIKE ? OR users.name LIKE ? OR d.name LIKE ? OR c.name LIKE ? OR cu.employee_code LIKE ?)');
    values.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (status === 'active') where.push(`cu.membership_status = 'active' AND users.is_active = 1`);
  if (status === 'inactive') where.push(`(cu.membership_status <> 'active' OR users.is_active = 0)`);
  if (role) { where.push('cr.name = ?'); values.push(role); }
  if (departmentId) { where.push('cu.department_id = ?'); values.push(departmentId); }
  const joins = `FROM company_users cu JOIN users ON users.id = cu.user_id
    JOIN companies c ON c.id = cu.company_id
    LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
    LEFT JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
    LEFT JOIN company_roles cr ON cr.id = cur.company_role_id AND cr.company_id = cu.company_id`;
  const filter = `WHERE ${where.join(' AND ')}`;
  const [countRows] = await db.query<(RowDataPacket & { total: number })[]>(`SELECT COUNT(DISTINCT users.id) AS total ${joins} ${filter}`, values);
  const [rows] = await db.query<UserRow[]>(
    `SELECT users.id, users.email, users.name, users.first_name AS firstName, users.last_name AS lastName,
            cu.company_id AS companyId, c.name AS company, c.logo_url AS companyLogoUrl,
            COALESCE(cr.name, '') AS role, d.name AS department, users.phone,
            users.avatar_path AS avatarPath, cu.employee_code AS employeeCode,
            DATE_FORMAT(cu.employment_start_date, '%Y-%m-%d') AS employmentStartDate,
            DATE_FORMAT(cu.appointed_date, '%Y-%m-%d') AS appointedDate,
            cu.sick_leave_days AS sickLeaveDays, cu.personal_leave_days AS personalLeaveDays,
            cu.vacation_leave_days AS vacationLeaveDays, cu.other_leave_days AS otherLeaveDays,
            cu.email_notifications_enabled AS emailNotificationsEnabled,
            (users.is_active AND cu.membership_status = 'active') AS isActive,
            users.created_at AS createdAt, users.updated_at AS updatedAt
       ${joins} ${filter} GROUP BY users.id, users.email, users.name, users.first_name, users.last_name,
         cu.company_id, c.name, c.logo_url, cr.name, d.name, users.phone, users.avatar_path,
         cu.employee_code, cu.employment_start_date, cu.appointed_date, cu.sick_leave_days,
         cu.personal_leave_days, cu.vacation_leave_days, cu.other_leave_days,
         cu.email_notifications_enabled, users.is_active, cu.membership_status, users.created_at, users.updated_at
       ORDER BY users.created_at DESC, users.id DESC LIMIT ? OFFSET ?`, [...values, limit, offset]);
  return { rows: rows.map(withAvatarUrl), total: Number(countRows[0]?.total ?? 0) };
}

export async function findActiveRolesForCompany(companyId: number) {
  const [rows] = await db.execute<Array<RowDataPacket & { id: number; name: string; isActive: boolean }>>(
    `SELECT id, name, is_active AS isActive FROM company_roles
      WHERE company_id = ? AND is_active = 1 AND deleted_at IS NULL ORDER BY name, id`, [companyId]);
  return rows;
}

export async function findAvailableForCompany(companyId: number, search: string, limit = 20) {
  const term = `%${search.trim()}%`;
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const [rows] = await db.execute<(RowDataPacket & { id: number; name: string; email: string })[]>(
    `SELECT u.id, u.name, u.email FROM users u
      WHERE u.deleted_at IS NULL AND u.is_active = 1
        AND NOT EXISTS (SELECT 1 FROM company_users cu WHERE cu.user_id = u.id AND cu.company_id = ?)
        AND (u.email LIKE ? OR u.name LIKE ?)
      ORDER BY u.name, u.id LIMIT ${safeLimit}`, [companyId, term, term]);
  return rows;
}

export async function findSystemAdminDirectory(search: string, limit = 50) {
  const term = `%${search.trim()}%`;
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const [rows] = await db.execute<(RowDataPacket & { id: number; name: string; email: string; isSystemAdmin: number })[]>(
    `SELECT u.id, u.name, u.email,
            EXISTS (SELECT 1 FROM system_user_roles sur WHERE sur.user_id = u.id AND sur.role_key = 'system_admin') AS isSystemAdmin
       FROM users u
      WHERE u.deleted_at IS NULL AND u.is_active = 1 AND (u.name LIKE ? OR u.email LIKE ?)
      ORDER BY isSystemAdmin DESC, u.name, u.id LIMIT ${safeLimit}`,
    [term, term]);
  return rows.map((row) => ({ ...row, id: Number(row.id), isSystemAdmin: Boolean(Number(row.isSystemAdmin)) }));
}

export async function setSystemAdmin(userId: number | string, isSystemAdmin: boolean) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute<RowDataPacket[]>(
      `SELECT id FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE`, [userId]);
    if (!users[0]) throw httpError(404, 'Active user not found');
    if (isSystemAdmin) {
      await connection.execute(
        `INSERT IGNORE INTO system_user_roles (user_id, role_key) VALUES (?, 'system_admin')`, [userId]);
    } else {
      const [memberships] = await connection.execute<(RowDataPacket & { total: number })[]>(
        `SELECT COUNT(*) AS total FROM company_users WHERE user_id = ? AND membership_status = 'active'`, [userId]);
      if (Number(memberships[0]?.total ?? 0) === 0) {
        throw httpError(409, 'Add an active company membership before removing System Admin');
      }
      await connection.execute<RowDataPacket[]>(
        `SELECT user_id FROM system_user_roles WHERE role_key = 'system_admin' FOR UPDATE`);
      const [counts] = await connection.execute<(RowDataPacket & { total: number })[]>(
        `SELECT COUNT(*) AS total FROM system_user_roles sur
           JOIN users u ON u.id = sur.user_id
          WHERE sur.role_key = 'system_admin' AND u.is_active = 1 AND u.deleted_at IS NULL`);
      if (Number(counts[0]?.total ?? 0) <= 1) throw httpError(409, 'At least one active System Admin is required');
      await connection.execute(
        `DELETE FROM system_user_roles WHERE user_id = ? AND role_key = 'system_admin'`, [userId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function findByIdForCompany(id: number | string, companyId: number) {
  const [rows] = await db.query<UserRow[]>(
    `SELECT users.id, users.email, users.name, users.first_name AS firstName, users.last_name AS lastName,
            cu.company_id AS companyId, c.name AS company, c.logo_url AS companyLogoUrl,
            COALESCE(cr.name, '') AS role, d.name AS department, users.phone,
            users.avatar_path AS avatarPath, cu.employee_code AS employeeCode,
            DATE_FORMAT(cu.employment_start_date, '%Y-%m-%d') AS employmentStartDate,
            DATE_FORMAT(cu.appointed_date, '%Y-%m-%d') AS appointedDate,
            cu.sick_leave_days AS sickLeaveDays, cu.personal_leave_days AS personalLeaveDays,
            cu.vacation_leave_days AS vacationLeaveDays, cu.other_leave_days AS otherLeaveDays,
            cu.email_notifications_enabled AS emailNotificationsEnabled,
            (users.is_active AND cu.membership_status = 'active') AS isActive,
            users.created_at AS createdAt, users.updated_at AS updatedAt
       FROM users JOIN company_users cu ON cu.user_id = users.id AND cu.company_id = ?
       JOIN companies c ON c.id = cu.company_id
       LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
       LEFT JOIN company_user_roles cur ON cur.company_user_id = cu.id AND cur.company_id = cu.company_id
       LEFT JOIN company_roles cr ON cr.id = cur.company_role_id AND cr.company_id = cu.company_id
      WHERE users.id = ? AND users.deleted_at IS NULL LIMIT 1`, [companyId, id]);
  return rows[0] ? withAvatarUrl(rows[0]) : null;
}

export async function findById(id: number | string) {
  const [rows] = await db.query<UserRow[]>(
    `SELECT ${selectFields} ${joins} WHERE users.id = ? AND users.deleted_at IS NULL LIMIT 1`,
    [id],
  );
  return rows[0] ? withAvatarUrl(rows[0]) : null;
}

export async function findByEmail(email: string, excludeId: number | string | null = null) {
  const values: Array<string | number> = [email];
  let query = "SELECT id FROM users WHERE email = ?";
  if (excludeId !== null) {
    query += " AND id <> ?";
    values.push(excludeId);
  }
  const [rows] = await db.query<(RowDataPacket & { id: number })[]>(`${query} LIMIT 1`, values);
  return rows[0] ?? null;
}

export async function create({
  email,
  passwordHash,
  name,
  firstName,
  lastName,
  companyId,
  role,
  department,
  phone,
  avatarPath,
  isActive,
  employeeCode,
  employmentStartDate,
  appointedDate,
  sickLeaveDays,
  personalLeaveDays,
  vacationLeaveDays,
  otherLeaveDays,
  emailNotificationsEnabled,
}: CreateUserInput) {
  if (String(role).trim().toLowerCase() === 'admin') {
    throw httpError(400, 'Create a company user first, then grant System Admin access separately');
  }
  const resolvedCompanyId = await resolveCompanyId(companyId);
  const roleId = await resolveRoleId(role);
  const departmentId = await resolveDepartmentId(department, resolvedCompanyId);
  const connection = await db.getConnection();
  let userId: number;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute<ResultSetHeader>(
      "INSERT INTO users (email, password_hash, name, first_name, last_name, role_id, department_id, company_id, phone, avatar_path, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [email, passwordHash, name, firstName, lastName, roleId, departmentId, resolvedCompanyId, phone, avatarPath ?? null, isActive],
    );
    userId = result.insertId;
    {
      await connection.execute(
        `INSERT INTO employees (
          user_id, employee_code, employment_start_date, appointed_date,
          sick_leave_days, personal_leave_days, vacation_leave_days, other_leave_days, email_notifications_enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, employeeCode ?? null, employmentStartDate ?? null, appointedDate ?? null,
          sickLeaveDays ?? null, personalLeaveDays ?? null, vacationLeaveDays ?? null, otherLeaveDays ?? null, emailNotificationsEnabled ?? true],
      );
      const [membershipResult] = await connection.execute<ResultSetHeader>(
        `INSERT INTO company_users (
           company_id, user_id, membership_status, department_id, employee_code,
           employment_start_date, appointed_date, sick_leave_days, personal_leave_days,
           vacation_leave_days, other_leave_days, email_notifications_enabled
         ) VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [resolvedCompanyId, userId, departmentId, employeeCode ?? null, employmentStartDate ?? null,
          appointedDate ?? null, sickLeaveDays ?? null, personalLeaveDays ?? null,
          vacationLeaveDays ?? null, otherLeaveDays ?? null, emailNotificationsEnabled ?? true],
      );
      const [companyRoleRows] = await connection.execute<(RowDataPacket & { id: number })[]>(
        `SELECT id FROM company_roles WHERE company_id = ? AND source_role_id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1`,
        [resolvedCompanyId, roleId],
      );
      if (!companyRoleRows[0]) throw httpError(400, 'Company role is not configured');
      await connection.execute(
        `INSERT INTO company_user_roles (company_id, company_user_id, company_role_id) VALUES (?, ?, ?)`,
        [resolvedCompanyId, membershipResult.insertId, companyRoleRows[0].id],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return findById(userId);
}

export async function updateForCompany(id: number | string, companyId: number, input: UserWriteInput, allowGlobalAccountState = false) {
  const current = await findByIdForCompany(id, companyId);
  if (!current) return null;
  if (input.companyId !== undefined && input.companyId !== companyId) {
    throw httpError(400, 'Use company membership management to add a user to another company');
  }
  const userColumns: Record<string, string> = {
    email: 'email', passwordHash: 'password_hash', name: 'name', firstName: 'first_name',
    lastName: 'last_name', phone: 'phone', avatarPath: 'avatar_path',
  };
  const userSets: string[] = [];
  const userValues: Array<string | number | boolean | null> = [];
  for (const [field, column] of Object.entries(userColumns)) {
    if (!Object.hasOwn(input, field)) continue;
    userSets.push(`${column} = ?`);
    userValues.push((input as Record<string, unknown>)[field] as string | number | boolean | null ?? null);
  }
  const profileColumns: Record<string, string> = {
    employeeCode: 'employee_code', employmentStartDate: 'employment_start_date', appointedDate: 'appointed_date',
    sickLeaveDays: 'sick_leave_days', personalLeaveDays: 'personal_leave_days',
    vacationLeaveDays: 'vacation_leave_days', otherLeaveDays: 'other_leave_days',
    emailNotificationsEnabled: 'email_notifications_enabled',
  };
  const profileSets: string[] = [];
  const profileValues: Array<string | number | boolean | null> = [];
  for (const [field, column] of Object.entries(profileColumns)) {
    if (!Object.hasOwn(input, field)) continue;
    profileSets.push(`${column} = ?`);
    profileValues.push((input as Record<string, unknown>)[field] as string | number | boolean | null ?? null);
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [membershipRows] = await connection.execute<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM company_users WHERE user_id = ? AND company_id = ? LIMIT 1 FOR UPDATE`, [id, companyId]);
    const companyUserId = Number(membershipRows[0]?.id);
    if (!companyUserId) throw httpError(404, 'Company membership not found');
    if (userSets.length) await connection.execute(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`, [...userValues, id]);
    if (allowGlobalAccountState && Object.hasOwn(input, 'isActive')) {
      await connection.execute(`UPDATE users SET is_active = ? WHERE id = ?`, [input.isActive ? 1 : 0, id]);
    } else if (Object.hasOwn(input, 'isActive')) {
      await connection.execute(`UPDATE company_users SET membership_status = ? WHERE id = ? AND company_id = ?`, [input.isActive ? 'active' : 'suspended', companyUserId, companyId]);
    }
    if (profileSets.length) await connection.execute(
      `UPDATE company_users SET ${profileSets.join(', ')} WHERE id = ? AND company_id = ?`, [...profileValues, companyUserId, companyId]);
    if (Object.hasOwn(input, 'department')) {
      const departmentId = await resolveDepartmentId(input.department ?? null, companyId);
      await connection.execute(`UPDATE company_users SET department_id = ? WHERE id = ? AND company_id = ?`, [departmentId, companyUserId, companyId]);
      if (Number(current.companyId) === companyId) {
        await connection.execute(`UPDATE users SET department_id = ? WHERE id = ?`, [departmentId, id]);
      }
    }
    if (input.role !== undefined) {
      if (input.role.trim().toLowerCase() === 'admin') {
        throw httpError(400, 'Manage System Admin access separately');
      } else {
        const [roles] = await connection.execute<(RowDataPacket & { id: number })[]>(
          `SELECT id FROM company_roles WHERE company_id = ? AND name = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1`, [companyId, input.role.trim()]);
        if (!roles[0]) throw httpError(400, 'Invalid company role');
        await connection.execute(`DELETE FROM company_user_roles WHERE company_user_id = ? AND company_id = ?`, [companyUserId, companyId]);
        await connection.execute(
          `INSERT INTO company_user_roles (company_id, company_user_id, company_role_id) VALUES (?, ?, ?)`,
          [companyId, companyUserId, roles[0].id]);
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return findByIdForCompany(id, companyId);
}

export async function update(id: number | string, input: UserWriteInput) {
  const normalized: Record<string, string | number | boolean | null> = { ...input };
  const current = await findById(id);
  if (!current) return null;
  const resolvedCompanyId = input.companyId !== undefined
    ? await resolveCompanyId(input.companyId)
    : current.companyId;
  if (input.role !== undefined && input.role !== current?.role) {
    normalized.roleId = await resolveRoleId(input.role);
    delete normalized.role;
  } else if (input.role !== undefined) {
    delete normalized.role;
  }
  if (input.department !== undefined || (input.companyId !== undefined && input.companyId !== current.companyId)) {
    normalized.departmentId = await resolveDepartmentId(input.department ?? current.department, resolvedCompanyId);
  }
  if (input.department !== undefined) {
    // แผนกไม่เปลี่ยน — ไม่ต้อง resolve/update ที่ DB
    delete normalized.department;
  }
  if (input.companyId !== undefined) normalized.companyId = resolvedCompanyId
  const userFields: string[] = [];
  const userValues: Array<string | number | boolean | null> = [];
  const userColumns = {
    email: "email",
    passwordHash: "password_hash",
    name: "name",
    firstName: "first_name",
    lastName: "last_name",
    roleId: "role_id",
    departmentId: "department_id",
    companyId: "company_id",
    phone: "phone",
    avatarPath: "avatar_path",
    isActive: "is_active",
  };
  for (const [key, column] of Object.entries(userColumns)) {
    if (Object.hasOwn(normalized, key)) {
      userFields.push(`${column} = ?`);
      userValues.push(normalized[key] ?? null);
    }
  }
  const employeeColumns = {
    employeeCode: "employee_code",
    employmentStartDate: "employment_start_date",
    appointedDate: "appointed_date",
    sickLeaveDays: "sick_leave_days",
    personalLeaveDays: "personal_leave_days",
    vacationLeaveDays: "vacation_leave_days",
    otherLeaveDays: "other_leave_days",
    emailNotificationsEnabled: "email_notifications_enabled",
  };
  const employeeFields: string[] = [];
  const employeeValues: Array<string | number | boolean | null> = [];
  for (const [key, column] of Object.entries(employeeColumns)) {
    if (Object.hasOwn(normalized, key)) {
      employeeFields.push(`${column} = ?`);
      employeeValues.push(normalized[key] ?? null);
    }
  }
  if (!userFields.length && !employeeFields.length) return findById(id);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    if (userFields.length) {
      await connection.execute(`UPDATE users SET ${userFields.join(", ")} WHERE id = ?`, [...userValues, id]);
    }
    if (employeeFields.length) {
      await connection.execute("INSERT IGNORE INTO employees (user_id) VALUES (?)", [id]);
      await connection.execute(`UPDATE employees SET ${employeeFields.join(", ")} WHERE user_id = ?`, [...employeeValues, id]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return findById(id);
}

export async function softDelete(id: number | string) {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE users SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL",
    [id],
  );
  return result.affectedRows > 0;
}
