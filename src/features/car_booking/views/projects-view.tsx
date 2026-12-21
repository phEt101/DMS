import type { ReactNode } from 'react'
import {
  PROJECT_STATUS_META,
  TRIP_STATUS_META,
  projectCarsText,
  shortDate,
  uniqueCrew,
} from '../constants'
import type { CarBookingProject } from '../types'

export default function ProjectsView({
  projects,
  userId,
  isSystemAdmin,
  canHr,
  canOpenProject,
  onOpenProjectForm,
  onOpenProjectDetail,
  onOpenTeam,
  onOpenProjectFormFor,
  onFillTrip,
  onReview,
  onNavigateReport,
}: {
  projects: CarBookingProject[]
  userId: number
  isSystemAdmin: boolean
  canHr: boolean
  canOpenProject: boolean
  onOpenProjectForm: () => void
  onOpenProjectDetail: (projectId: number) => void
  onOpenTeam: (projectId: number) => void
  onOpenProjectFormFor: (projectId: number) => void
  onFillTrip: (projectId: number, projectVehicleId: number, kind: 'pre' | 'return') => void
  onReview: (projectId: number, projectVehicleId: number) => void
  onNavigateReport: () => void
}) {
  return (
    <div>
      <div className="cb-bar" style={{ margin: '0 0 14px', justifyContent: 'flex-start' }}>
        {canOpenProject ? (
          <button type="button" className="cb-btn" onClick={onOpenProjectForm}>＋ เปิดโครงการ</button>
        ) : null}
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onNavigateReport}>ดูรายงาน</button>
      </div>
      {projects.length ? (
        <div className="cb-cards">
          {projects.map((project) => {
            const statusMeta = PROJECT_STATUS_META[project.status]
            const isOpener = isSystemAdmin || project.openerUserId === userId
            const isResponsible = isSystemAdmin || project.responsibleUserId === userId
            const members = Array.from(new Set([
              project.responsibleName,
              ...uniqueCrew(project).map((member) => member.name),
            ]))
            return (
              <div
                className="cb-card"
                key={project.id}
                onClick={() => onOpenProjectDetail(project.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => { if (event.key === 'Enter') onOpenProjectDetail(project.id) }}
              >
                <div className="cb-top">
                  <div className="cb-ic">📁</div>
                  <span className={`cb-badge cb-badge--${statusMeta.tone}`}>{statusMeta.label}</span>
                </div>
                <h3>{project.name}{project.soNumber ? ` · ${project.soNumber}` : ''}</h3>
                <p>รถ: <b>{projectCarsText(project)}</b> · ใช้รถ <b>{shortDate(project.startDate)}–{shortDate(project.endDate)}</b></p>
                <p>ผู้รับผิดชอบ: <b>{project.responsibleName}</b> · เพิ่มโครงการโดย: <b>{project.openerName}</b> (ผู้เปิดโครงการ)</p>

                {project.status === 'active' ? (
                  project.vehicles.map((pv) => {
                    const tripMeta = TRIP_STATUS_META[pv.status]
                    const isCrew = isSystemAdmin || pv.crew.some((member) => member.userId === userId)
                    const crewNames = pv.crew.map((member) => member.name).join(', ')
                    let action: ReactNode = null
                    if (isCrew && pv.status === 'new') {
                      action = (
                        <button
                          type="button"
                          className="cb-btn cb-btn--sm"
                          onClick={(event) => { event.stopPropagation(); onFillTrip(project.id, pv.id, 'pre') }}
                        >
                          กรอกข้อมูลก่อนเดินทาง
                        </button>
                      )
                    } else if (isCrew && pv.status === 'using') {
                      action = (
                        <button
                          type="button"
                          className="cb-btn cb-btn--sm"
                          onClick={(event) => { event.stopPropagation(); onFillTrip(project.id, pv.id, 'return') }}
                        >
                          กรอกข้อมูลคืนรถ
                        </button>
                      )
                    } else if (pv.status !== 'new') {
                      const hrReview = canHr && (pv.status === 'pre' || pv.status === 'rsub')
                      action = (
                        <button
                          type="button"
                          className={`cb-btn cb-btn--sm${hrReview ? '' : ' cb-btn--ghost'}`}
                          onClick={(event) => { event.stopPropagation(); onReview(project.id, pv.id) }}
                        >
                          {hrReview ? 'ตรวจสอบ / อนุมัติ' : 'ดูข้อมูล'}
                        </button>
                      )
                    }
                    return (
                      <div className="cb-cr" key={pv.id}>
                        <b>{pv.licensePlate}</b>{' '}
                        <span className={`cb-badge cb-badge--${tripMeta.tone}`}>{tripMeta.label}</span>
                        <br />
                        <small className="cb-hint">ผู้ใช้รถ: {crewNames || '-'}</small>
                        {action ? <div style={{ marginTop: 6 }}>{action}</div> : null}
                      </div>
                    )
                  })
                ) : (
                  <p>ผู้ใช้รถ: {members.join(', ')}</p>
                )}

                {isResponsible && project.status === 'waiting_team' ? (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="cb-btn cb-btn--sm"
                      onClick={(event) => { event.stopPropagation(); onOpenTeam(project.id) }}
                    >
                      เลือกผู้ใช้รถแต่ละคัน
                    </button>
                  </div>
                ) : null}
                {isOpener && project.status !== 'cancelled' ? (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="cb-btn cb-btn--sm cb-btn--ghost"
                      onClick={(event) => { event.stopPropagation(); onOpenProjectFormFor(project.id) }}
                    >
                      แก้ไข / ยกเลิกโครงการ
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
          ยังไม่มีโครงการ กด "เปิดโครงการ"
        </div>
      )}
    </div>
  )
}
