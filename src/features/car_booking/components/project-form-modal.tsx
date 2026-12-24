import { useState } from 'react'
import { useAuth } from '../../auth/hooks/use-auth'
import { useToast } from '../../../components/toast-provider'
import {
  PROJECT_STATUS_META,
  bangkokToday,
  shortDate,
} from '../constants'
import { cancelProject, createProject, updateProject } from '../services/car-booking.service'
import type {
  CarBookingEmployee,
  CarBookingProject,
  CarBookingReservation,
  CarBookingVehicle,
} from '../types'
import CarSvg from './car-svg'
import CbModal from './modal'
import EmployeeCombo from './employee-combo'

export default function ProjectFormModal({
  project,
  employees,
  vehicles,
  reservations,
  refresh,
  onClose,
}: {
  project: CarBookingProject | null
  employees: CarBookingEmployee[]
  vehicles: CarBookingVehicle[]
  reservations: CarBookingReservation[]
  refresh: () => Promise<void>
  onClose: () => void
}) {
  const { showToast } = useToast()
  const { user } = useAuth()
  const today = bangkokToday()
  const [name, setName] = useState(project?.name ?? '')
  const [soNumber, setSoNumber] = useState(project?.soNumber ?? '')
  const [startDate, setStartDate] = useState(project?.startDate ?? today)
  const [endDate, setEndDate] = useState(project?.endDate ?? today)
  const [selected, setSelected] = useState<number[]>(() => project?.vehicles.map((pv) => pv.vehicleId) ?? [])
  const [responsibleUserId, setResponsibleUserId] = useState(project ? String(project.responsibleUserId) : '')
  // ค่าเริ่มต้นตัวกรองแผนก = แผนกของผู้ใช้ที่ล็อกอินอยู่ (เปลี่ยนได้ทีหลัง)
  const defaultDepartment = user?.department ?? ''
  const [cancelArmed, setCancelArmed] = useState(false)
  const [busy, setBusy] = useState(false)

  const editingProjectId = project?.id ?? null
  // แสดงเฉพาะรถที่เปิดใช้งาน (เว้นแต่เป็นรถของโครงการที่กำลังแก้ไขอยู่ ให้แสดงต่อ)
  const selectableVehicles = vehicles.filter((vehicle) => vehicle.isActive || selected.includes(vehicle.id))
  const rangeValid = Boolean(startDate && endDate && endDate >= startDate)

  const responsibleSelected = employees.find((employee) => String(employee.id) === responsibleUserId) ?? null
  const pickResponsible = (employee: CarBookingEmployee) => setResponsibleUserId(String(employee.id))

  const conflictFor = (vehicleId: number, rangeStart = startDate, rangeEnd = endDate) => {
    if (!rangeStart || !rangeEnd || rangeEnd < rangeStart) return null
    return reservations.find((reservation) => (
      reservation.vehicleId === vehicleId
      && reservation.projectId !== editingProjectId
      && reservation.startDate <= rangeEnd
      && reservation.effectiveEnd >= rangeStart
    )) ?? null
  }

  const applyDates = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart)
    setEndDate(nextEnd)
    if (!nextStart || !nextEnd || nextEnd < nextStart) return
    setSelected((previous) => previous.filter((vehicleId) => !conflictFor(vehicleId, nextStart, nextEnd)))
  }

  const toggleVehicle = (vehicleId: number) => {
    setSelected((previous) => (
      previous.includes(vehicleId)
        ? previous.filter((id) => id !== vehicleId)
        : [...previous, vehicleId]
    ))
  }

  const handleSave = async () => {
    if (busy) return
    const trimmedName = name.trim()
    if (!trimmedName) { showToast('กรอกชื่อโครงการ', 'error'); return }
    if (!startDate || !endDate || endDate < startDate) {
      showToast('เลือกวันที่ใช้รถให้ถูกต้อง (วันสิ้นสุดต้องไม่ก่อนวันเริ่ม)', 'error')
      return
    }
    if (!selected.length) { showToast('เลือกรถอย่างน้อย 1 คัน', 'error'); return }
    const responsibleId = Number(responsibleUserId)
    if (!Number.isSafeInteger(responsibleId) || responsibleId < 1) {
      showToast('เลือกผู้รับผิดชอบโครงการ 1 คน', 'error')
      return
    }
    setBusy(true)
    try {
      const input = {
        name: trimmedName,
        soNumber: soNumber.trim() || null,
        startDate,
        endDate,
        vehicleIds: selected,
        responsibleUserId: responsibleId,
      }
      if (project) await updateProject(project.id, input)
      else await createProject(input)
      showToast(
        project
          ? 'บันทึกการเปลี่ยนแปลงแล้ว'
          : 'เปิดโครงการแล้ว ผู้รับผิดชอบจะเห็นโครงการและเลือกผู้ใช้รถแต่ละคันได้',
        'success',
      )
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'บันทึกโครงการไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleCancelProject = async () => {
    if (!project || busy) return
    if (project.vehicles.some((pv) => ['pre', 'using', 'rsub'].includes(pv.status))) {
      showToast('ยกเลิกไม่ได้ มีรถของโครงการนี้ที่ยังไม่คืน', 'error')
      return
    }
    if (!cancelArmed) {
      setCancelArmed(true)
      return
    }
    setBusy(true)
    try {
      await cancelProject(project.id)
      showToast('ยกเลิกโครงการแล้ว รถถูกปล่อยว่าง', 'success')
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'ยกเลิกโครงการไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CbModal
      title={project ? 'จัดการโครงการ' : 'เปิดโครงการ'}
      wide
      onClose={onClose}
    >
      {project ? (
        <p className="cb-hint cb-mb">
          เพิ่มโครงการโดย: <b>{project.openerName}</b> (ผู้เปิดโครงการ) · สถานะ:{' '}
          <b>{PROJECT_STATUS_META[project.status].label}</b>
          <br />
          ผู้ใช้รถ: {project.vehicles.map((pv) => (
            `${pv.licensePlate} = ${pv.crew.map((member) => member.name).join(', ') || 'ยังไม่เลือก'}`
          )).join(' | ')}
        </p>
      ) : null}
      <div className="cb-grid">
        <div>
          <label>ชื่อโครงการ <em>*</em></label>
          <input value={name} placeholder="ชื่อโครงการ" onChange={(event) => setName(event.target.value)} />
        </div>
        <div>
          <label>SO (ถ้ามี)</label>
          <input value={soNumber} placeholder="ไม่บังคับ เช่น SO-2569-0123" onChange={(event) => setSoNumber(event.target.value)} />
        </div>
        <div>
          <label>วันที่ยืม (เริ่มใช้รถ) <em>*</em></label>
          <input type="date" value={startDate} onChange={(event) => applyDates(event.target.value, endDate)} />
        </div>
        <div>
          <label>วันที่สิ้นสุดการใช้รถ <em>*</em></label>
          <input type="date" value={endDate} onChange={(event) => applyDates(startDate, event.target.value)} />
        </div>
        <div className="cb-full">
          <label>เลือกรถ (เลือกได้มากกว่า 1 คัน) · ดูคิวการใช้งานของแต่ละคันใต้ทะเบียน</label>
          <div className="cb-carg">
            {selectableVehicles.length ? selectableVehicles.map((vehicle) => {
              const conflict = rangeValid ? conflictFor(vehicle.id) : null
              const isSelected = selected.includes(vehicle.id)
              const queue = reservations
                .filter((reservation) => (
                  reservation.vehicleId === vehicle.id
                  && reservation.projectId !== editingProjectId
                  && reservation.effectiveEnd >= today
                ))
                .sort((left, right) => left.startDate.localeCompare(right.startDate))
              return (
                <div
                  key={vehicle.id}
                  className={`cb-car${isSelected ? ' cb-car--sel' : ''}${conflict ? ' cb-car--off' : ''}`}
                  role="button"
                  tabIndex={conflict ? -1 : 0}
                  aria-pressed={isSelected}
                  aria-disabled={Boolean(conflict)}
                  onClick={() => { if (!conflict) toggleVehicle(vehicle.id) }}
                  onKeyDown={(event) => {
                    if (conflict) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      toggleVehicle(vehicle.id)
                    }
                  }}
                >
                  <CarSvg plate={vehicle.licensePlate} />
                  <span className={`cb-badge cb-badge--${conflict ? 'e' : isSelected ? 'p' : 'o'}`}>
                    {conflict ? 'ไม่ว่างช่วงนี้' : isSelected ? 'เลือกแล้ว ✓' : 'ว่าง'}
                  </span>
                  <div className="cb-use">
                    {queue.length ? queue.map((reservation) => (
                      <span
                        key={reservation.projectVehicleId}
                        className={conflict && reservation.projectVehicleId === conflict.projectVehicleId ? 'cb-use-hit' : ''}
                      >
                        ใช้ {shortDate(reservation.startDate)}–{shortDate(reservation.effectiveEnd)} · {reservation.projectName}
                      </span>
                    )) : <span>ยังไม่มีคิวใช้งาน</span>}
                  </div>
                </div>
              )
            }) : <p className="cb-hint">ยังไม่มีรถในระบบ กรุณาเพิ่มรถในเมนู "ข้อมูลรถ" ก่อน</p>}
          </div>
        </div>
        <div className="cb-full">
          <label>ผู้รับผิดชอบโครงการ (เลือก 1 คน) <em>*</em></label>
          {responsibleSelected ? (
            <p className="cb-hint cb-mb" style={{ margin: '4px 0' }}>
              เลือกไว้: <b>{responsibleSelected.name}</b>
              {responsibleSelected.department ? ` · ${responsibleSelected.department}` : ''}
              {' '}
              <button
                type="button"
                className="cb-btn cb-btn--sm cb-btn--ghost"
                onClick={() => setResponsibleUserId('')}
              >
                เปลี่ยน
              </button>
            </p>
          ) : null}
          {!responsibleSelected ? (
            <EmployeeCombo
              employees={employees}
              defaultDepartment={defaultDepartment}
              ariaLabel="ค้นหาผู้รับผิดชอบโครงการ"
              emptyText="ไม่พบผู้รับผิดชอบตามเงื่อนไข"
              onPick={pickResponsible}
            />
          ) : null}
          <small className="cb-hint">
            {responsibleSelected
              ? 'ผู้รับผิดชอบจะเป็นคนเลือกว่ารถแต่ละคันมีใครไปบ้าง (สูงสุด 5 คนต่อคัน) แล้วบันทึกได้ทันที'
              : `พิมพ์ค้นหาแล้วคลิกชื่อเพื่อเลือก${defaultDepartment ? ' — กรองแผนกของคุณไว้ให้ก่อน เปลี่ยนได้ที่ช่องแผนก' : ''}`}
          </small>
        </div>
      </div>
      <div className="cb-bar">
        {project ? (
          <button
            type="button"
            className="cb-btn cb-btn--ghost cb-badt cb-bar-start"
            onClick={() => { void handleCancelProject() }}
            disabled={busy}
          >
            {cancelArmed ? 'กดอีกครั้งเพื่อยืนยันยกเลิก' : 'ยกเลิกโครงการ'}
          </button>
        ) : null}
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={busy}>ปิด</button>
        <button type="button" className="cb-btn" onClick={() => { void handleSave() }} disabled={busy}>
          {busy ? 'กำลังบันทึก...' : project ? 'บันทึกการเปลี่ยนแปลง' : 'เปิดโครงการ'}
        </button>
      </div>
    </CbModal>
  )
}
