import type { CarBookingProject, CarBookingProjectStatus, CarBookingProjectVehicle, CarBookingTripStatus } from './types'

export type BadgeTone = 'w' | 'o' | 'p' | 'e'

export const CHECKLIST = ['หน้ารถ', 'หลังรถ', 'ข้างซ้ายรถ', 'ข้างขวารถ'] as const
export const FUEL_BANDS = ['0-25%', '26-50%', '51-75%', '76-100%'] as const
export const FUEL_MIDPOINTS = [12.5, 38, 63, 88] as const
export const CREW_MAX = 5
export const MONTHS_TH = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]
export const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

export const PROJECT_STATUS_META: Record<CarBookingProjectStatus, { label: string; tone: BadgeTone }> = {
  waiting_team: { label: 'รอผู้รับผิดชอบเพิ่มทีม', tone: 'w' },
  active: { label: 'ยืนยันแล้ว', tone: 'o' },
  cancelled: { label: 'ยกเลิกแล้ว', tone: 'e' },
}

export const TRIP_STATUS_META: Record<CarBookingTripStatus, { label: string; tone: BadgeTone }> = {
  new: { label: 'ยังไม่กรอกข้อมูลก่อนเดินทาง', tone: 'w' },
  pre: { label: 'รอ HR ตรวจก่อนเดินทาง', tone: 'p' },
  using: { label: 'กำลังใช้รถ · รอคืน', tone: 'p' },
  rsub: { label: 'รอ HR ตรวจรับรถ', tone: 'p' },
  done: { label: 'คืนรถแล้ว · บันทึกรายงาน', tone: 'o' },
}

export const PROJECT_STEPS = ['เปิดโครงการ', 'เลือกผู้ใช้รถ', 'ใช้รถ', 'คืนรถ']
export const TRIP_STEPS = ['กรอกก่อนเดินทาง', 'HR ตรวจ', 'ใช้รถ', 'คืนรถ', 'HR รับรถ']
export const TRIP_STEP_INDEX: Record<CarBookingTripStatus, number> = {
  new: 0, pre: 1, using: 3, rsub: 4, done: 5,
}

export function bangkokToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

/** 'YYYY-MM-DD...' -> 'DD/MM' (แบบเดียวกับ prototype fd()) */
export function shortDate(value: string | null | undefined): string {
  if (!value) return '-'
  const date = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return value
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}

export function dayCount(startDate: string, endDate: string): number {
  return Math.round((Date.parse(`${endDate}T00:00:00`) - Date.parse(`${startDate}T00:00:00`)) / 86_400_000) + 1
}

export function numberText(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString('en-US')
}

export function fuelText(index: number | null | undefined): string {
  if (index === null || index === undefined) return '-'
  return FUEL_BANDS[index] ?? '-'
}

export function badChecks(checks: readonly string[] | null | undefined): string[] {
  return CHECKLIST
    .map((label, index) => (checks?.[index] ? `${label}: ${checks[index]}` : null))
    .filter((item): item is string => Boolean(item))
}

export function checksSummary(checks: readonly string[] | null | undefined): string {
  const list = badChecks(checks)
  return list.length ? list.join(' | ') : 'ปกติทุกด้าน'
}

export function tripFuelUsed(pv: Pick<CarBookingProjectVehicle, 'preFuel' | 'returnFuel'>): number {
  if (pv.preFuel === null || pv.returnFuel === null) return 0
  return Math.max(0, (FUEL_MIDPOINTS[pv.preFuel] ?? 0) - (FUEL_MIDPOINTS[pv.returnFuel] ?? 0))
}

export function tripKm(pv: Pick<CarBookingProjectVehicle, 'preOdometer' | 'returnOdometer'>): number {
  if (pv.preOdometer === null || pv.returnOdometer === null) return 0
  return Math.max(0, pv.returnOdometer - pv.preOdometer)
}

export function projectCarsText(project: CarBookingProject): string {
  return project.vehicles.map((pv) => pv.licensePlate).join(', ')
}

export function uniqueCrew(project: CarBookingProject): Array<{ userId: number; name: string }> {
  const seen = new Map<number, string>()
  for (const pv of project.vehicles) {
    for (const member of pv.crew) {
      if (!seen.has(member.userId)) seen.set(member.userId, member.name)
    }
  }
  return Array.from(seen, ([userId, name]) => ({ userId, name }))
}

export function projectStepsDone(project: CarBookingProject): number {
  if (project.status === 'cancelled') return 0
  if (project.status === 'waiting_team') return 1
  if (project.vehicles.length > 0 && project.vehicles.every((pv) => pv.status === 'done')) return 4
  if (project.vehicles.some((pv) => pv.status !== 'new')) return 3
  return 2
}

export function isProjectCrew(project: CarBookingProject, userId: number): boolean {
  return project.vehicles.some((pv) => pv.crew.some((member) => member.userId === userId))
}

export function projectColor(projectId: number): string {
  return `hsl(${(projectId * 67 + 210) % 360} 62% 48%)`
}

export type CheckDraft = { abnormal: boolean; note: string }

export function draftFromChecks(checks: readonly string[]): CheckDraft[] {
  return CHECKLIST.map((_, index) => ({ abnormal: Boolean(checks[index]), note: checks[index] ?? '' }))
}

export function draftForReturn(
  preCheck: readonly string[],
  returnCheck: readonly string[],
  existingReturn: boolean,
): CheckDraft[] {
  return CHECKLIST.map((_, index) => (
    existingReturn
      ? { abnormal: Boolean(returnCheck[index]), note: returnCheck[index] || '' }
      : { abnormal: Boolean(preCheck[index]), note: preCheck[index] || '' }
  ))
}

export function checksFromDraft(draft: CheckDraft[]): [string, string, string, string] {
  return CHECKLIST.map((_, index) => {
    const item = draft[index]
    if (!item?.abnormal) return ''
    return item.note.trim() || 'ไม่ระบุ'
  }) as [string, string, string, string]
}
