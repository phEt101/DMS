import {
  badChecks,
  fuelText,
  numberText,
  shortDate,
  tripFuelUsed,
  tripKm,
} from './constants'
import type { CarBookingProject, CarBookingProjectVehicle } from './types'

export type ReportFormat = 'p' | 's' | 'ps'

export type ReportFilters = {
  format: ReportFormat
  projectId: number | null
  fromDate: string
  toDate: string
  vehiclePlate?: string
  crewUser?: string
}

export type ReportSummary = { n: number; km: number; fl: number; u: number; k2: number }

export type ReportTripRow = {
  seq: number
  ref: string
  project: CarBookingProject
  pv: CarBookingProjectVehicle
  crewNames: string
  km: number
  refuel: number
  fuelUsed: number
  preFuelText: string
  returnFuelText: string
  fuelUsedText: string
  condition: string[]
  abnormal: boolean
  hrName: string
  hrUserId: number | null
  hrSignatureId: number | null
  hrDate: string
}

export type ReportGroup = {
  projectId: number
  label: string
  meta: string
  rows: ReportTripRow[]
  summary: ReportSummary
}

export type ReportReturner = { name: string; summary: ReportSummary }

export type ReportModel = {
  groups: ReportGroup[]
  totals: ReportSummary
  rt: number
  abnormalCount: number
  perReturner: ReportReturner[]
  formatLabel: string
  filterLabel: string
  dateRangeLabel: string
  companyName: string
}

export function formatLabelOf(format: ReportFormat): string {
  if (format === 'p') return 'โครงการ'
  if (format === 's') return 'SO'
  return 'โครงการ + SO'
}

export function projectLabel(project: CarBookingProject, format: ReportFormat): string {
  const base = format === 'p'
    ? `${project.name}${project.soNumber ? ` · ${project.soNumber}` : ''}`
    : format === 's'
      ? (project.soNumber || 'ไม่มี SO')
      : `${project.name}${project.soNumber ? ` · ${project.soNumber}` : ''}`
  return `${base}${project.status === 'cancelled' ? ' (ยกเลิกแล้ว)' : ''}`
}

export function fuelUsedText(fuelUsed: number, refuel: number): string {
  return fuelUsed ? `${refuel ? '≥ ' : '≈ '}${fuelUsed}%` : '-'
}

export function costPerKmText(km: number, refuel: number): string {
  return refuel && km ? (refuel / km).toFixed(2) : '-'
}

export function summaryFuelText(summary: ReportSummary): string {
  return summary.u ? `≈ ${summary.u}%` : '-'
}

export function estCostText(km: number, rt: number): string {
  return rt && km ? `≈ ${numberText(Math.round(km * rt))}` : '-'
}

export function summarize(rows: ReportTripRow[]): ReportSummary {
  let km = 0
  let fl = 0
  let u = 0
  let k2 = 0
  for (const row of rows) {
    km += row.km
    fl += row.refuel
    u += row.fuelUsed
    if (row.fuelUsed > 0) k2 += row.km
  }
  return { n: rows.length, km, fl, u, k2 }
}

export function buildReportModel(
  projects: CarBookingProject[],
  filters: ReportFilters,
  companyName: string,
): ReportModel {
  const { format, projectId, fromDate, toDate, vehiclePlate, crewUser } = filters
  const groups: ReportGroup[] = []
  let seq = 0

  for (const project of projects) {
    if (projectId !== null && project.id !== projectId) continue
    if (fromDate && project.startDate < fromDate) continue
    if (toDate && project.startDate > toDate) continue
    const doneVehicles = project.vehicles.filter((pv) => pv.status === 'done')
    if (!doneVehicles.length) continue
    const rows: ReportTripRow[] = doneVehicles.map((pv) => {
      seq += 1
      const km = tripKm(pv)
      const refuel = pv.returnRefuelCost ?? 0
      const fuelUsed = tripFuelUsed(pv)
      const condition = [
        ...badChecks(pv.preCheck).map((item) => `ก่อน ${item}`),
        ...badChecks(pv.returnCheck).map((item) => `หลัง ${item}`),
      ]
      return {
        seq,
        ref: `T${String(project.id).padStart(2, '0')}-${pv.id}`,
        project,
        pv,
        crewNames: pv.crew.map((member) => member.name).join(', '),
        km,
        refuel,
        fuelUsed,
        preFuelText: fuelText(pv.preFuel),
        returnFuelText: fuelText(pv.returnFuel),
        fuelUsedText: fuelUsedText(fuelUsed, refuel),
        condition,
        abnormal: condition.length > 0,
        hrName: pv.returnCheckedByName ?? '-',
        hrUserId: pv.returnCheckedBy,
        hrSignatureId: pv.returnCheckedSignatureId,
        hrDate: pv.returnCheckedAt ?? '',
      }
    })
    groups.push({
      projectId: project.id,
      label: projectLabel(project, format),
      meta: `เพิ่มโครงการโดย ${project.openerName} · ผู้รับผิดชอบ ${project.responsibleName}`,
      rows,
      summary: summarize(rows),
    })
  }

  // ตัวกรองระดับรายการ (ทะเบียนรถ / ผู้ใช้รถ) ทำหลังจากรวมกลุ่มแล้ว เพื่อให้เหมือนโปรโตไทป์
  const filteredGroups = groups
    .map((group) => {
      const rows = group.rows.filter((row) =>
        (!vehiclePlate || row.pv.licensePlate === vehiclePlate)
        && (!crewUser || row.pv.crew.some((member) => member.name === crewUser)))
      return { ...group, rows, summary: summarize(rows) }
    })
    .filter((group) => group.rows.length)

  const allRows = filteredGroups.flatMap((group) => group.rows)
  const totals = summarize(allRows)
  const rt = totals.km ? totals.fl / totals.km : 0
  const abnormalCount = allRows.filter((row) => row.abnormal).length

  const returnerMap = new Map<string, ReportTripRow[]>()
  for (const row of allRows) {
    const key = row.pv.returnFilledByName ?? '-'
    const list = returnerMap.get(key) ?? []
    list.push(row)
    returnerMap.set(key, list)
  }
  const perReturner: ReportReturner[] = Array.from(returnerMap, ([name, rows]) => ({
    name,
    summary: summarize(rows),
  }))

  const selectedProject = projectId === null ? null : projects.find((project) => project.id === projectId) ?? null
  const filterLabel = [
    selectedProject ? projectLabel(selectedProject, format) : 'ทุกโครงการ',
    vehiclePlate ? `ทะเบียน ${vehiclePlate}` : '',
    crewUser ? `ผู้ใช้รถ ${crewUser}` : '',
  ].filter(Boolean).join(' · ')
  const dateRangeLabel = fromDate || toDate
    ? `${fromDate ? shortDate(fromDate) : 'เริ่มต้น'} – ${toDate ? shortDate(toDate) : 'ปัจจุบัน'}`
    : 'ทั้งหมด'

  return {
    groups: filteredGroups,
    totals,
    rt,
    abnormalCount,
    perReturner,
    formatLabel: formatLabelOf(format),
    filterLabel,
    dateRangeLabel,
    companyName,
  }
}
