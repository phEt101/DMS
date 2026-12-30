import { db } from '../../config/database.js';
import { httpError } from '../../middleware/errors.js';
import * as repository from './repository.js';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value) => typeof value === 'string' &&
    DATE_RE.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
const bangkokToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const hasModule = (req, moduleName) => Boolean(req.user && (req.user.isSystemAdmin || req.user.departmentModules.includes(moduleName)));
const OPEN_PROJECT_PERMISSION = 'เปิดโครงการจองรถ';
const canOpenProject = (req) => Boolean(req.user && (req.user.isSystemAdmin || req.user.permissions.some((permission) => permission.name === OPEN_PROJECT_PERMISSION)));
const asText = (value) => (typeof value === 'string' ? value.trim() : '');
function parseId(value, label = 'รหัส') {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1)
        throw httpError(400, `${label}ไม่ถูกต้อง`);
    return parsed;
}
function parseChecks(value) {
    if (!Array.isArray(value) || value.length !== 4)
        throw httpError(400, 'ข้อมูลเช็คสภาพรถไม่ครบ 4 ด้าน');
    const checks = value.map((item) => {
        if (item === null || item === undefined)
            return null;
        if (typeof item !== 'string')
            throw httpError(400, 'ข้อมูลเช็คสภาพรถไม่ถูกต้อง');
        const text = item.trim();
        if (!text)
            return null;
        if (text.length > 255)
            throw httpError(400, 'หมายเหตุเช็คสภาพรถยาวเกิน 255 ตัวอักษร');
        return text;
    });
    return checks;
}
function parseFuel(value) {
    const fuel = Number(value);
    if (![0, 1, 2, 3].includes(fuel))
        throw httpError(400, 'ระดับน้ำมันไม่ถูกต้อง');
    return fuel;
}
function parseOdometer(value, label) {
    const odometer = Number(value);
    if (!Number.isSafeInteger(odometer) || odometer < 1 || odometer > 9_999_999) {
        throw httpError(400, `กรอก${label}เป็นจำนวนเต็มมากกว่า 0`);
    }
    return odometer;
}
function parseRefuelCost(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const cost = Number(value);
    if (!Number.isFinite(cost) || cost <= 0)
        throw httpError(400, 'กรอกจำนวนเงินที่เติมน้ำมัน');
    if (cost > 99_999_999.99)
        throw httpError(400, 'จำนวนเงินที่เติมน้ำมันสูงเกินไป');
    return Math.round(cost * 100) / 100;
}
async function withTransaction(task) {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const result = await task(conn);
        await conn.commit();
        return result;
    }
    catch (error) {
        await conn.rollback();
        throw error;
    }
    finally {
        conn.release();
    }
}
async function lockProject(conn, companyId, projectId) {
    const [rows] = await conn.query(`SELECT id, name, so_number AS soNumber,
            DATE_FORMAT(start_date, '%Y-%m-%d') AS startDate,
            DATE_FORMAT(end_date, '%Y-%m-%d') AS endDate,
            status, opener_user_id AS openerUserId, responsible_user_id AS responsibleUserId
       FROM car_booking_projects
      WHERE id = ? AND company_id = ?
      FOR UPDATE`, [projectId, companyId]);
    const row = rows[0];
    if (!row)
        throw httpError(404, 'ไม่พบโครงการ');
    return row;
}
async function lockProjectVehicle(conn, companyId, projectId, projectVehicleId) {
    const [rows] = await conn.query(`SELECT pv.id, pv.status, pv.vehicle_id AS vehicleId, pv.pre_odometer AS preOdometer,
            p.id AS projectId, p.status AS projectStatus
       FROM car_booking_project_vehicles pv
       JOIN car_booking_projects p ON p.id = pv.project_id
      WHERE pv.id = ? AND pv.project_id = ? AND p.company_id = ?
      FOR UPDATE`, [projectVehicleId, projectId, companyId]);
    const row = rows[0];
    if (!row)
        throw httpError(404, 'ไม่พบรายการรถในโครงการ');
    return row;
}
async function assertCrewMember(conn, req, projectVehicleId) {
    if (req.user.isSystemAdmin)
        return;
    const [rows] = await conn.query(`SELECT 1 FROM car_booking_crew WHERE project_vehicle_id = ? AND user_id = ? LIMIT 1`, [projectVehicleId, req.user.id]);
    if (!rows.length)
        throw httpError(403, 'คุณไม่ได้อยู่ในรายชื่อผู้ใช้รถคันนี้');
}
async function findOverlap(conn, companyId, vehicleIds, startDate, endDate, excludeProjectId) {
    if (!vehicleIds.length)
        return null;
    const params = [companyId, ...vehicleIds, startDate, endDate];
    let exclude = '';
    if (excludeProjectId) {
        exclude = ' AND p.id <> ?';
        params.push(excludeProjectId);
    }
    const [rows] = await conn.query(`SELECT p.id, p.name, v.license_plate AS licensePlate
       FROM car_booking_projects p
       JOIN car_booking_project_vehicles pv ON pv.project_id = p.id
       JOIN car_booking_vehicles v ON v.id = pv.vehicle_id
      WHERE p.company_id = ? AND p.status <> 'cancelled'
        AND pv.vehicle_id IN (${vehicleIds.map(() => '?').join(',')})
        AND p.start_date <= ?
        AND (CASE WHEN pv.status = 'done' AND pv.return_checked_at IS NOT NULL
                  THEN DATE_SUB(DATE(pv.return_checked_at), INTERVAL 1 DAY) ELSE p.end_date END) >= ?
        ${exclude}
      LIMIT 1`, params);
    return rows[0] ?? null;
}
async function parseProjectInput(body) {
    const name = asText(body?.name);
    if (!name)
        throw httpError(400, 'กรอกชื่อโครงการ');
    if (name.length > 255)
        throw httpError(400, 'ชื่อโครงการยาวเกิน 255 ตัวอักษร');
    const soText = asText(body?.soNumber);
    if (soText.length > 100)
        throw httpError(400, 'เลข SO ยาวเกิน 100 ตัวอักษร');
    const soNumber = soText || null;
    const startDate = body?.startDate;
    const endDate = body?.endDate;
    if (!isDate(startDate) || !isDate(endDate) || endDate < startDate) {
        throw httpError(400, 'เลือกวันที่ใช้รถให้ถูกต้อง (วันสิ้นสุดต้องไม่ก่อนวันเริ่ม)');
    }
    const rawVehicleIds = Array.isArray(body?.vehicleIds) ? body.vehicleIds : [];
    const vehicleIds = [...new Set(rawVehicleIds.map((value) => Number(value)))];
    if (!vehicleIds.length)
        throw httpError(400, 'เลือกรถอย่างน้อย 1 คัน');
    if (vehicleIds.some((id) => !Number.isSafeInteger(id) || id < 1))
        throw httpError(400, 'รถที่เลือกไม่ถูกต้อง');
    const responsibleUserId = Number(body?.responsibleUserId);
    if (!Number.isSafeInteger(responsibleUserId) || responsibleUserId < 1) {
        throw httpError(400, 'เลือกผู้รับผิดชอบโครงการ 1 คน');
    }
    return { name, soNumber, startDate, endDate, vehicleIds, responsibleUserId };
}
async function assertVehiclesInCompany(companyId, vehicleIds) {
    const [rows] = await db.query(`SELECT id, is_active AS isActive FROM car_booking_vehicles
      WHERE company_id = ? AND id IN (${vehicleIds.map(() => '?').join(',')})`, [companyId, ...vehicleIds]);
    if (rows.length !== vehicleIds.length)
        throw httpError(400, 'ไม่พบรถที่เลือกในบริษัทนี้');
    if (rows.some((row) => Number(row.isActive) !== 1))
        throw httpError(400, 'มีรถที่ถูกปิดใช้งาน เลือกไม่ได้');
}
export async function listEmployees(req, res) {
    const user = req.user;
    res.json({ data: await repository.listEmployees(user.company.id) });
}
export async function listProjects(req, res) {
    const user = req.user;
    const canSeeAll = hasModule(req, 'car_booking_hr_check');
    res.json({ data: await repository.listProjects(user.company.id, user.id, canSeeAll) });
}
export async function createProject(req, res) {
    const user = req.user;
    if (!canOpenProject(req))
        throw httpError(403, 'คุณไม่มีสิทธิ์เปิดโครงการจองรถ');
    const companyId = user.company.id;
    const input = await parseProjectInput(req.body);
    await assertVehiclesInCompany(companyId, input.vehicleIds);
    if (!(await repository.isActiveCompanyEmployee(companyId, input.responsibleUserId))) {
        throw httpError(400, 'ผู้รับผิดชอบไม่ใช่พนักงานที่ใช้งานอยู่ของบริษัท');
    }
    const projectId = await withTransaction(async (conn) => {
        const overlap = await findOverlap(conn, companyId, input.vehicleIds, input.startDate, input.endDate, null);
        if (overlap) {
            throw httpError(400, `รถ ${overlap.licensePlate} ไม่ว่างช่วงวันที่เลือก (ใช้ในโครงการ ${overlap.name})`);
        }
        const [result] = await conn.execute(`INSERT INTO car_booking_projects
         (company_id, name, so_number, start_date, end_date, status, opener_user_id, responsible_user_id)
       VALUES (?, ?, ?, ?, ?, 'waiting_team', ?, ?)`, [companyId, input.name, input.soNumber, input.startDate, input.endDate, user.id, input.responsibleUserId]);
        const newProjectId = Number(result.insertId);
        await conn.query(`INSERT INTO car_booking_project_vehicles (project_id, vehicle_id) VALUES ?`, [input.vehicleIds.map((vehicleId) => [newProjectId, vehicleId])]);
        return newProjectId;
    });
    res.status(201).json({ data: { id: projectId } });
}
export async function updateProject(req, res) {
    const user = req.user;
    const companyId = user.company.id;
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const input = await parseProjectInput(req.body);
    await withTransaction(async (conn) => {
        const project = await lockProject(conn, companyId, projectId);
        if (!user.isSystemAdmin && Number(project.openerUserId) !== user.id) {
            throw httpError(403, 'แก้ไขโครงการได้เฉพาะผู้เปิดโครงการ');
        }
        if (project.status === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        await assertVehiclesInCompany(companyId, input.vehicleIds);
        if (!(await repository.isActiveCompanyEmployee(companyId, input.responsibleUserId))) {
            throw httpError(400, 'ผู้รับผิดชอบไม่ใช่พนักงานที่ใช้งานอยู่ของบริษัท');
        }
        const [currentVehicles] = await conn.query(`SELECT pv.id, pv.vehicle_id AS vehicleId, pv.status, v.license_plate AS licensePlate
         FROM car_booking_project_vehicles pv
         JOIN car_booking_vehicles v ON v.id = pv.vehicle_id
        WHERE pv.project_id = ?
        FOR UPDATE`, [projectId]);
        const currentIds = currentVehicles.map((row) => Number(row.vehicleId)).sort((a, b) => a - b);
        const nextIds = [...input.vehicleIds].sort((a, b) => a - b);
        const vehiclesChanged = currentIds.length !== nextIds.length || currentIds.some((id, index) => id !== nextIds[index]);
        const changed = vehiclesChanged ||
            input.startDate !== project.startDate ||
            input.endDate !== project.endDate ||
            input.responsibleUserId !== Number(project.responsibleUserId);
        if (changed && currentVehicles.some((row) => row.status !== 'new')) {
            throw httpError(400, 'เปลี่ยนวัน รถ หรือผู้รับผิดชอบไม่ได้ เพราะมีการกรอกข้อมูลใช้รถแล้ว');
        }
        if (changed) {
            const overlap = await findOverlap(conn, companyId, input.vehicleIds, input.startDate, input.endDate, projectId);
            if (overlap) {
                throw httpError(400, `รถ ${overlap.licensePlate} ไม่ว่างช่วงวันที่เลือก (ใช้ในโครงการ ${overlap.name})`);
            }
            const keepIds = new Set(input.vehicleIds);
            const removeIds = currentVehicles
                .filter((row) => !keepIds.has(Number(row.vehicleId)))
                .map((row) => Number(row.id));
            if (removeIds.length) {
                await conn.query(`DELETE FROM car_booking_project_vehicles WHERE id IN (${removeIds.map(() => '?').join(',')})`, removeIds);
            }
            const existingVehicleIds = new Set(currentIds);
            const addVehicleIds = input.vehicleIds.filter((vehicleId) => !existingVehicleIds.has(vehicleId));
            if (addVehicleIds.length) {
                await conn.query(`INSERT INTO car_booking_project_vehicles (project_id, vehicle_id) VALUES ?`, [addVehicleIds.map((vehicleId) => [projectId, vehicleId])]);
            }
            await conn.query(`DELETE c FROM car_booking_crew c
           JOIN car_booking_project_vehicles pv ON pv.id = c.project_vehicle_id
          WHERE pv.project_id = ?`, [projectId]);
            await conn.execute(`UPDATE car_booking_projects
            SET name = ?, so_number = ?, start_date = ?, end_date = ?, responsible_user_id = ?, status = 'waiting_team'
          WHERE id = ?`, [input.name, input.soNumber, input.startDate, input.endDate, input.responsibleUserId, projectId]);
        }
        else {
            await conn.execute(`UPDATE car_booking_projects SET name = ?, so_number = ? WHERE id = ?`, [input.name, input.soNumber, projectId]);
        }
    });
    res.json({ data: { id: projectId } });
}
export async function cancelProject(req, res) {
    const user = req.user;
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    await withTransaction(async (conn) => {
        const project = await lockProject(conn, user.company.id, projectId);
        if (!user.isSystemAdmin && Number(project.openerUserId) !== user.id) {
            throw httpError(403, 'ยกเลิกโครงการได้เฉพาะผู้เปิดโครงการ');
        }
        if (project.status === 'cancelled')
            return;
        const [rows] = await conn.query(`SELECT status FROM car_booking_project_vehicles WHERE project_id = ? AND status IN ('pre', 'using', 'rsub') LIMIT 1`, [projectId]);
        if (rows.length)
            throw httpError(400, 'ยกเลิกไม่ได้ มีรถของโครงการนี้ที่ยังไม่คืน');
        await conn.execute(`UPDATE car_booking_projects SET status = 'cancelled', cancelled_by = ?, cancelled_at = NOW() WHERE id = ?`, [user.id, projectId]);
    });
    res.json({ data: { id: projectId, status: 'cancelled' } });
}
export async function updateCrew(req, res) {
    const user = req.user;
    const companyId = user.company.id;
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    await withTransaction(async (conn) => {
        const project = await lockProject(conn, companyId, projectId);
        if (!user.isSystemAdmin && Number(project.responsibleUserId) !== user.id) {
            throw httpError(403, 'แก้ไขผู้ใช้รถได้เฉพาะผู้รับผิดชอบโครงการ');
        }
        if (project.status === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        const [vehicles] = await conn.query(`SELECT pv.id, pv.status, v.license_plate AS licensePlate
         FROM car_booking_project_vehicles pv
         JOIN car_booking_vehicles v ON v.id = pv.vehicle_id
        WHERE pv.project_id = ?
        FOR UPDATE`, [projectId]);
        const assignmentsRaw = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
        const byVehicle = new Map();
        for (const item of assignmentsRaw) {
            const projectVehicleId = Number(item?.projectVehicleId);
            if (!Number.isSafeInteger(projectVehicleId) || projectVehicleId < 1)
                throw httpError(400, 'ข้อมูลผู้ใช้รถไม่ถูกต้อง');
            if (byVehicle.has(projectVehicleId))
                throw httpError(400, 'ข้อมูลผู้ใช้รถซ้ำรายการ');
            const rawUserIds = Array.isArray(item?.userIds) ? item.userIds : [];
            const userIds = rawUserIds.map((value) => Number(value));
            if (userIds.some((id) => !Number.isSafeInteger(id) || id < 1))
                throw httpError(400, 'รายชื่อผู้ใช้รถไม่ถูกต้อง');
            const uniqueUserIds = [...new Set(userIds)];
            if (!uniqueUserIds.length)
                throw httpError(400, 'ทุกคันต้องมีผู้ใช้รถอย่างน้อย 1 คน');
            if (uniqueUserIds.length > repository.CAR_BOOKING_CREW_MAX) {
                throw httpError(400, `เลือกผู้ใช้รถได้สูงสุด ${repository.CAR_BOOKING_CREW_MAX} คนต่อคัน`);
            }
            byVehicle.set(projectVehicleId, uniqueUserIds);
        }
        const vehicleIds = new Set(vehicles.map((row) => Number(row.id)));
        if (byVehicle.size !== vehicleIds.size || [...byVehicle.keys()].some((id) => !vehicleIds.has(id))) {
            throw httpError(400, 'ข้อมูลผู้ใช้รถไม่ครบทุกคันของโครงการ');
        }
        const userToVehicle = new Map();
        for (const [projectVehicleId, userIds] of byVehicle) {
            for (const userId of userIds) {
                if (userToVehicle.has(userId))
                    throw httpError(400, 'คนหนึ่งคนอยู่ได้คันเดียว');
                userToVehicle.set(userId, projectVehicleId);
            }
        }
        const allUserIds = [...userToVehicle.keys()];
        const [employeeRows] = await conn.query(`SELECT u.id
         FROM users u
         JOIN company_users cu ON cu.user_id = u.id AND cu.company_id = ? AND cu.membership_status = 'active'
        WHERE u.id IN (${allUserIds.map(() => '?').join(',')})
          AND u.deleted_at IS NULL AND u.is_active = 1`, [companyId, ...allUserIds]);
        if (employeeRows.length !== allUserIds.length) {
            throw httpError(400, 'มีรายชื่อผู้ใช้รถที่ไม่ใช่พนักงานที่ใช้งานอยู่ของบริษัท');
        }
        for (const vehicle of vehicles) {
            const projectVehicleId = Number(vehicle.id);
            if (vehicle.status === 'new')
                continue;
            const [crewRows] = await conn.query(`SELECT user_id AS userId FROM car_booking_crew WHERE project_vehicle_id = ?`, [projectVehicleId]);
            const existing = crewRows.map((row) => Number(row.userId)).sort((a, b) => a - b);
            const submitted = [...(byVehicle.get(projectVehicleId) ?? [])].sort((a, b) => a - b);
            if (existing.length !== submitted.length || existing.some((id, index) => id !== submitted[index])) {
                throw httpError(400, `รถ ${vehicle.licensePlate} เริ่มกรอกข้อมูลใช้รถแล้ว แก้รายชื่อไม่ได้`);
            }
        }
        await conn.query(`DELETE c FROM car_booking_crew c
         JOIN car_booking_project_vehicles pv ON pv.id = c.project_vehicle_id
        WHERE pv.project_id = ?`, [projectId]);
        const crewValues = [];
        for (const [projectVehicleId, userIds] of byVehicle) {
            userIds.forEach((userId, index) => crewValues.push([projectVehicleId, userId, index]));
        }
        if (crewValues.length) {
            await conn.query(`INSERT INTO car_booking_crew (project_vehicle_id, user_id, sort_order) VALUES ?`, [crewValues]);
        }
        await conn.execute(`UPDATE car_booking_projects SET status = 'active' WHERE id = ?`, [projectId]);
    });
    res.json({ data: { id: projectId, status: 'active' } });
}
export async function savePreTrip(req, res) {
    const user = req.user;
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const projectVehicleId = parseId(req.params.projectVehicleId, 'รหัสรถในโครงการ');
    const destination = asText(req.body?.destination);
    if (!destination)
        throw httpError(400, 'กรอกปลายทางและเลขไมล์ก่อนเดินทาง');
    if (destination.length > 255)
        throw httpError(400, 'ปลายทางยาวเกิน 255 ตัวอักษร');
    const odometer = parseOdometer(req.body?.odometer, 'เลขไมล์ก่อนเดินทาง');
    const fuel = parseFuel(req.body?.fuel);
    const checks = parseChecks(req.body?.checks);
    await withTransaction(async (conn) => {
        const pv = await lockProjectVehicle(conn, user.company.id, projectId, projectVehicleId);
        if (pv.projectStatus === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        if (!['new', 'pre'].includes(pv.status))
            throw httpError(400, 'ไม่สามารถแก้ไขข้อมูลก่อนเดินทางได้ในสถานะนี้');
        await assertCrewMember(conn, req, projectVehicleId);
        await conn.execute(`UPDATE car_booking_project_vehicles
          SET status = 'pre', destination = ?, pre_filled_by = ?, pre_filled_at = NOW(),
              pre_odometer = ?, pre_fuel = ?,
              pre_check_front = ?, pre_check_rear = ?, pre_check_left = ?, pre_check_right = ?,
              pre_checked_by = NULL, pre_checked_at = NULL, pre_checked_signature_id = NULL
        WHERE id = ?`, [destination, user.id, odometer, fuel, checks[0], checks[1], checks[2], checks[3], projectVehicleId]);
    });
    res.json({ data: { id: projectVehicleId, status: 'pre' } });
}
export async function saveReturnTrip(req, res) {
    const user = req.user;
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const projectVehicleId = parseId(req.params.projectVehicleId, 'รหัสรถในโครงการ');
    const odometer = parseOdometer(req.body?.odometer, 'เลขไมล์หลังเดินทาง');
    const fuel = parseFuel(req.body?.fuel);
    const refuelCost = parseRefuelCost(req.body?.refuelCost);
    const checks = parseChecks(req.body?.checks);
    await withTransaction(async (conn) => {
        const pv = await lockProjectVehicle(conn, user.company.id, projectId, projectVehicleId);
        if (pv.projectStatus === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        if (!['using', 'rsub'].includes(pv.status))
            throw httpError(400, 'ไม่สามารถบันทึกข้อมูลคืนรถได้ในสถานะนี้');
        await assertCrewMember(conn, req, projectVehicleId);
        const preOdometer = Number(pv.preOdometer ?? 0);
        if (odometer < preOdometer) {
            throw httpError(400, `เลขไมล์หลังต้องไม่น้อยกว่าก่อนเดินทาง (${preOdometer.toLocaleString()})`);
        }
        await conn.execute(`UPDATE car_booking_project_vehicles
          SET status = 'rsub', return_filled_by = ?, return_filled_at = NOW(),
              return_odometer = ?, return_fuel = ?, return_refuel_cost = ?,
              return_check_front = ?, return_check_rear = ?, return_check_left = ?, return_check_right = ?,
              return_checked_by = NULL, return_checked_at = NULL, return_checked_signature_id = NULL
        WHERE id = ?`, [user.id, odometer, fuel, refuelCost, checks[0], checks[1], checks[2], checks[3], projectVehicleId]);
    });
    res.json({ data: { id: projectVehicleId, status: 'rsub' } });
}
export async function hrApprovePre(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_hr_check'))
        throw httpError(403, 'เฉพาะผู้มีสิทธิ์ตรวจรถ (HR) เท่านั้น');
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const projectVehicleId = parseId(req.params.projectVehicleId, 'รหัสรถในโครงการ');
    await withTransaction(async (conn) => {
        const pv = await lockProjectVehicle(conn, user.company.id, projectId, projectVehicleId);
        if (pv.projectStatus === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        if (pv.status !== 'pre')
            throw httpError(400, 'รายการนี้ไม่ได้อยู่ในสถานะรอตรวจก่อนเดินทาง');
        const signatureId = await repository.findSavedSignatureId(conn, user.id);
        await conn.execute(`UPDATE car_booking_project_vehicles
          SET status = 'using', pre_checked_by = ?, pre_checked_at = ?, pre_checked_signature_id = ?
        WHERE id = ?`, [user.id, bangkokToday(), signatureId, projectVehicleId]);
    });
    res.json({ data: { id: projectVehicleId, status: 'using' } });
}
export async function hrApproveReturn(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_hr_check'))
        throw httpError(403, 'เฉพาะผู้มีสิทธิ์ตรวจรถ (HR) เท่านั้น');
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const projectVehicleId = parseId(req.params.projectVehicleId, 'รหัสรถในโครงการ');
    await withTransaction(async (conn) => {
        const pv = await lockProjectVehicle(conn, user.company.id, projectId, projectVehicleId);
        if (pv.projectStatus === 'cancelled')
            throw httpError(400, 'โครงการถูกยกเลิกแล้ว');
        if (pv.status !== 'rsub')
            throw httpError(400, 'รายการนี้ไม่ได้อยู่ในสถานะรอตรวจรับคืน');
        const signatureId = await repository.findSavedSignatureId(conn, user.id);
        await conn.execute(`UPDATE car_booking_project_vehicles
          SET status = 'done', return_checked_by = ?, return_checked_at = ?, return_checked_signature_id = ?
        WHERE id = ?`, [user.id, bangkokToday(), signatureId, projectVehicleId]);
    });
    res.json({ data: { id: projectVehicleId, status: 'done' } });
}
export async function hrSendBack(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_hr_check'))
        throw httpError(403, 'เฉพาะผู้มีสิทธิ์ตรวจรถ (HR) เท่านั้น');
    const projectId = parseId(req.params.projectId, 'รหัสโครงการ');
    const projectVehicleId = parseId(req.params.projectVehicleId, 'รหัสรถในโครงการ');
    await withTransaction(async (conn) => {
        const pv = await lockProjectVehicle(conn, user.company.id, projectId, projectVehicleId);
        if (pv.status === 'pre') {
            await conn.execute(`UPDATE car_booking_project_vehicles
            SET status = 'new', destination = NULL,
                pre_filled_by = NULL, pre_filled_at = NULL, pre_odometer = NULL, pre_fuel = NULL,
                pre_check_front = NULL, pre_check_rear = NULL, pre_check_left = NULL, pre_check_right = NULL,
                pre_checked_by = NULL, pre_checked_at = NULL, pre_checked_signature_id = NULL
          WHERE id = ?`, [projectVehicleId]);
        }
        else if (pv.status === 'rsub') {
            await conn.execute(`UPDATE car_booking_project_vehicles
            SET status = 'using', return_filled_by = NULL, return_filled_at = NULL,
                return_odometer = NULL, return_fuel = NULL, return_refuel_cost = NULL,
                return_check_front = NULL, return_check_rear = NULL, return_check_left = NULL, return_check_right = NULL,
                return_checked_by = NULL, return_checked_at = NULL, return_checked_signature_id = NULL
          WHERE id = ?`, [projectVehicleId]);
        }
        else {
            throw httpError(400, 'ไม่สามารถส่งกลับให้แก้ไขได้ในสถานะนี้');
        }
    });
    res.json({ data: { id: projectVehicleId } });
}
export async function listVehicles(req, res) {
    const user = req.user;
    const today = bangkokToday();
    const [vehicles, reservations] = await Promise.all([
        repository.listVehicles(user.company.id),
        repository.listReservations(user.company.id),
    ]);
    const data = vehicles.map((vehicle) => {
        const own = reservations.filter((reservation) => reservation.vehicleId === vehicle.id);
        const current = own.find((reservation) => reservation.startDate <= today && reservation.effectiveEnd >= today) ?? null;
        const next = own
            .filter((reservation) => reservation.startDate > today)
            .sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null;
        return {
            ...vehicle,
            today: current
                ? { projectId: current.projectId, projectName: current.projectName, until: current.effectiveEnd }
                : null,
            next: next
                ? { projectId: next.projectId, projectName: next.projectName, startDate: next.startDate, endDate: next.endDate }
                : null,
        };
    });
    res.json({ data });
}
export async function addVehicle(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_vehicles'))
        throw httpError(403, 'ไม่มีสิทธิ์จัดการข้อมูลรถ');
    const licensePlate = asText(req.body?.licensePlate).replace(/\s+/g, ' ');
    if (!licensePlate)
        throw httpError(400, 'กรอกทะเบียนรถ');
    if (licensePlate.length > 30)
        throw httpError(400, 'ทะเบียนรถยาวเกิน 30 ตัวอักษร');
    const vehicleType = asText(req.body?.vehicleType).replace(/\s+/g, ' ') || 'รถยนต์';
    if (vehicleType.length > 50)
        throw httpError(400, 'ประเภทยานพาหนะยาวเกิน 50 ตัวอักษร');
    try {
        const [result] = await db.execute(`INSERT INTO car_booking_vehicles (company_id, license_plate, vehicle_type, created_by) VALUES (?, ?, ?, ?)`, [user.company.id, licensePlate, vehicleType, user.id]);
        res.status(201).json({
            data: { id: Number(result.insertId), licensePlate, vehicleType },
        });
    }
    catch (error) {
        if (error.code === 'ER_DUP_ENTRY')
            throw httpError(400, 'มีทะเบียนนี้แล้ว');
        throw error;
    }
}
export async function setVehicleActive(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_vehicles'))
        throw httpError(403, 'ไม่มีสิทธิ์จัดการข้อมูลรถ');
    const vehicleId = parseId(req.params.vehicleId, 'รหัสรถ');
    const isActive = req.body?.isActive;
    if (typeof isActive !== 'boolean')
        throw httpError(400, 'ระบุสถานะการใช้งานของรถ');
    const [result] = await db.execute(`UPDATE car_booking_vehicles SET is_active = ? WHERE id = ? AND company_id = ?`, [isActive ? 1 : 0, vehicleId, user.company.id]);
    if (!result.affectedRows)
        throw httpError(404, 'ไม่พบรถคันนี้');
    res.json({ data: { id: vehicleId, isActive } });
}
export async function deleteVehicle(req, res) {
    const user = req.user;
    if (!hasModule(req, 'car_booking_vehicles'))
        throw httpError(403, 'ไม่มีสิทธิ์จัดการข้อมูลรถ');
    const vehicleId = parseId(req.params.vehicleId, 'รหัสรถ');
    const [used] = await db.query(`SELECT 1 FROM car_booking_project_vehicles WHERE vehicle_id = ? LIMIT 1`, [vehicleId]);
    if (used.length)
        throw httpError(400, 'รถคันนี้ถูกใช้ในโครงการแล้ว ลบไม่ได้ ให้ปิดใช้งานแทน');
    const [result] = await db.execute(`DELETE FROM car_booking_vehicles WHERE id = ? AND company_id = ?`, [vehicleId, user.company.id]);
    if (!result.affectedRows)
        throw httpError(404, 'ไม่พบรถคันนี้');
    res.json({ data: { id: vehicleId } });
}
export async function getCalendar(req, res) {
    const user = req.user;
    const [vehicles, reservations] = await Promise.all([
        repository.listVehicles(user.company.id),
        repository.listReservations(user.company.id),
    ]);
    res.json({ data: { vehicles, reservations } });
}
export async function getBadges(req, res) {
    const user = req.user;
    const [pendingHr, myTodo] = await Promise.all([
        repository.getPendingHrCount(user.company.id),
        repository.getMyTodoCount(user.company.id, user.id),
    ]);
    res.json({ data: { pendingHr, myTodo } });
}
export async function getSignature(req, res) {
    const signatureId = parseId(req.params.signatureId, 'รหัสลายเซ็น');
    const image = await repository.findSignatureImage(signatureId);
    if (!image)
        throw httpError(404, 'ไม่พบลายเซ็น');
    const match = /^data:([^;,]+);base64,(.+)$/s.exec(image);
    const mime = match?.[1];
    const base64 = match?.[2];
    if (!mime || !base64)
        throw httpError(404, 'ไม่พบลายเซ็น');
    try {
        const buffer = Buffer.from(base64, 'base64');
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(buffer);
    }
    catch {
        throw httpError(404, 'ไม่พบลายเซ็น');
    }
}
//# sourceMappingURL=controller.js.map