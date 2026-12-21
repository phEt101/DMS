import { useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import { CREW_MAX, projectCarsText, shortDate } from '../constants'
import { updateCrew } from '../services/car-booking.service'
import type { CarBookingEmployee, CarBookingProject } from '../types'
import CbAvatar from './avatar'
import CbModal from './modal'

type Person = { id: number; name: string; code: string }

export default function TeamModal({
  project,
  employees,
  refresh,
  onClose,
}: {
  project: CarBookingProject
  employees: CarBookingEmployee[]
  refresh: () => Promise<void>
  onClose: () => void
}) {
  const { showToast } = useToast()
  const [assignments, setAssignments] = useState<Record<number, number[]>>(() => {
    const map: Record<number, number[]> = {}
    project.vehicles.forEach((pv) => { map[pv.id] = pv.crew.map((member) => member.userId) })
    const hasResponsible = Object.values(map).some((list) => list.includes(project.responsibleUserId))
    const editable = project.vehicles.find((pv) => pv.status === 'new')
    if (!hasResponsible && editable && (map[editable.id]?.length ?? 0) < CREW_MAX) {
      map[editable.id] = [project.responsibleUserId, ...(map[editable.id] ?? [])]
    }
    return map
  })
  const [queries, setQueries] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)

  const personOf = (userId: number): Person => {
    const employee = employees.find((item) => item.id === userId)
    if (employee) return { id: employee.id, name: employee.name, code: employee.employeeCode ?? '' }
    for (const pv of project.vehicles) {
      const member = pv.crew.find((item) => item.userId === userId)
      if (member) return { id: member.userId, name: member.name, code: member.employeeCode ?? '' }
    }
    if (userId === project.responsibleUserId) return { id: userId, name: project.responsibleName, code: '' }
    return { id: userId, name: `#${userId}`, code: '' }
  }

  const addUser = (projectVehicleId: number, userId: number) => {
    const alreadyOtherCar = Object.entries(assignments).some(([pvId, list]) => (
      Number(pvId) !== projectVehicleId && list.includes(userId)
    ))
    if (alreadyOtherCar) { showToast('คนนี้อยู่ในรถอีกคันแล้ว', 'error'); return }
    const list = assignments[projectVehicleId] ?? []
    if (list.length >= CREW_MAX) { showToast(`เลือกได้สูงสุด ${CREW_MAX} คน`, 'error'); return }
    if (list.includes(userId)) return
    setAssignments((previous) => ({ ...previous, [projectVehicleId]: [...list, userId] }))
    setQueries((previous) => ({ ...previous, [projectVehicleId]: '' }))
  }

  const removeUser = (projectVehicleId: number, index: number) => {
    setAssignments((previous) => ({
      ...previous,
      [projectVehicleId]: (previous[projectVehicleId] ?? []).filter((_, itemIndex) => itemIndex !== index),
    }))
  }

  const handleSubmit = async () => {
    if (busy) return
    const payload = project.vehicles.map((pv) => ({
      projectVehicleId: pv.id,
      userIds: assignments[pv.id] ?? [],
    }))
    if (payload.some((item) => !item.userIds.length)) {
      showToast('ทุกคันต้องมีผู้ใช้รถอย่างน้อย 1 คน', 'error')
      return
    }
    setBusy(true)
    try {
      await updateCrew(project.id, payload)
      showToast('บันทึกผู้ใช้รถแล้ว ผู้ใช้รถกรอกข้อมูลก่อนเดินทางได้เลย', 'success')
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'บันทึกผู้ใช้รถไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CbModal title="เลือกผู้ใช้รถแต่ละคัน" wide onClose={onClose}>
      <div className="cb-box">
        <h4>{project.name}{project.soNumber ? ` · ${project.soNumber}` : ''}</h4>
        <p>รถ: <b>{projectCarsText(project)}</b> · ใช้รถ <b>{shortDate(project.startDate)}–{shortDate(project.endDate)}</b></p>
        <p>ผู้รับผิดชอบ: <b>{project.responsibleName}</b> · เพิ่มโครงการโดย: <b>{project.openerName}</b> (ผู้เปิดโครงการ)</p>
      </div>
      <p className="cb-hint cb-mb">
        คนหนึ่งคนอยู่ได้คันเดียว ทุกคันต้องมีผู้ใช้อย่างน้อย 1 คน คนในรายชื่อของรถคันนั้นจะกรอกข้อมูลก่อนเดินทางและตอนคืนรถได้
      </p>
      <div className="cb-grid">
        {project.vehicles.map((pv) => {
          const list = assignments[pv.id] ?? []
          const locked = pv.status !== 'new'
          const query = (queries[pv.id] ?? '').trim().toLowerCase()
          const candidates = locked ? [] : employees.filter((employee) => (
            !list.includes(employee.id)
            && !project.vehicles.some((other) => other.id !== pv.id && (assignments[other.id] ?? []).includes(employee.id))
            && `${employee.name} ${employee.employeeCode ?? ''} ${employee.department ?? ''}`.toLowerCase().includes(query)
          ))
          return (
            <div className="cb-full" key={pv.id}>
              <div className="cb-label">
                ผู้ใช้รถ {pv.licensePlate} (สูงสุด {CREW_MAX} คน){' '}
                <span className="cb-count">({list.length}/{CREW_MAX} คน)</span>
              </div>
              <div className="cb-chips">
                {list.length ? list.map((userId, index) => {
                  const person = personOf(userId)
                  return (
                    <span className="cb-chip" key={userId}>
                      <CbAvatar userId={userId} name={person.name} small />
                      <span>{person.name} {person.code ? <small>{person.code}</small> : null}</span>
                      {!locked ? (
                        <button
                          type="button"
                          onClick={() => removeUser(pv.id, index)}
                          aria-label={`นำ ${person.name} ออกจากรถ ${pv.licensePlate}`}
                        >
                          ✕
                        </button>
                      ) : null}
                    </span>
                  )
                }) : <span className="cb-hint">ยังไม่ได้เลือก</span>}
              </div>
              {locked ? (
                <p className="cb-hint">รถคันนี้เริ่มกรอกข้อมูลใช้รถแล้ว แก้รายชื่อไม่ได้</p>
              ) : (
                <div className="cb-combo">
                  <input
                    autoComplete="off"
                    aria-label={`ค้นหาผู้ใช้รถ ${pv.licensePlate}`}
                    placeholder="พิมพ์ค้นหาชื่อ รหัส หรือแผนก"
                    value={queries[pv.id] ?? ''}
                    onChange={(event) => setQueries((previous) => ({ ...previous, [pv.id]: event.target.value }))}
                  />
                  <div className="cb-dd" role="listbox">
                    {list.length >= CREW_MAX ? (
                      <div className="cb-dd-empty">เลือกครบ {CREW_MAX} คนแล้ว</div>
                    ) : candidates.length ? candidates.map((employee) => (
                      <div
                        key={employee.id}
                        className="cb-dd-item"
                        role="option"
                        aria-selected={false}
                        onMouseDown={(event) => { event.preventDefault(); addUser(pv.id, employee.id) }}
                      >
                        <CbAvatar userId={employee.id} name={employee.name} />
                        <span>
                          <b>{employee.name}</b>
                          <br />
                          <small>{[employee.employeeCode, employee.department].filter(Boolean).join(' · ') || '-'}</small>
                        </span>
                      </div>
                    )) : <div className="cb-dd-empty">ไม่พบรายชื่อ</div>}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="cb-bar">
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={busy}>ปิด</button>
        <button type="button" className="cb-btn" onClick={() => { void handleSubmit() }} disabled={busy}>
          {busy ? 'กำลังบันทึก...' : 'บันทึกรายชื่อผู้ใช้รถ'}
        </button>
      </div>
    </CbModal>
  )
}
