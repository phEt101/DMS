import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { db } from '../../config/database.js'

const CREW_MAX = 5
export const CAR_BOOKING_CREW_MAX = CREW_MAX

export type CarBookingEmployee = {
  id: number
  name: string
  employeeCode: string | null
  department: string | null
}

export type CarBookingCrewMember = {
  userId: number
  name: string
  employeeCode: string | null
  department: string | null
}

export type CarBookingProjectVehicle = {
  id: number
  vehicleId: number
  licensePlate: string
  status: 'new' | 'pre' | 'using' | 'rsub' | 'done'
  crew: CarBookingCrewMember[]
  destination: string | null
  preFilledBy: number | null
  preFilledByName: string | null
  preFilledAt: string | null
  preOdometer: number | null
  preFuel: number | null
  preCheck: [string, string, string, string]
  preCheckedBy: number | null
  preCheckedByName: string | null
  preCheckedAt: string | null
  preCheckedSignatureId: number | null
  returnFilledBy: number | null
  returnFilledByName: string | null
  returnFilledAt: string | null
  returnOdometer: number | null
  returnFuel: number | null
  returnRefuelCost: number | null
  returnCheck: [string, string, string, string]
  returnCheckedBy: number | null
  returnCheckedByName: string | null
  returnCheckedAt: string | null
  returnCheckedSignatureId: number | null
}

export type CarBookingProject = {
  id: number
  name: string
  soNumber: string | null
  startDate: string
  endDate: string
  status: 'waiting_team' | 'active' | 'cancelled'
  openerUserId: number
  openerName: string
  responsibleUserId: number
  responsibleName: string
  cancelledAt: string | null
  vehicles: CarBookingProjectVehicle[]
}

export type CarBookingReservation = {
  projectVehicleId: number
  projectId: number
  projectName: string
  soNumber: string | null
  projectStatus: 'waiting_team' | 'active'
  responsibleName: string
  vehicleId: number
  licensePlate: string
  startDate: string
  endDate: string
  effectiveEnd: string
}

export type CarBookingVehicle = {
  id: number
  licensePlate: string
  vehicleType: string
}

export async function listEmployees(companyId: number): Promise<CarBookingEmployee[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT u.id, u.name, cu.employee_code AS employeeCode, d.name AS department
       FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
       LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
      WHERE u.deleted_at IS NULL AND u.is_active = 1
      ORDER BY u.name`,
    [companyId],
  )
  return rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    employeeCode: row.employeeCode ?? null,
    department: row.department ?? null,
  }))
}

export async function isActiveCompanyEmployee(companyId: number, userId: number): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT 1
       FROM users u
       JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
      WHERE u.id = ? AND u.deleted_at IS NULL AND u.is_active = 1
      LIMIT 1`,
    [companyId, userId],
  )
  return rows.length > 0
}

