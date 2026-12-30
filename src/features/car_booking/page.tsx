import { useCallback, useEffect, useRef, useState } from 'react'
import type { Translations } from '../../locales'
import type { PageKey } from '../../services/routes/pageTypes'
import { useAuth } from '../auth/hooks/use-auth'
import { canViewModule, hasPermission } from '../auth/permissions'
import ProjectDetailModal from './components/project-detail-modal'
import ProjectFormModal from './components/project-form-modal'
import TeamModal from './components/team-modal'
import TripFormModal from './components/trip-form-modal'
import TripReviewModal from './components/trip-review-modal'
import {
  carBookingChangedEvent,
  fetchCalendar,
  fetchEmployees,
  fetchProjects,
  fetchVehicles,
} from './services/car-booking.service'
import type {
  CarBookingEmployee,
  CarBookingProject,
  CarBookingReservation,
  CarBookingVehicleStatus,
} from './types'
import CalendarView from './views/calendar-view'
import HrView from './views/hr-view'
import ProjectsView from './views/projects-view'
import ReportView from './views/report-view'
import VehiclesView from './views/vehicles-view'
import '../doc/documents.css'
import './style.css'
import { getCompanyFullName } from '../company-name'

export type CarBookingMode = 'projects' | 'calendar' | 'hr-check' | 'report' | 'vehicles'

type ModalState =
  | { type: 'project-form'; projectId: number | null }
  | { type: 'project-detail'; projectId: number }
  | { type: 'team'; projectId: number }
  | { type: 'trip-form'; projectId: number; projectVehicleId: number; kind: 'pre' | 'return' }
  | { type: 'review'; projectId: number; projectVehicleId: number }
  | null

const PAGE_META: Record<CarBookingMode, { title: string; subtitle: string }> = {
  projects: {
    title: 'โครงการจองรถ',
    subtitle: 'ผู้เปิดโครงการเปิดโครงการ → ผู้รับผิดชอบเลือกผู้ใช้รถแต่ละคัน → กรอกก่อนเดินทาง → HR ตรวจ → คืนรถ → HR รับกุญแจและอนุมัติ',
  },
  calendar: { title: 'ปฏิทินรถ', subtitle: 'ดูว่ารถคันไหนว่างหรือถูกใช้วันไหน' },
  'hr-check': { title: 'รอ HR ตรวจ', subtitle: 'ข้อมูลก่อนเดินทางและการคืนรถที่รอ HR ตรวจสอบและอนุมัติ' },
  report: { title: 'รายงานสรุปการใช้รถ', subtitle: 'ผู้รับผิดชอบทุกคนในโครงการเห็นการใช้รถของกันและกัน' },
  vehicles: { title: 'ข้อมูลรถ', subtitle: 'รายการรถ สถานะวันนี้ และคิวถัดไป' },
}

