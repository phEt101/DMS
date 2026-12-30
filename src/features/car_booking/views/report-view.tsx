import { Fragment, useMemo, useRef, useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import ConfirmDialog from '../../../components/confirm-dialog'
import { numberText, shortDate } from '../constants'
import {
  buildReportModel,
  projectLabel,
  type ReportFormat,
  type ReportModel,
  type ReportSummary,
} from '../report-model'
import {
  exportReportDocx,
  exportReportExcel,
  exportReportPdf,
  printReport,
} from '../report-export'
import type { CarBookingProject } from '../types'
import { signatureUrl } from '../services/car-booking.service'

const PAGE_SIZE = 20

type FlatRow = {
  seq: number
  ref: string
  startDate: string
  endDate: string
  projectName: string
  soNumber: string | null
  responsibleName: string
  vehicleCount: number
  crew: string[]
  plate: string
  multiCar: boolean
  destination: string
  preOdometer: number
  returnOdometer: number
  km: number
  refuel: number
  returnByName: string
  hrName: string
  hrSignatureId: number | null
  hrDate: string
  flags: string[]
}

function flattenModel(model: ReportModel): FlatRow[] {
  const rows: FlatRow[] = []
  for (const group of model.groups) {
    for (const r of group.rows) {
      rows.push({
        seq: r.seq,
        ref: r.ref,
        startDate: r.project.startDate,
        endDate: r.project.endDate,
        projectName: r.project.name,
        soNumber: r.project.soNumber,
        responsibleName: r.project.responsibleName,
        vehicleCount: r.project.vehicles.length,
        crew: r.pv.crew.map((m) => m.name),
        plate: r.pv.licensePlate,
        multiCar: r.project.vehicles.length > 1,
        destination: r.pv.destination ?? '-',
        preOdometer: r.pv.preOdometer ?? 0,
        returnOdometer: r.pv.returnOdometer ?? 0,
        km: r.km,
        refuel: r.refuel,
        returnByName: r.pv.returnFilledByName ?? '-',
        hrName: r.hrName,
        hrSignatureId: r.hrSignatureId,
        hrDate: r.hrDate,
        flags: r.condition.length ? r.condition : [],
      })
    }
  }
  return rows
}

function HrSigCell({ row }: { row: FlatRow }) {
  return (
    <td className="cb-sig-cell">
      {row.hrSignatureId ? (
        <div className="cb-sig-block">
          <img
            className="cb-signature-img cb-signature-img--sig"
            src={signatureUrl(row.hrSignatureId)}
            alt={`ลายเซ็น ${row.hrName}`}
          />
          <span className="cb-sig-name">{row.hrName}</span>
          <small className="cb-sig-date">อนุมัติ {shortDate(row.hrDate)}</small>
        </div>
      ) : (
        <span className="cb-sig-none">-</span>
      )}
    </td>
  )
}

function ReturnFormTable({ rows, page }: { rows: FlatRow[]; page: number }) {
  const paged = rows.filter((_, i) => Math.floor(i / PAGE_SIZE) === page)
  const blankCount = Math.max(0, 15 - rows.length)
  return (
    <div className="cb-sc">
      <table className="cb-doc-table cb-frm-table">
        <thead>
         <tr>
            <th rowSpan={2}>ลำดับ</th>
            <th colSpan={2}>วันที่ใช้รถ</th>
            <th rowSpan={2}>โครงการ</th>
            <th rowSpan={2}>ผู้ใช้รถ</th>
            <th rowSpan={2}>ทะเบียน</th>
            <th rowSpan={2}>ปลายทาง</th>
            <th colSpan={3}>เลขไมล์ (กม.)</th>
            <th rowSpan={2}>เติมน้ำมัน<br />(บาท)</th>
            <th colSpan={2}>การคืนรถ</th>
          </tr>
          <tr>
            <th>ตั้งแต่</th>
            <th>ถึง</th>
            <th>ก่อน</th>
            <th>หลัง</th>
            <th>ระยะทาง</th>
            <th>ผู้กรอกคืนรถ</th>
            <th>HR อนุมัติ</th>
          </tr>
        </thead>
        <tbody>
          {paged.map((row) => (
            <tr key={row.ref} className={row.flags.length ? 'cb-flag' : ''}>
              <td>{row.seq}</td>
              <td>{shortDate(row.startDate)}</td>
              <td>{shortDate(row.endDate)}</td>
              <td className="l">
                {row.projectName}{row.soNumber ? ` · ${row.soNumber}` : ''}
                {row.multiCar ? <small className="cb-frm-note">โครงการนี้ใช้รถหลายคัน</small> : null}
              </td>
              <td className="l">{row.crew.join(', ')}</td>
              <td>{row.plate}</td>
              <td className="l">
                {row.destination}
                {row.flags.length ? <small className="cb-frm-flag-note">{row.flags.join(', ')}</small> : null}
              </td>
              <td>{numberText(row.preOdometer)}</td>
              <td>{numberText(row.returnOdometer)}</td>
              <td>{numberText(row.km)}</td>
              <td>{row.refuel ? numberText(row.refuel) : '-'}</td>
              <td className="l">{row.returnByName}</td>
              <HrSigCell row={row} />
            </tr>
          ))}
          {Array.from({ length: blankCount }).map((_, i) => (
            <tr key={`blank-${i}`}>
              <td>{rows.length + i + 1}</td>
              {Array.from({ length: 12 }).map((__, j) => <td key={j}></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** ตารางสรุปที่คลิก ▸ ขยายดูรายการย่อยได้ (เลียนแบ sumt/det ของโปรโตไทป์) */
type ViewKey = 'p' | 'u' | 'c'
type GroupedEntry = {
  key: string
  title: string
  meta: string
  rows: FlatRow[]
  n: number
  km: number
  fl: number
  costPerKm: string
  badCount: number
  projects: number
}

function groupRows(rows: FlatRow[], view: ViewKey): GroupedEntry[] {
  const map = new Map<string, GroupedEntry>()
  for (const row of rows) {
    const keys = view === 'p' ? [row.ref.split('-')[0] + '|' + row.projectName] : view === 'c' ? [row.plate] : row.crew
    for (const key of keys) {
      const entry = map.get(key) ?? {
        key,
        title: view === 'p' ? `${row.projectName}${row.soNumber ? ` · ${row.soNumber}` : ''}` : key,
        meta: view === 'p' ? `SO ${row.soNumber ?? '-'} · ${shortDate(row.startDate)} · ผู้รับผิดชอบ ${row.responsibleName}` : '',
        rows: [],
        n: 0,
        km: 0,
        fl: 0,
        costPerKm: '-',
        badCount: 0,
        projects: 0,
      }
      entry.n += 1
      entry.km += row.km
      entry.fl += row.refuel
      if (row.flags.length) entry.badCount += 1
      if (view === 'p') {
        entry.meta = `SO ${row.soNumber ?? '-'} · ${shortDate(row.startDate)} · ผู้รับผิดชอบ ${row.responsibleName}${row.vehicleCount > 1 ? ` · รถ ${row.vehicleCount} คัน` : ''}`
      } else {
        entry.meta = ''
      }
      entry.rows.push(row)
      map.set(key, entry)
    }
  }
  const list = Array.from(map.values())
  for (const entry of list) {
    entry.costPerKm = entry.km ? (entry.fl / entry.km).toFixed(2) : '-'
  }
  if (view === 'u') {
    for (const entry of list) {
      entry.projects = new Set(entry.rows.map((r) => r.projectName)).size
    }
  }
  return list
}

function SummaryTable({ rows, view }: { rows: FlatRow[]; view: ViewKey }) {
  const [open, setOpen] = useState('')
  const entries = useMemo(() => groupRows(rows, view), [rows, view])
  const headLabel = view === 'p' ? 'โครงการ' : view === 'u' ? 'ผู้ใช้รถ' : 'ทะเบียนรถ'

  return (
    <div className="cb-sc">
      <table className="cb-doc-table cb-sum-table">
        <thead>
          <tr>
            <th>{headLabel}</th>
            {view === 'u' ? <th>โครงการ</th> : null}
            <th>จำนวนครั้ง</th>
            <th>ระยะทาง (กม.)</th>
            {view !== 'u' ? <th>น้ำมัน (บาท)</th> : null}
            {view !== 'u' ? <th>บาท/กม.</th> : null}
            <th>ผลตรวจ</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const isOpen = open === view + entry.key
            return (
              <Fragment key={entry.key}>
                <tr
                  className="cb-gr"
                  onClick={() => setOpen(isOpen ? '' : view + entry.key)}
                  title="คลิกเพื่อขยาย/ยุบรายการ"
                >
                  <td className="l">
                    <span className="cb-gr-toggle">{isOpen ? '▾' : '▸'}</span>{' '}
                    <b>{entry.title}</b>
                    {entry.meta ? <small className="cb-frm-note">{entry.meta}</small> : null}
                  </td>
                  {view === 'u' ? <td>{entry.projects}</td> : null}
                  <td>{entry.n}</td>
                  <td>{numberText(entry.km)}</td>
                  {view !== 'u' ? <td>{numberText(entry.fl)}</td> : null}
                  {view !== 'u' ? <td>{entry.costPerKm}</td> : null}
                  <td>
                    {entry.badCount ? (
                      <span className="cb-badge cb-badge--e">ต้องตรวจ {entry.badCount}</span>
                    ) : (
                      <span className="cb-badge cb-badge--o">ผ่าน</span>
                    )}
                  </td>
                </tr>
                {isOpen ? (
                  <tr>
                    <td colSpan={view === 'u' ? 6 : 6} className="cb-det-cell">
                      <table className="cb-doc-table cb-det-table">
                        <thead>
                          <tr>
                            <th>เลขอ้างอิง</th>
                            <th>วันที่</th>
                            <th>{view === 'p' ? 'ผู้ใช้รถ' : 'โครงการ'}</th>
                            <th>ทะเบียน</th>
                            <th>ปลายทาง</th>
                            <th>ระยะทาง</th>
                            <th>น้ำมัน (บาท)</th>
                            <th>ข้อสังเกต</th>
                          </tr>
                        </thead>
                        <tbody>
                          {entry.rows.map((row) => (
                            <tr key={row.ref} className={row.flags.length ? 'cb-flag' : ''}>
                              <td>{row.ref}</td>
                              <td>{shortDate(row.startDate)}</td>
                              <td className="l">{view === 'p' ? row.crew.join(', ') : row.projectName}</td>
                              <td>{row.plate}</td>
                              <td className="l">{row.destination}</td>
                              <td>{numberText(row.km)}</td>
                              <td>{row.refuel ? numberText(row.refuel) : '-'}</td>
                              <td className="l">{row.flags.join(', ') || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function ReportView({
  projects,
  companyName,
}: {
  projects: CarBookingProject[]
  companyName: string
}) {
  const { showToast } = useToast()
  const paperRef = useRef<HTMLDivElement>(null)
  const [format] = useState<ReportFormat>('p')
  const [projectId, setProjectId] = useState<number | null>(null)
  const [vehiclePlate, setVehiclePlate] = useState('')
  const [crewUser, setCrewUser] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [view, setView] = useState<'f' | ViewKey>('f')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmExport, setConfirmExport] = useState<'xlsx' | 'docx' | 'pdf' | 'print' | null>(null)

  const EXPORT_LABELS: Record<string, string> = {
    xlsx: 'Excel',
    docx: 'Word',
    pdf: 'PDF',
    print: 'พิมพ์',
  }

  const model = useMemo(
    () => buildReportModel(projects, { format, projectId, fromDate, toDate, vehiclePlate, crewUser }, companyName),
    [projects, format, projectId, fromDate, toDate, vehiclePlate, crewUser, companyName],
  )
  const { totals: T, rt } = model
  const flatRows = useMemo(() => flattenModel(model), [model])
  const pageCount = Math.max(1, Math.ceil(flatRows.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)

  const perPlate = useMemo(() => {
    const map = new Map<string, ReportSummary & { n2: number }>()
    for (const row of flatRows) {
      const entry = map.get(row.plate) ?? { n: 0, km: 0, fl: 0, u: 0, k2: 0, n2: 0 }
      entry.n += 1
      entry.km += row.km
      entry.fl += row.refuel
      map.set(row.plate, entry)
    }
    return Array.from(map, ([plate, s]) => ({ plate, ...s }))
  }, [flatRows])

  const plates = useMemo(
    () => Array.from(new Set(projects.flatMap((project) => project.vehicles.map((pv) => pv.licensePlate)))).sort(),
    [projects],
  )
  const crews = useMemo(
    () => Array.from(new Set(projects.flatMap((project) => project.vehicles.flatMap((pv) => pv.crew.map((member) => member.name))))).sort(),
    [projects],
  )

  const runExport = async (key: string, task: () => Promise<void>, successMessage: string) => {
    if (busy) return
    setBusy(key)
    try {
      await task()
      showToast(successMessage, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'ส่งออกไม่สำเร็จ', 'error')
    } finally {
      setBusy(null)
    }
  }

  const runConfirmedExport = () => {
    const kind = confirmExport
    setConfirmExport(null)
    if (!kind) return
    if (kind === 'xlsx') void runExport('xlsx', () => exportReportExcel(model), 'ส่งอก Excel แล้ว')
    else if (kind === 'docx') void runExport('docx', () => exportReportDocx(model), 'ส่งอก Word แล้ว')
    else if (kind === 'pdf') void runExport('pdf', () => exportReportPdf(paperRef.current), 'ส่งอก PDF แล้ว')
    else void runExport('print', () => printReport(paperRef.current), 'ส่งไปพิมพ์แล้ว')
  }

  return (
    <div>
      <div className="cb-fl">
        <div>
          <label>{model.formatLabel}</label>
          <select
            value={projectId ?? ''}
            onChange={(event) => { setProjectId(event.target.value === '' ? null : Number(event.target.value)); setPage(0) }}
          >
            <option value="">ทั้งหมด</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{projectLabel(project, format)}</option>
            ))}
          </select>
        </div>
        <div>
          <label>ทะเบียนรถ</label>
          <select value={vehiclePlate} onChange={(event) => { setVehiclePlate(event.target.value); setPage(0) }}>
            <option value="">ทุกคัน</option>
            {plates.map((plate) => <option key={plate} value={plate}>{plate}</option>)}
          </select>
        </div>
        <div>
          <label>ผู้ใช้รถ</label>
          <select value={crewUser} onChange={(event) => { setCrewUser(event.target.value); setPage(0) }}>
            <option value="">ทุกคน</option>
            {crews.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div>
          <label>เริ่มใช้รถตั้งแต่วันที่</label>
          <input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(0) }} />
        </div>
        <div>
          <label>ถึงวันที่</label>
          <input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(0) }} />
        </div>
      </div>

      <div className="cb-xb">
        <button type="button" className="cb-x1" disabled={Boolean(busy)} onClick={() => setConfirmExport('xlsx')}>ส่งอก Excel</button>
        <button type="button" className="cb-x2" disabled={Boolean(busy)} onClick={() => setConfirmExport('docx')}>ส่งอก Word</button>
        <button type="button" className="cb-x3" disabled={Boolean(busy)} onClick={() => setConfirmExport('pdf')}>ส่งอก PDF</button>
        <button type="button" className="cb-x4" disabled={Boolean(busy)} onClick={() => setConfirmExport('print')}>พิมพ์</button>
      </div>

      <div className="cb-paper" ref={paperRef}>
        <div className="cb-pt">{companyName}</div>
        <div className="cb-ps">รายงานสรุปการใช้รถ</div>
        <div className="cb-pi">
          <div>ผู้ใช้รถ <b>{crewUser || 'ทุกคน'}</b><br />ทะเบียนรถ <b>{vehiclePlate || 'ทุกคัน'}</b></div>
          <div style={{ textAlign: 'center' }}>
            รายงานการใช้รถ {model.dateRangeLabel}<br />
            จัดทำ {shortDate(new Date().toISOString())}
          </div>
          <div style={{ textAlign: 'right' }}>
            ใช้รถ {flatRows.length} ครั้ง · {numberText(T.km)} กม.<br />
            ค่าน้ำมัน {numberText(T.fl)} บาท{rt ? ` · ${rt.toFixed(2)} บาท/กม.` : ''}
          </div>
        </div>

        <div className="cb-tabs cb-view-tabs">
          {([['f', 'แบบบันทึกการใช้รถ'], ['p', 'ตามโครงการ'], ['u', 'ตามผู้ใช้รถ'], ['c', 'ตามรถ']] as Array<['f' | ViewKey, string]>).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={view === key ? 'cb-on' : ''}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {flatRows.length ? (
          view === 'f' ? (
            <>
              <ReturnFormTable rows={flatRows} page={currentPage} />

              {pageCount > 1 ? (
                <div className="cb-pager">
                  <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>‹ ก่อนหน้า</button>
                  <span>หน้า {currentPage + 1} / {pageCount} ({flatRows.length} รายการ)</span>
                  <button type="button" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>ถัดไป ›</button>
                </div>
              ) : null}

              <div className="cb-frm-foot">
                <table className="cb-doc-table cb-frm-table" style={{ minWidth: 0, width: 460 }}>
                  <thead>
                    <tr>
                      <th>ทะเบียน</th>
                      <th>ครั้ง</th>
                      <th>ระยะทาง</th>
                      <th>น้ำมัน (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perPlate.map((entry) => (
                      <tr
                        key={entry.plate}
                        className={vehiclePlate === entry.plate ? 'cb-click on' : 'cb-click'}
                        onClick={() => { setVehiclePlate(vehiclePlate === entry.plate ? '' : entry.plate); setPage(0) }}
                        title="คลิกเพื่อกรองรายงานเฉพาะทะเบียนี้"
                      >
                        <td>{entry.plate}</td>
                        <td>{entry.n}</td>
                        <td>{numberText(entry.km)}</td>
                        <td>{numberText(entry.fl)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cb-frm-noteblock">
                  <b>หมายเหตุ</b><br />
                  แถวสีเหลืองคือรายการที่ต้องตรวจสอบ (เลขไมล์ไม่ต่อเนื่องหรือสภาพรถไม่ปกติ)<br />
                  ระยะทาง = เลขไมล์หลัง − เลขไมล์ก่อน
                </div>
              </div>
            </>
          ) : (
            <SummaryTable rows={flatRows} view={view} />
          )
        ) : (
          <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
            ยังไม่มีรายการที่ HR อนุมัติคืนรถตามตัวกรองที่เลือก (รายการจะเข้ารายงานเมื่อ HR ตรวจรับรถแล้ว)
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmExport !== null}
        title={`ยืนยัน${confirmExport === 'print' ? 'การพิมพ์' : 'ส่งออก'}${confirmExport ? ` ${EXPORT_LABELS[confirmExport]}` : ''}`}
        description={confirmExport === 'print'
          ? 'ระบบจะเปิดหน้าต่างพิมพ์สำหรับรายงานสรุปการใช้รถ ต้องการดำเนินการต่อหรือไม่?'
          : `ระบบจะส่งออกรายงานสรุปการใช้รถเป็นไฟล์ ${confirmExport ? EXPORT_LABELS[confirmExport] : ''} ต้องการดำเนินการต่อหรือไม่?`}
        confirmLabel="ยืนยัน"
        cancelLabel="ยกเลิก"
        onOpenChange={(open) => { if (!open) setConfirmExport(null) }}
        onConfirm={runConfirmedExport}
      />
    </div>
  )
}
