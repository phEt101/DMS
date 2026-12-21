import {
  PROJECT_STATUS_META,
  PROJECT_STEPS,
  TRIP_STATUS_META,
  dayCount,
  isProjectCrew,
  projectStepsDone,
  shortDate,
} from '../constants'
import type { CarBookingProject, CarBookingProjectVehicle } from '../types'
import CbModal from './modal'

export default function ProjectDetailModal({
  project,
  userId,
  isSystemAdmin,
  canHr,
  onClose,
  onEditProject,
  onEditTeam,
  onReview,
  onFillTrip,
}: {
  project: CarBookingProject
  userId: number
  isSystemAdmin: boolean
  canHr: boolean
  onClose: () => void
  onEditProject: () => void
  onEditTeam: () => void
  onReview: (pv: CarBookingProjectVehicle) => void
  onFillTrip: (pv: CarBookingProjectVehicle) => void
}) {
  const statusMeta = PROJECT_STATUS_META[project.status]
  const isOpener = isSystemAdmin || project.openerUserId === userId
  const isResponsible = isSystemAdmin || project.responsibleUserId === userId
  const stepsDone = projectStepsDone(project)
  const crewCount = new Set(project.vehicles.flatMap((pv) => pv.crew.map((member) => member.userId))).size
  const reviewLabel = (pv: CarBookingProjectVehicle) =>
    canHr && (pv.status === 'pre' || pv.status === 'rsub') ? 'ตรวจสอบ / อนุมัติ' : 'ดูข้อมูล'

  return (
    <CbModal
      title={project.name}
      subtitle={<span className={`cb-badge cb-badge--${statusMeta.tone}`}>{statusMeta.label}</span>}
      wide
      onClose={onClose}
    >
      <div className="cb-stp">
        {PROJECT_STEPS.map((label, index) => (
          <div key={label} className={index < stepsDone ? 'cb-on' : ''}>{label}</div>
        ))}
      </div>
      <div className="cb-dg">
        <div><small>เลข SO</small><b>{project.soNumber || '-'}</b></div>
        <div><small>วันที่ใช้รถ</small><b>{shortDate(project.startDate)}–{shortDate(project.endDate)} ({dayCount(project.startDate, project.endDate)} วัน)</b></div>
        <div><small>ผู้เปิดโครงการ</small><b>{project.openerName}</b></div>
        <div><small>ผู้รับผิดชอบ</small><b>{project.responsibleName}</b></div>
      </div>

      <div className="cb-box">
        <h4>รถและผู้ใช้รถ ({project.vehicles.length} คัน · {crewCount} คน)</h4>
        {project.vehicles.map((pv) => {
          const tripMeta = TRIP_STATUS_META[pv.status]
          const crewNames = pv.crew.map((member) => member.name).join(', ')
          const canFillPre = project.status === 'active' && pv.status === 'new' && (isSystemAdmin || isProjectCrew(project, userId))
          return (
            <div className="cb-pvrow" key={pv.id}>
              <div>
                <b>🚗 {pv.licensePlate}</b>{' '}
                {project.status === 'active' ? (
                  <span className={`cb-badge cb-badge--${tripMeta.tone}`}>{tripMeta.label}</span>
                ) : null}
                <br />
                <small className="cb-hint">{crewNames || 'ยังไม่ได้เลือกผู้ใช้รถ'}</small>
              </div>
              <div>
                {canFillPre ? (
                  <button type="button" className="cb-btn cb-btn--sm" onClick={() => onFillTrip(pv)}>
                    กรอกข้อมูลก่อนเดินทาง
                  </button>
                ) : null}
                {project.status === 'active' && pv.status !== 'new' ? (
                  <button type="button" className="cb-btn cb-btn--sm cb-btn--ghost" onClick={() => onReview(pv)}>
                    {reviewLabel(pv)}
                  </button>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>

      <div className="cb-bar">
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose}>ปิด</button>
        {isResponsible && project.status !== 'cancelled' ? (
          <button type="button" className="cb-btn" onClick={onEditTeam}>✎ แก้ไขผู้ใช้รถ</button>
        ) : null}
        {isOpener && project.status !== 'cancelled' ? (
          <button type="button" className="cb-btn cb-btn--ghost" onClick={onEditProject}>✎ แก้ไขโครงการ</button>
        ) : null}
      </div>
    </CbModal>
  )
}