export default function CarBookingPage({
  translations: _translations,
  language: _language,
  mode,
  onNavigate: _onNavigate,
}: {
  translations: Translations
  language?: 'th' | 'en'
  mode: CarBookingMode
  onNavigate?: (page: PageKey) => void
}) {
  const { user } = useAuth()
  const userId = user?.id ?? 0
  const isSystemAdmin = Boolean(user?.isSystemAdmin)
  const canHr = Boolean(user && canViewModule(user, 'car_booking_hr_check'))
  const canManageVehicles = Boolean(user && canViewModule(user, 'car_booking_vehicles'))
  const canOpenProject = Boolean(user && (user.isSystemAdmin || hasPermission(user, 'เปิดโครงการจองรถ')))

  const [projects, setProjects] = useState<CarBookingProject[]>([])
  const [employees, setEmployees] = useState<CarBookingEmployee[]>([])
  const [vehicles, setVehicles] = useState<CarBookingVehicleStatus[]>([])
  const [reservations, setReservations] = useState<CarBookingReservation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<ModalState>(null)

  const load = useCallback(async () => {
    try {
      const [nextProjects, nextVehicles, calendar, nextEmployees] = await Promise.all([
        fetchProjects(),
        fetchVehicles(),
        fetchCalendar(),
        fetchEmployees(),
      ])
      setProjects(nextProjects)
      setVehicles(nextVehicles)
      setReservations(calendar.reservations)
      setEmployees(nextEmployees)
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Real-time: refresh on car-booking changes, when the window regains focus or the tab
  // becomes visible. Skip while a modal is open so a half-filled form is not reset.
  const modalOpenRef = useRef(false)
  useEffect(() => {
    modalOpenRef.current = modal !== null
  }, [modal])
  useEffect(() => {
    const refreshQuietly = () => {
      if (document.hidden || modalOpenRef.current) return
      void load()
    }
    window.addEventListener(carBookingChangedEvent, refreshQuietly)
    window.addEventListener('focus', refreshQuietly)
    document.addEventListener('visibilitychange', refreshQuietly)
    return () => {
      window.removeEventListener(carBookingChangedEvent, refreshQuietly)
      window.removeEventListener('focus', refreshQuietly)
      document.removeEventListener('visibilitychange', refreshQuietly)
    }
  }, [load])

  const findProject = (projectId: number) => projects.find((project) => project.id === projectId) ?? null
  const findTripVehicle = (projectId: number, projectVehicleId: number) => (
    findProject(projectId)?.vehicles.find((pv) => pv.id === projectVehicleId) ?? null
  )

  const projectFormTarget = modal?.type === 'project-form'
    ? (modal.projectId === null ? null : findProject(modal.projectId))
    : undefined
  const teamProject = modal?.type === 'team' ? findProject(modal.projectId) : null
  const detailProject = modal?.type === 'project-detail' ? findProject(modal.projectId) : null
  const tripProject = modal?.type === 'trip-form' ? findProject(modal.projectId) : null
  const tripVehicle = modal?.type === 'trip-form' ? findTripVehicle(modal.projectId, modal.projectVehicleId) : null
  const reviewProject = modal?.type === 'review' ? findProject(modal.projectId) : null
  const reviewVehicle = modal?.type === 'review' ? findTripVehicle(modal.projectId, modal.projectVehicleId) : null

  const meta = PAGE_META[mode]
  const companyName = getCompanyFullName(user?.company?.name, _language)

  return (
    <section className="feature-page feature-page--wide documents-page car-booking-page">
      <p className="feature-kicker">จองรถ</p>
      <div className="documents-heading">
        <div>
          <h1>{meta.title}</h1>
          <span>{meta.subtitle}</span>
        </div>
        {mode === 'projects' && canOpenProject ? (
          <button
            type="button"
            className="documents-primary"
            onClick={() => setModal({ type: 'project-form', projectId: null })}
          >
            ＋ เปิดโครงการ
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>กำลังโหลดข้อมูล...</div>
      ) : error ? (
        <div className="cb-box cb-box--danger">
          <p>{error}</p>
          <button
            type="button"
            className="cb-btn cb-btn--sm cb-btn--ghost"
            onClick={() => { setLoading(true); setError(''); void load() }}
          >
            ลองใหม่
          </button>
        </div>
      ) : (
        <>
          {mode === 'projects' ? (
            <ProjectsView
              projects={projects}
              userId={userId}
              isSystemAdmin={isSystemAdmin}
              canHr={canHr}
              onOpenProjectDetail={(projectId) => setModal({ type: 'project-detail', projectId })}
              onOpenTeam={(projectId) => setModal({ type: 'team', projectId })}
              onOpenProjectFormFor={(projectId) => setModal({ type: 'project-form', projectId })}
              onFillTrip={(projectId, projectVehicleId, kind) => setModal({ type: 'trip-form', projectId, projectVehicleId, kind })}
              onReview={(projectId, projectVehicleId) => setModal({ type: 'review', projectId, projectVehicleId })}
            />
          ) : null}
          {mode === 'calendar' ? (
            <CalendarView vehicles={vehicles} reservations={reservations} projects={projects} />
          ) : null}
          {mode === 'hr-check' ? (
            <HrView
              projects={projects}
              canHr={canHr}
              onReview={(projectId, projectVehicleId) => setModal({ type: 'review', projectId, projectVehicleId })}
            />
          ) : null}
          {mode === 'report' ? <ReportView projects={projects} companyName={companyName} /> : null}
          {mode === 'vehicles' ? (
            <VehiclesView vehicles={vehicles} canManage={canManageVehicles} refresh={load} />
          ) : null}
        </>
      )}

      {modal?.type === 'project-form' && (modal.projectId === null || projectFormTarget) ? (
        <ProjectFormModal
          key={`project-form-${modal.projectId ?? 'new'}`}
          project={projectFormTarget ?? null}
          employees={employees}
          vehicles={vehicles}
          reservations={reservations}
          refresh={load}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.type === 'team' && teamProject ? (
        <TeamModal
          key={`team-${teamProject.id}`}
          project={teamProject}
          employees={employees}
          refresh={load}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.type === 'project-detail' && detailProject ? (
        <ProjectDetailModal
          project={detailProject}
          userId={userId}
          isSystemAdmin={isSystemAdmin}
          canHr={canHr}
          onClose={() => setModal(null)}
          onEditProject={() => setModal({ type: 'project-form', projectId: detailProject.id })}
          onEditTeam={() => setModal({ type: 'team', projectId: detailProject.id })}
          onFillTrip={(pv) => setModal({ type: 'trip-form', projectId: detailProject.id, projectVehicleId: pv.id, kind: 'pre' })}
          onReview={(pv) => setModal({ type: 'review', projectId: detailProject.id, projectVehicleId: pv.id })}
        />
      ) : null}

      {modal?.type === 'trip-form' && tripProject && tripVehicle ? (
        <TripFormModal
          key={`trip-${tripVehicle.id}-${modal.kind}`}
          project={tripProject}
          pv={tripVehicle}
          kind={modal.kind}
          projects={projects}
          refresh={load}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.type === 'review' && reviewProject && reviewVehicle ? (
        <TripReviewModal
          key={`review-${reviewVehicle.id}`}
          project={reviewProject}
          pv={reviewVehicle}
          userId={userId}
          isSystemAdmin={isSystemAdmin}
          canHr={canHr}
          refresh={load}
          onClose={() => setModal(null)}
          onBackToProject={() => setModal({ type: 'project-detail', projectId: reviewProject.id })}
          onEdit={() => setModal({
            type: 'trip-form',
            projectId: reviewProject.id,
            projectVehicleId: reviewVehicle.id,
            kind: reviewVehicle.status === 'pre' ? 'pre' : 'return',
          })}
          onFillReturn={() => setModal({
            type: 'trip-form',
            projectId: reviewProject.id,
            projectVehicleId: reviewVehicle.id,
            kind: 'return',
          })}
        />
      ) : null}
    </section>
  )
}