export async function listProjects(
  companyId: number,
  userId: number,
  canSeeAll: boolean,
): Promise<CarBookingProject[]> {
  const params: Array<number | string> = [companyId]
  let visibility = ''
  if (!canSeeAll) {
    visibility = ` AND (p.opener_user_id = ? OR p.responsible_user_id = ?
      OR EXISTS (
        SELECT 1
          FROM car_booking_project_vehicles pv2
          JOIN car_booking_crew crew2 ON crew2.project_vehicle_id = pv2.id
         WHERE pv2.project_id = p.id AND crew2.user_id = ?
      ))`
    params.push(userId, userId, userId)
  }

  const [projectRows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.name, p.so_number AS soNumber,
            DATE_FORMAT(p.start_date, '%Y-%m-%d') AS startDate,
            DATE_FORMAT(p.end_date, '%Y-%m-%d') AS endDate,
            p.status,
            p.opener_user_id AS openerUserId, opener.name AS openerName,
            p.responsible_user_id AS responsibleUserId, responsible.name AS responsibleName,
            DATE_FORMAT(p.cancelled_at, '%Y-%m-%d %H:%i') AS cancelledAt
       FROM car_booking_projects p
       JOIN users opener ON opener.id = p.opener_user_id
       JOIN users responsible ON responsible.id = p.responsible_user_id
      WHERE p.company_id = ?${visibility}
      ORDER BY p.start_date DESC, p.id DESC`,
    params,
  )
  if (!projectRows.length) return []

  const projectIds = projectRows.map((row) => Number(row.id))
  const projectPlaceholders = projectIds.map(() => '?').join(',')

  const [vehicleRows] = await db.query<RowDataPacket[]>(
    `SELECT pv.id, pv.project_id AS projectId, pv.vehicle_id AS vehicleId,
            v.license_plate AS licensePlate, pv.status, pv.destination,
            pv.pre_filled_by AS preFilledBy, preBy.name AS preFilledByName,
            DATE_FORMAT(pv.pre_filled_at, '%Y-%m-%d %H:%i') AS preFilledAt,
            pv.pre_odometer AS preOdometer, pv.pre_fuel AS preFuel,
            pv.pre_check_front AS preCheckFront, pv.pre_check_rear AS preCheckRear,
            pv.pre_check_left AS preCheckLeft, pv.pre_check_right AS preCheckRight,
            pv.pre_checked_by AS preCheckedBy, preChecker.name AS preCheckedByName,
            DATE_FORMAT(pv.pre_checked_at, '%Y-%m-%d') AS preCheckedAt,
            pv.pre_checked_signature_id AS preCheckedSignatureId,
            pv.return_filled_by AS returnFilledBy, returnBy.name AS returnFilledByName,
            DATE_FORMAT(pv.return_filled_at, '%Y-%m-%d %H:%i') AS returnFilledAt,
            pv.return_odometer AS returnOdometer, pv.return_fuel AS returnFuel,
            pv.return_refuel_cost AS returnRefuelCost,
            pv.return_check_front AS returnCheckFront, pv.return_check_rear AS returnCheckRear,
            pv.return_check_left AS returnCheckLeft, pv.return_check_right AS returnCheckRight,
            pv.return_checked_by AS returnCheckedBy, returnChecker.name AS returnCheckedByName,
            DATE_FORMAT(pv.return_checked_at, '%Y-%m-%d') AS returnCheckedAt,
            pv.return_checked_signature_id AS returnCheckedSignatureId
       FROM car_booking_project_vehicles pv
       JOIN car_booking_vehicles v ON v.id = pv.vehicle_id
       LEFT JOIN users preBy ON preBy.id = pv.pre_filled_by
       LEFT JOIN users preChecker ON preChecker.id = pv.pre_checked_by
       LEFT JOIN users returnBy ON returnBy.id = pv.return_filled_by
       LEFT JOIN users returnChecker ON returnChecker.id = pv.return_checked_by
      WHERE pv.project_id IN (${projectPlaceholders})
      ORDER BY pv.id`,
    projectIds,
  )

  const projectVehicleIds = vehicleRows.map((row) => Number(row.id))
  const crewByVehicle = new Map<number, CarBookingCrewMember[]>()
  if (projectVehicleIds.length) {
    const [crewRows] = await db.query<RowDataPacket[]>(
      `SELECT c.project_vehicle_id AS projectVehicleId, c.user_id AS userId,
              u.name, cu.employee_code AS employeeCode, d.name AS department
         FROM car_booking_crew c
         JOIN users u ON u.id = c.user_id
         LEFT JOIN company_users cu ON cu.user_id = c.user_id AND cu.company_id = ?
         LEFT JOIN departments d ON d.id = cu.department_id AND d.company_id = cu.company_id
        WHERE c.project_vehicle_id IN (${projectVehicleIds.map(() => '?').join(',')})
        ORDER BY c.project_vehicle_id, c.sort_order, c.user_id`,
      [companyId, ...projectVehicleIds],
    )
    for (const row of crewRows) {
      const key = Number(row.projectVehicleId)
      const list = crewByVehicle.get(key) ?? []
      list.push({
        userId: Number(row.userId),
        name: String(row.name),
        employeeCode: row.employeeCode ?? null,
        department: row.department ?? null,
      })
      crewByVehicle.set(key, list)
    }
  }

  const vehiclesByProject = new Map<number, CarBookingProjectVehicle[]>()
  for (const row of vehicleRows) {
    const id = Number(row.id)
    const vehicle: CarBookingProjectVehicle = {
      id,
      vehicleId: Number(row.vehicleId),
      licensePlate: String(row.licensePlate),
      status: row.status,
      crew: crewByVehicle.get(id) ?? [],
      destination: row.destination ?? null,
      preFilledBy: row.preFilledBy === null ? null : Number(row.preFilledBy),
      preFilledByName: row.preFilledByName ?? null,
      preFilledAt: row.preFilledAt ?? null,
      preOdometer: row.preOdometer === null ? null : Number(row.preOdometer),
      preFuel: row.preFuel === null ? null : Number(row.preFuel),
      preCheck: [
        row.preCheckFront ?? '',
        row.preCheckRear ?? '',
        row.preCheckLeft ?? '',
        row.preCheckRight ?? '',
      ],
      preCheckedBy: row.preCheckedBy === null ? null : Number(row.preCheckedBy),
      preCheckedByName: row.preCheckedByName ?? null,
      preCheckedAt: row.preCheckedAt ?? null,
      preCheckedSignatureId: row.preCheckedSignatureId === null ? null : Number(row.preCheckedSignatureId),
      returnFilledBy: row.returnFilledBy === null ? null : Number(row.returnFilledBy),
      returnFilledByName: row.returnFilledByName ?? null,
      returnFilledAt: row.returnFilledAt ?? null,
      returnOdometer: row.returnOdometer === null ? null : Number(row.returnOdometer),
      returnFuel: row.returnFuel === null ? null : Number(row.returnFuel),
      returnRefuelCost: row.returnRefuelCost === null ? null : Number(row.returnRefuelCost),
      returnCheck: [
        row.returnCheckFront ?? '',
        row.returnCheckRear ?? '',
        row.returnCheckLeft ?? '',
        row.returnCheckRight ?? '',
      ],
      returnCheckedBy: row.returnCheckedBy === null ? null : Number(row.returnCheckedBy),
      returnCheckedByName: row.returnCheckedByName ?? null,
      returnCheckedAt: row.returnCheckedAt ?? null,
      returnCheckedSignatureId: row.returnCheckedSignatureId === null ? null : Number(row.returnCheckedSignatureId),
    }
    const projectId = Number(row.projectId)
    const list = vehiclesByProject.get(projectId) ?? []
    list.push(vehicle)
    vehiclesByProject.set(projectId, list)
  }

  return projectRows.map((row) => {
    const id = Number(row.id)
    return {
      id,
      name: String(row.name),
      soNumber: row.soNumber ?? null,
      startDate: String(row.startDate),
      endDate: String(row.endDate),
      status: row.status,
      openerUserId: Number(row.openerUserId),
      openerName: String(row.openerName),
      responsibleUserId: Number(row.responsibleUserId),
      responsibleName: String(row.responsibleName),
      cancelledAt: row.cancelledAt ?? null,
      vehicles: vehiclesByProject.get(id) ?? [],
    }
  })
}

export async function listVehicles(companyId: number): Promise<CarBookingVehicle[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, license_plate AS licensePlate, vehicle_type AS vehicleType, is_active AS isActive
       FROM car_booking_vehicles
      WHERE company_id = ?
      ORDER BY license_plate`,
    [companyId],
  )
  return rows.map((row) => ({
    id: Number(row.id),
    licensePlate: String(row.licensePlate),
    vehicleType: String(row.vehicleType),
    isActive: Number(row.isActive) === 1,
  }))
}

