import { useEffect, useRef, useState, type ReactNode } from 'react'

// จำค่าที่ผู้ใช้ตั้งไว้ (ขอบเขต/ตัวกรอง/มุมมอง/หน้า) ต่อ user id — กลับมาจากหน้าไหนหรือออกจากระบบแล้วเข้าใหม่
// ก็ยังแสดงตามที่ค้างไว้จนกว่าผู้ใช้จะเปลี่ยนเอง
const STORAGE_KEY = 'car-booking-projects-view'

function loadSavedState(userId: number): Partial<{
  scope: 'mine' | 'all'
  layout: 'grid' | 'list'
  filter: ProjectFilter
  projectStatus: ProjectStatusFilter
  tripStatus: TripStatusFilter
  vehicleFilter: VehicleFilter
  dateFrom: string
  dateTo: string
  search: string
  page: number
  pageSize: number
}> {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}:${userId}`)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}
import {
  FaFileLines,
  FaFilter,
  FaList,
  FaMagnifyingGlass,
  FaTableCellsLarge,
  FaUser,
  FaUsers,
} from 'react-icons/fa6'
import { PaginationFooter } from '../../../components/pagination-footer'
import {
  PROJECT_STATUS_META,
  TRIP_STATUS_META,
  shortDate,
} from '../constants'
import type { CarBookingProject, CarBookingProjectVehicle } from '../types'
import CbAvatar from '../components/avatar'

type ProjectFilter = 'all' | 'todo' | 'run' | 'done'
type ProjectStatusFilter = 'all' | CarBookingProject['status']
type TripStatusFilter = 'all' | CarBookingProjectVehicle['status']
type VehicleFilter = 'all' | string

export default function ProjectsView({
  projects,
  userId,
  isSystemAdmin,
  canHr,
  onOpenProjectDetail,
  onOpenTeam,
  onOpenProjectFormFor,
  onFillTrip,
  onReview,
}: {
  projects: CarBookingProject[]
  userId: number
  isSystemAdmin: boolean
  canHr: boolean
  onOpenProjectDetail: (projectId: number) => void
  onOpenTeam: (projectId: number) => void
  onOpenProjectFormFor: (projectId: number) => void
  onFillTrip: (projectId: number, projectVehicleId: number, kind: 'pre' | 'return') => void
  onReview: (projectId: number, projectVehicleId: number) => void
}) {
  const saved = loadSavedState(userId)
  const [scope, setScope] = useState<'mine' | 'all'>(saved.scope ?? 'mine')
  const [layout, setLayout] = useState<'grid' | 'list'>(saved.layout ?? 'grid')
  const [filter, setFilter] = useState<ProjectFilter>(saved.filter ?? 'all')
  const [projectStatus, setProjectStatus] = useState<ProjectStatusFilter>(saved.projectStatus ?? 'all')
  const [draftProjectStatus, setDraftProjectStatus] = useState<ProjectStatusFilter>(saved.projectStatus ?? 'all')
  const [tripStatus, setTripStatus] = useState<TripStatusFilter>(saved.tripStatus ?? 'all')
  const [draftTripStatus, setDraftTripStatus] = useState<TripStatusFilter>(saved.tripStatus ?? 'all')
  const [vehicleFilter, setVehicleFilter] = useState<VehicleFilter>(saved.vehicleFilter ?? 'all')
  const [draftVehicleFilter, setDraftVehicleFilter] = useState<VehicleFilter>(saved.vehicleFilter ?? 'all')
  const [dateFrom, setDateFrom] = useState(saved.dateFrom ?? '')
  const [draftDateFrom, setDraftDateFrom] = useState(saved.dateFrom ?? '')
  const [dateTo, setDateTo] = useState(saved.dateTo ?? '')
  const [draftDateTo, setDraftDateTo] = useState(saved.dateTo ?? '')
  const [search, setSearch] = useState(saved.search ?? '')
  const [filterOpen, setFilterOpen] = useState(false)
  const [page, setPage] = useState(saved.page ?? 1)
  const [pageSize, setPageSize] = useState(saved.pageSize ?? 10)
  const filterRef = useRef<HTMLDivElement>(null)

  // บันทึกทุกครั้งที่ผู้ใช้เปลี่ยนค่า — เป็นตัวเดียวที่ทำให้ค่าค้างอยู่
  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}:${userId}`, JSON.stringify({
        scope, layout, filter, projectStatus, tripStatus, vehicleFilter,
        dateFrom, dateTo, search, page, pageSize,
      }))
    } catch {
      // ไม่มีพื้นที่เก็บ (เช่น private mode) ก็ข้าม ไม่ให้พังหน้า
    }
  }, [userId, scope, layout, filter, projectStatus, tripStatus, vehicleFilter, dateFrom, dateTo, search, page, pageSize])

  useEffect(() => {
    if (!filterOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!filterRef.current?.contains(event.target as Node)) setFilterOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [filterOpen])

  useEffect(() => {
    setPage(1)
  }, [filter, projectStatus, tripStatus, vehicleFilter, dateFrom, dateTo, scope, search])

  const isDone = (project: CarBookingProject) => (
    project.status === 'cancelled'
    || (project.vehicles.length > 0 && project.vehicles.every((vehicle) => vehicle.status === 'done'))
  )
  const needsAction = (project: CarBookingProject) => {
    if (project.status === 'waiting_team') {
      return isSystemAdmin || project.responsibleUserId === userId
    }
    if (project.status !== 'active') return false
    return project.vehicles.some((vehicle) => (
      ((isSystemAdmin || vehicle.crew.some((member) => member.userId === userId))
        && (vehicle.status === 'new' || vehicle.status === 'using'))
      || (canHr && (vehicle.status === 'pre' || vehicle.status === 'rsub'))
    ))
  }

  // โครงการที่เกี่ยวข้องกับฉัน: ผู้เปิด / ผู้รับผิดชอบ / ผู้ใช้รถ (เหมือนปุ่มสลับของหน้าเอกสารรายบุคคล)
  const isRelated = (project: CarBookingProject) => (
    project.openerUserId === userId
    || project.responsibleUserId === userId
    || project.vehicles.some((vehicle) => vehicle.crew.some((member) => member.userId === userId))
  )

  const vehicleOptions = Array.from(new Map(
    projects.flatMap((project) => project.vehicles).map((vehicle) => [String(vehicle.vehicleId), vehicle.licensePlate]),
  ).entries()).sort((a, b) => a[1].localeCompare(b[1], 'th'))

  const matchesVehicle = (project: CarBookingProject) => {
    if (vehicleFilter === 'all') return true
    return project.vehicles.some((vehicle) => String(vehicle.vehicleId) === vehicleFilter)
  }
  const matchesDates = (project: CarBookingProject) => (
    (!dateFrom || project.endDate >= dateFrom) && (!dateTo || project.startDate <= dateTo)
  )
  const matchesTripStatus = (project: CarBookingProject) => {
    if (tripStatus === 'all') return true
    return project.vehicles.some((vehicle) => vehicle.status === tripStatus)
  }

  const query = search.trim().toLocaleLowerCase('th')
  const scopedProjects = projects.filter((project) => scope === 'all' || isRelated(project))
  const searchedProjects = scopedProjects.filter((project) => {
    const statusMatches = projectStatus === 'all' || project.status === projectStatus
    const searchMatches = !query || [
      project.name,
      project.soNumber,
      project.openerName,
      project.responsibleName,
      ...project.vehicles.flatMap((vehicle) => [
        vehicle.licensePlate,
        ...vehicle.crew.map((member) => member.name),
      ]),
    ].some((value) => String(value ?? '').toLocaleLowerCase('th').includes(query))
    return statusMatches && searchMatches && matchesVehicle(project) && matchesDates(project) && matchesTripStatus(project)
  })

  const counts = {
    all: searchedProjects.length,
    todo: searchedProjects.filter(needsAction).length,
    run: searchedProjects.filter((project) => !isDone(project) && !needsAction(project)).length,
    done: searchedProjects.filter(isDone).length,
  }
  const filteredProjects = searchedProjects
    .filter((project) => (
      filter === 'all'
      || (filter === 'todo' && needsAction(project))
      || (filter === 'run' && !isDone(project) && !needsAction(project))
      || (filter === 'done' && isDone(project))
    ))
    .sort((a, b) => Number(needsAction(b)) - Number(needsAction(a)))
  const totalPages = Math.max(Math.ceil(filteredProjects.length / pageSize), 1)
  const safePage = Math.min(page, totalPages)
  const visibleProjects = filteredProjects.slice((safePage - 1) * pageSize, safePage * pageSize)
  const activeFilterCount = (
    (projectStatus === 'all' ? 0 : 1)
    + (tripStatus === 'all' ? 0 : 1)
    + (vehicleFilter === 'all' ? 0 : 1)
    + (dateFrom ? 1 : 0)
    + (dateTo ? 1 : 0)
  )

  const openFilter = () => {
    setDraftProjectStatus(projectStatus)
    setDraftTripStatus(tripStatus)
    setDraftVehicleFilter(vehicleFilter)
    setDraftDateFrom(dateFrom)
    setDraftDateTo(dateTo)
    setFilterOpen((open) => !open)
  }
  const applyFilter = () => {
    setProjectStatus(draftProjectStatus)
    setTripStatus(draftTripStatus)
    setVehicleFilter(draftVehicleFilter)
    setDateFrom(draftDateFrom)
    setDateTo(draftDateTo)
    setFilterOpen(false)
  }
  const clearFilter = () => {
    setProjectStatus('all'); setDraftProjectStatus('all')
    setTripStatus('all'); setDraftTripStatus('all')
    setVehicleFilter('all'); setDraftVehicleFilter('all')
    setDateFrom(''); setDraftDateFrom('')
    setDateTo(''); setDraftDateTo('')
    setFilterOpen(false)
  }

  const renderProjectCard = (project: CarBookingProject) => {
    const statusMeta = PROJECT_STATUS_META[project.status]
    const isOpener = isSystemAdmin || project.openerUserId === userId
    const isResponsible = isSystemAdmin || project.responsibleUserId === userId
    return (
      <div
        className="cb-card"
        key={project.id}
        onClick={() => onOpenProjectDetail(project.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpenProjectDetail(project.id)
          }
        }}
      >
        <div className="cb-project-head">
          <div>
            <h3>{project.name}</h3>
            <small>
              {project.soNumber ? `SO ${project.soNumber} · ` : ''}
              {shortDate(project.startDate)}–{shortDate(project.endDate)}
            </small>
          </div>
          <span className={`cb-badge cb-badge--${statusMeta.tone}`}>{statusMeta.label}</span>
        </div>
        <div className="cb-project-opener">
          <CbAvatar userId={project.openerUserId} name={project.openerName} />
          <span><small>ผู้เปิดโครงการ</small><b>{project.openerName}</b></span>
          {needsAction(project) ? <span className="cb-todo-tag">⚡ ต้องทำ</span> : null}
          {isOpener && project.status !== 'cancelled' ? (
            <button
              type="button"
              className="cb-btn cb-btn--sm cb-btn--ghost"
              onClick={(event) => { event.stopPropagation(); onOpenProjectFormFor(project.id) }}
            >
              แก้ไข
            </button>
          ) : null}
        </div>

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
                <span className="cb-plate">{pv.licensePlate}</span>
                <span className="cb-crew-stack" aria-label={`ผู้ใช้รถ: ${crewNames || 'ยังไม่ได้เลือก'}`}>
                  {pv.crew.map((member) => (
                    <CbAvatar key={member.userId} userId={member.userId} name={member.name} small />
                  ))}
                </span>
                <span className={`cb-badge cb-badge--${tripMeta.tone}`}>{tripMeta.label}</span>
                {action}
              </div>
            )
          })
        ) : (
          <p className="cb-project-members">ผู้รับผิดชอบ: <b>{project.responsibleName}</b></p>
        )}

        {isResponsible && project.status === 'waiting_team' ? (
          <div className="cb-project-action">
            <button
              type="button"
              className="cb-btn cb-btn--sm"
              onClick={(event) => { event.stopPropagation(); onOpenTeam(project.id) }}
            >
              เลือกผู้ใช้รถแต่ละคัน
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      <div className="documents-filter-wrap" ref={filterRef}>
        <div className="documents-tools documents-filter-row">
          <label className="documents-search">
            <FaMagnifyingGlass />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="ค้นหาโครงการ เลข SO ทะเบียนรถ หรือชื่อผู้ใช้รถ"
              aria-label="ค้นหาโครงการ"
            />
          </label>
          <div className="documents-filter-tools">
            <div className="documents-view-toggle documents-scope-toggle">
              <button
                type="button"
                aria-label="ที่เกี่ยวข้องกับฉัน"
                title="ที่เกี่ยวข้องกับฉัน (ผู้เปิด / ผู้รับผิดชอบ / ผู้ใช้รถ)"
                aria-pressed={scope === 'mine'}
                onClick={() => setScope('mine')}
              >
                <FaUser />
              </button>
              <button
                type="button"
                aria-label="ทุกโครงการที่มีสิทธิ์เข้าถึง"
                title="ทุกโครงการที่มีสิทธิ์เข้าถึง"
                aria-pressed={scope === 'all'}
                onClick={() => setScope('all')}
              >
                <FaUsers />
              </button>
            </div>
            <div className="documents-view-toggle">
              <button
                type="button"
                aria-label="มุมมองการ์ด"
                title="มุมมองการ์ด"
                aria-pressed={layout === 'grid'}
                onClick={() => setLayout('grid')}
              >
                <FaTableCellsLarge />
              </button>
              <button
                type="button"
                aria-label="มุมมองรายการ"
                title="มุมมองรายการ"
                aria-pressed={layout === 'list'}
                onClick={() => setLayout('list')}
              >
                <FaList />
              </button>
            </div>
            <button
              type="button"
              className={`documents-filter-trigger${activeFilterCount ? ' is-active' : ''}`}
              aria-expanded={filterOpen}
              aria-controls="car-booking-project-filter-panel"
              onClick={openFilter}
            >
              <FaFilter /> ตัวกรอง{activeFilterCount ? ` (${activeFilterCount})` : ''}
            </button>
            <span className="documents-stat"><FaFileLines /> {filteredProjects.length} โครงการ</span>
          </div>
        </div>
        {filterOpen ? (
          <form
            id="car-booking-project-filter-panel"
            className="documents-filter-panel"
            onSubmit={(event) => { event.preventDefault(); applyFilter() }}
          >
            <label className="documents-filter-field">
              <span>สถานะโครงการ</span>
              <select value={draftProjectStatus} onChange={(event) => setDraftProjectStatus(event.target.value as ProjectStatusFilter)}>
                <option value="all">ทุกสถานะ</option>
                <option value="waiting_team">รอเลือกผู้ใช้รถ</option>
                <option value="active">กำลังดำเนินการ</option>
                <option value="cancelled">ยกเลิกแล้ว</option>
              </select>
            </label>
            <label className="documents-filter-field">
              <span>สถานะการใช้รถ</span>
              <select value={draftTripStatus} onChange={(event) => setDraftTripStatus(event.target.value as TripStatusFilter)}>
                <option value="all">ทุกสถานะ</option>
                <option value="new">ยังไม่กรอก</option>
                <option value="pre">รอ HR ตรวจก่อนเดินทาง</option>
                <option value="using">กำลังใช้รถ</option>
                <option value="rsub">รอ HR ตรวจรับคืน</option>
                <option value="done">คืนรถแล้ว</option>
              </select>
            </label>
            <label className="documents-filter-field">
              <span>ทะเบียนรถ</span>
              <select value={draftVehicleFilter} onChange={(event) => setDraftVehicleFilter(event.target.value)}>
                <option value="all">ทุกคัน</option>
                {vehicleOptions.map(([id, plate]) => <option key={id} value={id}>{plate}</option>)}
              </select>
            </label>
            <label className="documents-filter-field">
              <span>ใช้รถตั้งแต่</span>
              <input type="date" value={draftDateFrom} onChange={(event) => setDraftDateFrom(event.target.value)} />
            </label>
            <label className="documents-filter-field">
              <span>ถึง</span>
              <input type="date" value={draftDateTo} onChange={(event) => setDraftDateTo(event.target.value)} />
            </label>
            <div className="documents-filter-actions">
              <button type="button" className="documents-filter-reset" onClick={clearFilter}>ล้างตัวกรอง</button>
              <button type="submit" className="documents-filter-apply">แสดงผล</button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="documents-status-tabs" role="tablist" aria-label="กรองโครงการตามงาน">
        {([
          ['all', 'ทั้งหมด'],
          ['todo', 'ต้องทำ'],
          ['run', 'กำลังดำเนินการ'],
          ['done', 'เสร็จแล้ว'],
        ] as const).map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            className={`documents-status-tab${filter === key ? ' is-active' : ''}`}
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}<b>{counts[key]}</b>
          </button>
        ))}
      </div>

      {visibleProjects.length ? (
        layout === 'grid' ? (
          <div className="cb-cards">{visibleProjects.map(renderProjectCard)}</div>
        ) : (
          <div className="dms-project-table-wrap">
            <table className="dms-project-table documents-documents-table">
              <thead>
                <tr>
                  <th>โครงการ / SO</th>
                  <th>ช่วงวันที่ใช้รถ</th>
                  <th>ทะเบียนรถ</th>
                  <th>ผู้รับผิดชอบ</th>
                  <th>สถานะ</th>
                  <th>รายละเอียด</th>
                </tr>
              </thead>
              <tbody>
                {visibleProjects.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <span className="documents-table-title">{project.name}</span>
                      {project.soNumber ? <small className="documents-table-summary">SO {project.soNumber}</small> : null}
                    </td>
                    <td>{shortDate(project.startDate)}–{shortDate(project.endDate)}</td>
                    <td>
                      {project.status === 'active' ? (
                        <div className="cb-list-trips">
                          {project.vehicles.map((vehicle) => (
                            <span className="cb-list-trip" key={vehicle.id}>
                              <span className="cb-plate">{vehicle.licensePlate}</span>
                              <span className="cb-crew-stack" title={vehicle.crew.map((member) => member.name).join(', ') || 'ยังไม่ได้เลือก'}>
                                {vehicle.crew.length
                                  ? vehicle.crew.map((member) => (
                                    <CbAvatar key={member.userId} userId={member.userId} name={member.name} small />
                                  ))
                                  : <small className="documents-table-summary">ยังไม่ได้เลือก</small>}
                              </span>
                              <span className={`cb-badge cb-badge--${TRIP_STATUS_META[vehicle.status].tone}`}>
                                {TRIP_STATUS_META[vehicle.status].label}
                              </span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span>{project.vehicles.map((vehicle) => vehicle.licensePlate).join(', ') || '-'}</span>
                      )}
                    </td>
                    <td>{project.responsibleName}</td>
                    <td>
                      <span className={`cb-badge cb-badge--${PROJECT_STATUS_META[project.status].tone}`}>
                        {PROJECT_STATUS_META[project.status].label}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="cb-btn cb-btn--sm cb-btn--ghost"
                        onClick={() => onOpenProjectDetail(project.id)}
                      >
                        ดูรายละเอียด
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
          {projects.length === 0
            ? 'ยังไม่มีโครงการ'
            : 'ไม่พบโครงการ ลองเปลี่ยนคำค้นหาหรือตัวกรอง'}
        </div>
      )}

      {filteredProjects.length > 0 ? (
        <PaginationFooter
          page={safePage}
          pageSize={pageSize}
          total={filteredProjects.length}
          labels={{ previous: 'ก่อนหน้า', next: 'ถัดไป', page: 'หน้า', perPage: 'รายการ/หน้า' }}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => { setPageSize(nextPageSize); setPage(1) }}
        />
      ) : null}
    </div>
  )
}
