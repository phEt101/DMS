import { TRIP_STATUS_META, shortDate } from '../constants'
import type { CarBookingProject, CarBookingProjectVehicle } from '../types'

type PendingItem = { project: CarBookingProject; pv: CarBookingProjectVehicle }

export default function HrView({
  projects,
  canHr,
  onReview,
}: {
  projects: CarBookingProject[]
  canHr: boolean
  onReview: (projectId: number, projectVehicleId: number) => void
}) {
  if (!canHr) {
    return (
      <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
        หน้านี้สำหรับผู้มีสิทธิ์ตรวจรถ (HR)
      </div>
    )
  }

  const pending: PendingItem[] = []
  for (const project of projects) {
    if (project.status === 'cancelled') continue
    for (const pv of project.vehicles) {
      if (pv.status === 'pre' || pv.status === 'rsub') pending.push({ project, pv })
    }
  }

  if (!pending.length) {
    return (
      <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
        ไม่มีรายการรอตรวจ
      </div>
    )
  }

  return (
    <div className="cb-cards">
      {pending.map(({ project, pv }) => {
        const statusMeta = TRIP_STATUS_META[pv.status]
        return (
          <div
            className="cb-card"
            key={pv.id}
            onClick={() => onReview(project.id, pv.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter') onReview(project.id, pv.id) }}
          >
            <div className="cb-top">
              <div className="cb-ic">🚗</div>
              <span className={`cb-badge cb-badge--${statusMeta.tone}`}>{statusMeta.label}</span>
            </div>
            <h3>{pv.licensePlate} · {project.name}</h3>
            <p>ใช้รถ {shortDate(project.startDate)}–{shortDate(project.endDate)} · ปลายทาง {pv.destination ?? '-'}</p>
            <p>ผู้ใช้รถ: {pv.crew.map((member) => member.name).join(', ') || '-'}</p>
            <p>
              {pv.status === 'pre'
                ? `กรอกก่อนเดินทางโดย ${pv.preFilledByName ?? '-'}`
                : `กรอกคืนรถโดย ${pv.returnFilledByName ?? '-'}`}
            </p>
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="cb-btn cb-btn--sm"
                onClick={(event) => { event.stopPropagation(); onReview(project.id, pv.id) }}
              >
                ตรวจสอบ / อนุมัติ
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