export async function listReservations(companyId: number): Promise<CarBookingReservation[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT pv.id AS projectVehicleId, p.id AS projectId, p.name AS projectName, p.so_number AS soNumber,
            p.status AS projectStatus, responsible.name AS responsibleName,
            pv.vehicle_id AS vehicleId, v.license_plate AS licensePlate,
            DATE_FORMAT(p.start_date, '%Y-%m-%d') AS startDate,
            DATE_FORMAT(p.end_date, '%Y-%m-%d') AS endDate,
            DATE_FORMAT(
              CASE WHEN pv.status = 'done' AND pv.return_checked_at IS NOT NULL
                   THEN DATE_SUB(DATE(pv.return_checked_at), INTERVAL 1 DAY) ELSE p.end_date END,
              '%Y-%m-%d'
            ) AS effectiveEnd
       FROM car_booking_project_vehicles pv
       JOIN car_booking_projects p ON p.id = pv.project_id
       JOIN car_booking_vehicles v ON v.id = pv.vehicle_id
       JOIN users responsible ON responsible.id = p.responsible_user_id
      WHERE p.company_id = ? AND p.status <> 'cancelled'
      ORDER BY p.start_date, pv.id`,
    [companyId],
  )
  return rows.map((row) => ({
    projectVehicleId: Number(row.projectVehicleId),
    projectId: Number(row.projectId),
    projectName: String(row.projectName),
    soNumber: row.soNumber ?? null,
    projectStatus: row.projectStatus,
    responsibleName: String(row.responsibleName),
    vehicleId: Number(row.vehicleId),
    licensePlate: String(row.licensePlate),
    startDate: String(row.startDate),
    endDate: String(row.endDate),
    effectiveEnd: String(row.effectiveEnd),
  }))
}

export async function getPendingHrCount(companyId: number): Promise<number> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
       FROM car_booking_project_vehicles pv
       JOIN car_booking_projects p ON p.id = pv.project_id
      WHERE p.company_id = ? AND p.status <> 'cancelled' AND pv.status IN ('pre', 'rsub')`,
    [companyId],
  )
  return Number(rows[0]?.total ?? 0)
}

export async function getMyTodoCount(companyId: number, userId: number): Promise<number> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT pv.id) AS total
       FROM car_booking_crew c
       JOIN car_booking_project_vehicles pv ON pv.id = c.project_vehicle_id
       JOIN car_booking_projects p ON p.id = pv.project_id
      WHERE c.user_id = ? AND p.company_id = ? AND p.status = 'active' AND pv.status IN ('new', 'using')`,
    [userId, companyId],
  )
  return Number(rows[0]?.total ?? 0)
}

export async function findSignatureImage(signatureId: number): Promise<string | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT signature_image AS image FROM signature_images WHERE id = ? LIMIT 1`,
    [signatureId],
  )
  return rows[0]?.image ? String(rows[0].image) : null
}

export async function findSavedSignatureId(conn: PoolConnection, userId: number): Promise<number | null> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT signature_file_id AS signatureFileId FROM user_saved_signatures WHERE user_id = ? LIMIT 1`,
    [userId],
  )
  return rows[0]?.signatureFileId ? Number(rows[0].signatureFileId) : null
}
