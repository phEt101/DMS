import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { FaCalendarDays, FaClock, FaFileLines, FaLocationDot, FaRotate, FaPlus, FaUser, FaUsers, FaXmark } from 'react-icons/fa6'
import type { Translations } from '../../locales'
import { LeaveLedger, type LedgerEntry } from './leave-ledger'
import './documents.css'
import DocAllDocumentsDetail from './all-documents/components/doc-alldoc-detail'
import DocAllDocumentsList from './all-documents/components/doc-alldoc-list'
import DocAllDocumentsFilters from './all-documents/components/doc-alldoc-filters'
import DocLeavePolicySettings from './leave-policy/components/doc-leave-policy-settings'
import DocFlowRulesSettings from './flow-rules/components/doc-flow-rules-settings'
import DocDatabaseEmployeesPanel from './employees/components/doc-database-employees-panel'
import DocNotificationsPanel from './notifications/components/doc-notifications-panel'
import DocNewDocumentModal from './submission/components/doc-new-document-modal'
import DocPendingApproval from './pending-approval/components/doc-pending-approval'
import { PaginationFooter } from '../../components/pagination-footer'
import ConfirmDialog from '../../components/confirm-dialog'
import { useToast } from '../../components/toast-provider'
import type { DisplayStatus, DocKind, FormValues, MockDocument, MockEmployee, MockNotification, MockPolicy, SignatureStage, Status } from './document-types'
import { displayStatusOf } from './document-types'
import { isCompanyModuleDisabledError, translateServerErrorMessage } from '../../services/api'
import { listUsers, type User } from '../settings/users/services/users.service'
import { listDepartments } from '../settings/access/departments/services/departments.service'
import { useAuth } from '../auth/hooks/use-auth'
import { hasPermission } from '../auth/permissions'
import { listTaxCertificateNotifications, markTaxCertificateNotificationsRead } from './payslips/services/payslips.service'
import {
  ApiError, approveRequest, cancelRequest, createRequest, getMySignature, getPolicy, getRequest, resubmitRequest,
  listNotifications, listPeople, listPolicyYears, listRequests, mapDetail, mapListRow, markNotificationsRead, rejectRequest, savePolicy, formatIsoDate, toFormChecks, updateRequestDates, updateRequest, validateRequestDryRun,
  type ApiEditLog,
} from './services/employee-requests.service'
import DocLeaveDatesEditModal from './all-documents/components/doc-leave-dates-edit-modal'
import DocRejectModal from './all-documents/components/doc-reject-modal'
import DocCalendar from './calendar/doc-calendar'

// true = ใช้ข้อมูลจริงจาก /api/employee-requests (all, pending, ส่งเอกสาร, เซ็น/ไม่อนุมัติ, ยกเลิก, นโยบาย)
// false = กลับไปใช้ mock + localStorage เหมือนเดิม
const USE_DB = true

type View = 'all' | 'pending' | 'ledger' | 'calendar' | 'employees' | 'policy' | 'flowRules' | 'notifications'
type FormCheck = { ok: boolean; message: string; key?: string }
const INITIAL_POLICY: MockPolicy = {
  year:2026, expiry:'25 พฤศจิกายน 2026', yearStart:'2025-11-26', yearEnd:'2026-11-25',
  leadPersonal:1, leadVacation:15, hoursPerDay:8, hourStep:1, certDays:3, otMax:4, fixDays:7, emergencyMaxDays:3,
  ordainMaxDays:30, compassionateEmployeeMaxDays:6, compassionateEmployeePaidDays:4,
  compassionateSpouseParentMaxDays:3, compassionateSpouseParentPaidDays:2,
  maternityMaxDays:120, childcareMaxDays:15, childcarePayPercent:50,
  spouseChildbirthMaxDays:15, spouseChildbirthWindowDays:90,
}

export const KIND_INFO_DEFAULT: Record<DocKind, { title: string; description: string; icon: typeof FaFileLines; group: 'leave' | 'ot' | 'other' }> = {
  leave: { title: 'ใบลา', description: 'ลาป่วย ลากิจ พักร้อน ลาคลอด และอื่น ๆ', icon: FaCalendarDays, group: 'leave' },
  ot: { title: 'ขอทำงานล่วงเวลา (OT)', description: 'ขออนุมัติวันและเวลาทำงานล่วงเวลา', icon: FaClock, group: 'ot' },
  timefix: { title: 'ขอแก้ไขเวลาเข้า–ออกงาน', description: 'แจ้งลืมสแกนหรือแก้ไขเวลาเข้างาน', icon: FaFileLines, group: 'other' },
  outing: { title: 'ขอออกนอกสถานที่', description: 'ขออนุญาตออกไปปฏิบัติงานระหว่างวัน', icon: FaLocationDot, group: 'other' },
}
const LEAVE_TYPES_DEFAULT: Record<string, string> = { personal:'ลากิจ', sick:'ลาป่วย', vacation:'ลาพักร้อน', emergency:'ลาพักร้อนฉุกเฉิน', unpaid:'ลากิจไม่รับค่าจ้าง', maternity:'ลาคลอด', childcare_after_maternity:'ลาต่อเนื่องเพื่อเลี้ยงดูบุตร', spouse_childbirth:'ลาช่วยเหลือคู่สมรสคลอดบุตร', ordain:'ลาบวช', compassionate_employee_family:'ลาเมตตาจิต', other:'ลาอื่น ๆ' }
export const FORM_FIELDS_DEFAULT: Record<DocKind, Array<{ key: string; label: string; type: 'text' | 'date' | 'time' | 'number' | 'textarea' | 'select' | 'checkbox'; options?: Record<string, string>; step?: number; wide?: boolean }>> = {
  leave:[{key:'leaveType',label:'ประเภทการลา',type:'select',options:LEAVE_TYPES_DEFAULT,wide:true},{key:'compassionateRelation',label:'กรณีลาเมตตาจิต',type:'select',options:{select_case:'— เลือกกรณี —',spouse:'คู่สมรส',child:'บุตร',employee_parent:'บิดาหรือมารดาของพนักงาน',spouse_parent:'บิดาหรือมารดาของคู่สมรส'},wide:true},{key:'childBirthDate',label:'วันคลอดบุตร',type:'date',wide:true},{key:'byHour',label:'ลาเป็นชั่วโมง (ระบุจำนวนชั่วโมงได้เลย · 1 วัน = 8 ชม.)',type:'checkbox',wide:true},{key:'from',label:'วันที่ลา',type:'date'},{key:'to',label:'ถึงวันที่',type:'date'},{key:'start',label:'เวลาเริ่มลา',type:'time'},{key:'end',label:'เวลาสิ้นสุดลา',type:'time'},{key:'hours',label:'จำนวนชั่วโมงที่ลา (ระบบคำนวณอัตโนมัติจากเวลาที่กรอก · 1 วัน = 8 ชม.)',type:'number',step:.5,wide:true},{key:'reason',label:'เหตุผลการลา',type:'textarea',wide:true}],
  ot:[{key:'dayType',label:'ประเภทวัน',type:'select',options:{weekday:'วันทำงานปกติ',weekend:'วันหยุดประจำสัปดาห์',holiday:'วันหยุดนักขัตฤกษ์'},wide:true},{key:'date',label:'วันที่ทำ OT',type:'date',wide:true},{key:'start',label:'เวลาเริ่ม',type:'time'},{key:'end',label:'เวลาสิ้นสุด',type:'time'},{key:'hours',label:'รวม (ชั่วโมง)',type:'number',step:.5,wide:true},{key:'task',label:'งาน / โครงการที่ทำ',type:'text',wide:true},{key:'reason',label:'เหตุผลที่ต้องทำ OT',type:'textarea',wide:true}],
  timefix:[{key:'date',label:'วันที่ต้องการแก้ไข',type:'date'},{key:'cause',label:'สาเหตุ',type:'select',options:{forgot:'ลืมสแกนนิ้ว',device:'เครื่องสแกนขัดข้อง',offsite:'ปฏิบัติงานนอกสถานที่',other:'อื่น ๆ'}},{key:'inTime',label:'เวลาเข้างานที่ถูกต้อง',type:'time'},{key:'outTime',label:'เวลาออกงานที่ถูกต้อง',type:'time'},{key:'reason',label:'รายละเอียด',type:'textarea',wide:true}],
  outing:[{key:'from',label:'ตั้งแต่วันที่',type:'date'},{key:'to',label:'ถึงวันที่',type:'date'},{key:'outTime',label:'เวลาออก',type:'time'},{key:'backTime',label:'เวลากลับโดยประมาณ',type:'time'},{key:'company',label:'บริษัท',type:'text',wide:true},{key:'project',label:'โครงการ',type:'text',wide:true},{key:'customerName',label:'ชื่อลูกค้า',type:'text'},{key:'customerPosition',label:'ตำแหน่ง',type:'text'},{key:'phone',label:'เบอร์โทรลูกค้า',type:'text',wide:true},{key:'workDetails',label:'รายละเอียดงาน',type:'textarea',wide:true},{key:'remark',label:'หมายเหตุ',type:'textarea',   wide:true}],
  }

const daysBetween = (from: string, to: string) => {
  if (!from || !to || to < from) return 0
  let count = 0
  const date = new Date(`${from}T00:00:00`)
  const end = new Date(`${to}T00:00:00`)
  while (date <= end) { if (date.getDay() !== 0 && date.getDay() !== 6) count += 1; date.setDate(date.getDate() + 1) }
  return count
}
const calendarDaysBetween = (from: string, to: string) => {
  if (!from || !to || to < from) return 0
  return Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000) + 1
}
// จำนวนวันทำการ (ตัดเสาร์-อาทิตย์) — ใช้กับลาเมตตาจิตที่ไม่นับวันหยุดสิ้นสัปดาห์
const workdaysBetween = (from: string, to: string) => {
  if (!from || !to || to < from) return 0
  let count = 0
  const date = new Date(`${from}T00:00:00`)
  const end = new Date(`${to}T00:00:00`)
  while (date <= end) { if (date.getDay() !== 0 && date.getDay() !== 6) count += 1; date.setDate(date.getDate() + 1) }
  return count
}
const calendarLeaveMax = (type: string, policy: MockPolicy, relation = '') => type === 'ordain' ? policy.ordainMaxDays
  : (type === 'compassionate_employee_family' && relation === 'spouse_parent') || type === 'compassionate_spouse_parent' ? policy.compassionateSpouseParentMaxDays
    : type === 'compassionate_employee_family' ? policy.compassionateEmployeeMaxDays
      : type === 'maternity' ? policy.maternityMaxDays
        : type === 'childcare_after_maternity' ? policy.childcareMaxDays
          : type === 'spouse_childbirth' ? policy.spouseChildbirthMaxDays
      : null
const todayInBangkok = () => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: Intl.DateTimeFormatPart['type']) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}
const currentTimeInBangkok = (offsetMinutes = 0) => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Bangkok',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}).format(new Date(Date.now() + offsetMinutes * 60_000))
const timeMinutes = (value: string) => { const [hour, minute] = value.split(':').map(Number); return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : -1 }

// ใช้เฉพาะโหมด mock (USE_DB = false) — โหมด DB ใช้ผลตรวจจาก server (/validate)
const validateSubmission = (kind: DocKind, values: FormValues, docs: MockDocument[], employee: MockEmployee, policy: MockPolicy, copy: any): FormCheck[] => {
  const checks: FormCheck[] = []
  const add = (ok: boolean, message: string, key?: string) => checks.push({ ok, message, key })
  const msg = (key: string, values: Record<string, string | number> = {}) => Object.entries(values).reduce((result, [name, value]) => result.split(`{${name}}`).join(String(value)), copy.validation[key] as string)
  const v = (key: string) => String(values[key] ?? '').trim()
  const todayIso = todayInBangkok()
  const today = new Date(`${todayIso}T00:00:00`)
  if (kind === 'leave') {
    const type = v('leaveType'), relation = v('compassionateRelation'), from = v('from'), to = v('to'), isHour = (type === 'emergency' || type === 'personal' || type === 'sick' || type === 'unpaid') && values.byHour === true
    let qty = Number(v('days'))
    add(Boolean(from && to && to >= from), msg('dateRange'))
    if (type === 'compassionate_employee_family') {
      add(['spouse', 'child', 'employee_parent', 'spouse_parent'].includes(relation), msg('compassionateRelationRequired'), 'compassionateRelationRequired')
    }
    const specialLeaveLimit = calendarLeaveMax(type, policy, relation)
    if (specialLeaveLimit !== null) {
      // ลาเมตตาจิตนับเฉพาะวันทำการ (ตัดเสาร์-อาทิตย์) — ประเภทอื่นนับปฏิทินรวมเสาร์-อาทิตย์
      const isCompassionate = type === 'compassionate_employee_family' || type === 'compassionate_spouse_parent'
      qty = isCompassionate ? workdaysBetween(from, to) : calendarDaysBetween(from, to)
      values.days = String(qty || '')
      values.hours = ''
      values.byHour = false
      if (from && to && to >= from) {
        add(qty <= specialLeaveLimit, msg(isCompassionate ? 'specialLeaveLimitWorkdays' : 'specialLeaveLimit', { max: specialLeaveLimit }), 'specialLeaveLimit')
      }
      if (type === 'spouse_childbirth') {
        const birthDate = v('childBirthDate')
        const lastEligibleDate = birthDate
          ? new Date(new Date(`${birthDate}T00:00:00Z`).getTime() + policy.spouseChildbirthWindowDays * 86400000).toISOString().slice(0, 10)
          : ''
        add(Boolean(birthDate && from >= birthDate && to <= lastEligibleDate), msg('specialLeaveWindow', { days: policy.spouseChildbirthWindowDays }), 'specialLeaveWindow')
      }
      if (type === 'childcare_after_maternity') {
        const maternityEndDate = docs
          .filter((doc) => doc.employee === employee.name && doc.kind === 'leave' && doc.leaveType === 'maternity' && doc.status === 'approved' && doc.to)
          .map((doc) => doc.to!)
          .sort()
          .pop()
        const expectedStart = maternityEndDate
          ? new Date(new Date(`${maternityEndDate}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)
          : ''
        add(Boolean(expectedStart && from === expectedStart), msg('childcareMustFollowMaternity'), 'childcareMustFollowMaternity')
      }
    } else if (isHour) {
      const start = timeMinutes(v('start')), end = timeMinutes(v('end')), hours = (end - start) / 60
      if (start >= 0 && end > start) {
        // มีเวลาเริ่ม/สิ้นสุด → คำนวณจากช่วงเวลา (ไม่จำกัดชั่วโมงต่อวัน)
        add(true, msg('hourlyLeavePositive'))
      } else {
        // พิมพ์ชั่วโมงตรง ๆ — เช็คแค่ว่าต้องมากกว่า 0 (ไม่จำกัดชั่วโมงต่อวัน)
        add(Number(v('hours')) > 0, msg('hourlyLeavePositive'))
      }
      const effective = start >= 0 && end > start ? hours : Number(v('hours'))
      values.hours = effective > 0 ? String(Math.ceil(effective / policy.hourStep) * policy.hourStep) : ''
      values.days = effective > 0 ? String(Math.ceil(effective / policy.hourStep) * policy.hourStep / policy.hoursPerDay) : ''
      qty = Number(values.days) || 0
    } else add(qty > 0, msg('daysPositive'))
    add(Boolean(v('reason')), msg(type === 'emergency' ? 'emergencyReason' : 'leaveReason'))
    if (from && to && to >= from) {
      // ใบที่นับว่าทับ = สถานะเดียวกับฝั่ง server (ยื่น/รออนุมัติทุกขั้น + อนุมัติแล้ว) — แต่ละใบเป็นบรรทัดแยก พร้อมเลขที่และช่วงวัน
      const overlaps = docs.filter((doc) => doc.employee === employee.name && doc.kind === 'leave' && ['pending_mgr', 'pending_exec', 'pending_hr', 'approved'].includes(doc.status) && doc.from && doc.to && doc.from <= to && doc.to >= from)
      for (const doc of overlaps) add(false, msg('overlap', { no: doc.no, from: formatIsoDate(doc.from ?? '', copy.dateLocale ?? 'th-TH'), to: formatIsoDate(doc.to ?? '', copy.dateLocale ?? 'th-TH') }), 'overlap')
    }
    const startDate = from ? new Date(`${from}T00:00:00`) : null
    const leadDays = startDate ? Math.floor((startDate.getTime() - today.getTime()) / 86400000) : 0
    // นับยื่นล่วงหน้าตามวันปฏิทินล้วน (รวมเสาร์-อาทิตย์) ให้ตรงกับปฏิทินหน้าฟอร์ม เช่น ลาพักร้อน 15 = เว้น 15 วันพอดี
    if (type === 'personal' || type === 'unpaid') add(leadDays >= policy.leadPersonal, msg('personalLead', { days: policy.leadPersonal }))
    if (type === 'vacation') add(leadDays >= Math.max(0, policy.leadVacation - 1), msg('vacationLead', { days: policy.leadVacation }))
    if (type === 'emergency') add(Boolean(from && from >= todayIso), msg('emergencyFromToday'))
    if (['sick','personal','vacation','emergency'].includes(type) && from && to) add(from >= policy.yearStart && to <= policy.yearEnd, msg('withinYear', { year: policy.year, from: policy.yearStart, to: policy.yearEnd }))
    const approvedUsage = (leaveType: string) => docs.filter((doc) => doc.employee === employee.name && doc.kind === 'leave' && doc.leaveType === leaveType && doc.status !== 'rejected').reduce((sum, doc) => sum + (doc.days ?? 0), 0)
    if (type === 'sick' || type === 'personal' || type === 'vacation') {
      const limit = type === 'sick' ? employee.sick : type === 'personal' ? employee.personal : employee.vacation
      const remaining = limit - approvedUsage(type)
      add(qty <= remaining, msg('leaveBalance', { type: copy.leaveTypes[type], remaining: Math.max(0, remaining), requested: qty || 0 }))
    }
    if (type === 'emergency') {
      const personalRemaining = employee.personal - approvedUsage('personal')
      const vacationRemaining = employee.vacation - approvedUsage('vacation') - approvedUsage('emergency')
      const emergencyUsed = docs
        .filter((doc) => {
          const date = doc.from ?? doc.date
          return doc.kind === 'leave'
            && doc.leaveType === 'emergency'
            && doc.status !== 'rejected'
            && doc.status !== 'cancelled'
            && date >= policy.yearStart
            && date <= policy.yearEnd
        })
        .reduce((sum, doc) => sum + (doc.days ?? 0), 0)
      add(personalRemaining <= 0, msg('usePersonalFirst', { days: Math.max(0, personalRemaining) }))
      add(qty <= vacationRemaining, msg('vacationBalance', { days: vacationRemaining }))
      add(qty <= Math.max(0, policy.emergencyMaxDays - emergencyUsed), msg('emergencyLimit', { days: Math.max(0, policy.emergencyMaxDays - emergencyUsed), limit: policy.emergencyMaxDays }))
    }
    if (type === 'sick' && from && to && to >= from) {
      const a = new Date(`${from}T00:00:00`), b = new Date(`${to}T00:00:00`)
      const needsCert = qty >= policy.certDays || [1,5].includes(a.getDay()) || [1,5].includes(b.getDay()) || daysBetween(from,to) < Math.round((b.getTime()-a.getTime())/86400000)+1
      if (needsCert) add(values.cert === true, msg('certificateRequired'), 'certificateRequired')
    }
  }
  if (kind === 'ot') {
    const start = timeMinutes(v('start')), end = timeMinutes(v('end')), hours = (end-start)/60
    add(Boolean(v('date')), msg('otDate')); add(start >= 0 && end > start, msg('endAfterStart'))
    add(hours > 0 && hours <= policy.otMax, msg('otLimit', { hours: policy.otMax }))
    add(Boolean(v('task')), msg('taskRequired')); add(Boolean(v('reason')), msg('otReason'))
    values.hours = hours > 0 ? String(Math.round(hours*2)/2) : ''
  }
  if (kind === 'timefix') { add(Boolean(v('date') && v('date') < todayIso), msg('pastDate')); const ago = v('date') ? (today.getTime()-new Date(`${v('date')}T00:00:00`).getTime())/86400000 : Infinity; add(ago <= policy.fixDays, msg('fixLimit', { days: policy.fixDays })); add(Boolean(v('inTime') || v('outTime')), msg('timeRequired')); add(Boolean(v('reason')), msg('detailsRequired')) }
  if (kind === 'outing') { add(Boolean(v('from') && v('to') && v('to') >= v('from')), msg('dateRange')); const outingAgo = v('from') ? (today.getTime()-new Date(`${v('from')}T00:00:00`).getTime())/86400000 : Infinity; add((Boolean(v('from')) && v('from') >= todayIso) || outingAgo <= policy.fixDays, msg('outingRange', { days: policy.fixDays })); add(timeMinutes(v('outTime')) >= 0, msg('outTimeRequired')); add(!v('backTime') || timeMinutes(v('backTime')) !== timeMinutes(v('outTime')), msg('backAfterOut')); add(Boolean(v('company')), msg('companyRequired')); add(Boolean(v('project')), msg('projectRequired')); add(Boolean(v('customerName')), msg('customerNameRequired')); add(Boolean(v('address')), msg('addressRequired')); add(Boolean(v('workDetails')), msg('workDetailsRequired')); add(Boolean(v('phone')), msg('phoneRequired')); add(!v('phone') || /^(?:\d{1,10}|-)$/.test(v('phone')), msg('phoneInvalid')) }
  return checks
}

const INITIAL_DOCS: MockDocument[] = [
  { id: 1, no: 'LV-2026-0012', kind: 'leave', title: 'ลากิจ · 1 วัน', summary: '30 ต.ค. 2026 · ธุระส่วนตัว', employee: 'สมชาย ใจดี', department: 'การตลาด', date: '2026-10-10', status: 'pending_hr', leaveType:'personal', from:'2026-10-30', to:'2026-10-30', days:1, reason:'ธุระส่วนตัว' },
  { id: 2, no: 'LV-2026-0011', kind: 'leave', title: 'ลาพักร้อน · 3 วัน', summary: '18–20 พ.ย. 2026 · พักผ่อนปลายปี', employee: 'สมชาย ใจดี', department: 'การตลาด', date: '2026-10-12', status: 'pending_mgr', leaveType:'vacation', from:'2026-11-18', to:'2026-11-20', days:3, reason:'พักผ่อนปลายปี' },
  { id: 3, no: 'OT-2026-0008', kind: 'ot', title: 'ทำ OT · 2.5 ชั่วโมง', summary: '14 ต.ค. 2026 · ออกแบบแบนเนอร์งานอีเวนต์', employee: 'วีระ ศรีสุข', department: 'การตลาด', date: '2026-10-12', status: 'pending_mgr' },
  { id: 4, no: 'LV-2026-0010', kind: 'leave', title: 'ลาป่วย · 1 วัน', summary: '9 ต.ค. 2026 · แนบใบรับรองแพทย์', employee: 'วีระ ศรีสุข', department: 'การตลาด', date: '2026-10-12', status: 'pending_mgr', leaveType:'sick', from:'2026-10-09', to:'2026-10-09', days:1, reason:'ป่วย มีใบรับรองแพทย์' },
  { id: 6, no: 'LV-2026-0009', kind: 'leave', title: 'ลาพักร้อน · 3 วัน', summary: '15–17 มิ.ย. 2026 · เดินทางกับครอบครัว', employee: 'สมชาย ใจดี', department: 'การตลาด', date: '2026-05-19', status: 'approved', leaveType:'vacation', from:'2026-06-15', to:'2026-06-17', days:3, reason:'เดินทางกับครอบครัว' },
  { id: 7, no: 'LV-2026-0008', kind: 'leave', title: 'ลากิจ · 1 วัน', summary: '14 ก.ย. 2026 · ธุระที่ธนาคาร', employee: 'สมชาย ใจดี', department: 'การตลาด', date: '2026-09-09', status: 'rejected', note: 'ตรงกับช่วงปิดงบ ขอเลื่อนเป็นสัปดาห์ถัดไป', leaveType:'personal', from:'2026-09-14', to:'2026-09-14', days:1, reason:'ธุระที่ธนาคาร', rejectedBy:'manager' },
  { id: 8, no: 'TF-2026-0002', kind: 'timefix', title: 'ขอแก้เวลาเข้างาน', summary: '9 ต.ค. 2026 · ลืมสแกนเข้างานตอนเช้า', employee: 'ธนากร ปัญญา', department: 'ฝ่ายขาย', date: '2026-10-12', status: 'pending_mgr' },
  // ตัวอย่างเอกสารที่ถูกไม่อนุมัติแล้วยื่นฉบับแก้ไข: เลขที่เดิม สถานะ 'ยื่นแก้ไขใหม่' และเก็บประวัติรอบที่ 1
  {
    id: 9, no: 'LV-2026-0015', kind: 'leave', title: 'ลาพักร้อน · 3 วัน', summary: '23–25 พ.ย. 2026 · พักผ่อนปลายปีกับครอบครัว',
    employee: 'สมชาย ใจดี', department: 'การตลาด', date: '2026-11-10', status: 'pending_mgr', leaveType: 'vacation',
    from: '2026-11-23', to: '2026-11-25', days: 3, reason: 'พักผ่อนปลายปีกับครอบครัว',
    note: 'วันที่ 18–19 พ.ย. มีประชุมปิดงบการตลาด ขอให้เลื่อนวันลาเป็นสัปดาห์ถัดไป', rejectedBy: 'manager',
    revisionNo: 1, rejectionCount: 1, resubmittedAt: '2026-11-14T09:15:00+07:00', lastRejectedAt: '2026-11-11T14:20:00+07:00',
  },
]
const INITIAL_EMPLOYEES: MockEmployee[] = [
  { id:'e1', name:'สมชาย ใจดี', code:'BCG-0142', department:'การตลาด', email:'somchai@example.com', emailNotify:true, role:'พนักงาน', sick:30, personal:3, vacation:6, other:0, active:true, startDate:'2023-03-01', appointedDate:'2023-06-01' },
  { id:'e2', name:'นภา วงศ์สุข', code:'BCG-0107', department:'การตลาด', email:'napa@example.com', emailNotify:true, role:'ผู้จัดการแผนก', sick:30, personal:3, vacation:10, other:0, active:true, startDate:'2019-08-15', appointedDate:'2019-11-15' },
  { id:'e3', name:'วีระ ศรีสุข', code:'BCG-0155', department:'การตลาด', email:'weera@example.com', emailNotify:true, role:'พนักงาน', sick:30, personal:3, vacation:6, other:0, active:true, startDate:'2024-01-08', appointedDate:'2024-04-08' },
  { id:'e4', name:'ศิริพร แก้วมณี', code:'BCG-0021', department:'บุคคล', email:'siriporn@example.com', emailNotify:true, role:'HR', sick:30, personal:3, vacation:10, other:0, active:true, startDate:'2018-02-01', appointedDate:'2018-05-01' },
  { id:'e5', name:'ประเสริฐ ลิ้มสกุล', code:'BCG-0098', department:'ฝ่ายขาย', email:'prasert@example.com', emailNotify:true, role:'ผู้จัดการแผนก', sick:30, personal:3, vacation:10, other:0, active:true, startDate:'2020-06-01', appointedDate:'2020-09-01' },
  { id:'e6', name:'ธนากร ปัญญา', code:'BCG-0188', department:'ฝ่ายขาย', email:'thanakorn@example.com', emailNotify:false, role:'พนักงาน', sick:30, personal:3, vacation:6, other:0, active:true, startDate:'2025-02-03', appointedDate:'2025-05-03' },
]
const INITIAL_NOTIFICATIONS: MockNotification[] = [
  { id:1, title:'ใบ OT ของวีระ ศรีสุข รอพิจารณา', body:'14 ต.ค. 2026 · 18:00–20:30 · 2.5 ชั่วโมง', date:'2026-10-12T09:00:00+07:00', read:false, documentId:3 },
  { id:2, title:'ใบลาของสมชาย ใจดี รอ HR ตรวจ', body:'ลากิจ 30 ต.ค. 2026 · 1 วัน', date:'2026-10-12T10:00:00+07:00', read:false, documentId:1 },
  { id:3, title:'ผู้จัดการอนุมัติใบลาของคุณแล้ว', body:'เอกสารส่งต่อให้ HR ตรวจแล้ว', date:'2026-10-11T15:00:00+07:00', read:true, documentId:1 },
]
const MOCK_STORAGE_KEY = 'boswell-leave-v2-mock'
const SUBMISSION_DRAFT_KEY = 'dms-submission-draft:'
const submissionDraftFiles = new Map<number, { medicalCertificateFile: File | null; supportingDocumentFiles: File[] }>()
type SubmissionDraft = {
  formOpen: true
  selectedKind: DocKind | ''
  formValues: FormValues
  resubmissionSource: { id: number; no: string; note?: string; recordVersion: number } | null
}
function readSubmissionDraft(userId?: number): SubmissionDraft | null {
  if (!userId) return null
  try {
    const stored = sessionStorage.getItem(`${SUBMISSION_DRAFT_KEY}${userId}`)
    if (!stored) return null
    const draft = JSON.parse(stored) as Partial<SubmissionDraft>
    if (draft.formOpen !== true || !draft.formValues || typeof draft.formValues !== 'object') return null
    return {
      formOpen: true,
      selectedKind: draft.selectedKind ?? '',
      formValues: draft.formValues,
      resubmissionSource: draft.resubmissionSource ?? null,
    }
  } catch {
    return null
  }
}
// key ที่ Topbar ใช้ส่ง document id เมื่อคลิกแจ้งเตือน → ให้หน้าเอกสารเปิด popup รายละเอียดทันที
export const OPEN_DOCUMENT_KEY = 'dms-open-doc'
type MockSnapshot = { policy: MockPolicy; documents: MockDocument[]; employees: MockEmployee[]; notifications: MockNotification[]; mockRole: MockEmployee['role']; emailEnabled: boolean; ledgerEmployeeId: string; savedSignature?: string }
function readMockSnapshot(): Partial<MockSnapshot> {
  if (USE_DB) return {}
  try { return JSON.parse(localStorage.getItem(MOCK_STORAGE_KEY) ?? '{}') as Partial<MockSnapshot> } catch { return {} }
}

export default function DocumentPage({ translations, view = 'all', language = 'th' }: { translations: Translations; view?: View; language?: 'th' | 'en' }) {
  const rawCopy: any = translations.features.documentManagement
  // โหมด DB: ตัดข้อความตัวอย่างของ mock ออก เพราะ id จริงจะชนกับ id ของตัวอย่าง
  const copy: any = useMemo(() => USE_DB ? { ...rawCopy, sampleDocuments: {}, sampleNotifications: {} } : rawCopy, [rawCopy])
  const { user } = useAuth()
  const hasDocumentPermission = (permissionName: string) => Boolean(user && hasPermission(user, permissionName))
  const canSubmitDocuments = Boolean(user && (user.isSystemAdmin || hasPermission(user, 'ยื่นเอกสาร')))
  // การยื่นแก้ไขเอกสารที่ไม่อนุมัติเป็นสิทธิ์ของผู้ยื่นคำขอเดิมเท่านั้น
  // แม้โหมด "เอกสารที่เกี่ยวข้อง" จะมองเห็นเอกสารของคนอื่น ก็ไม่ควรแสดงปุ่มแก้ไขให้ผู้ดู
  const canResubmitDocument = (document: MockDocument) => Boolean(
    USE_DB
    && canSubmitDocuments
    && user
    && document.kind !== 'leave'
    && document.status === 'rejected'
    && Number(document.employeeUserId) === Number(user.id),
  )
  const canManagePolicy = hasDocumentPermission('จัดการนโยบายการลา')
  const canManageFlow = hasDocumentPermission('กำหนดขั้นตอนการยื่นเอกสาร')
  const canManageNotifications = hasDocumentPermission('จัดการการแจ้งเตือน')
  const canManageTaxCertificates = Boolean(user && (
    user.isSystemAdmin
    || (String(user.department ?? '').trim().toLowerCase() === 'hr div.' && hasPermission(user, 'จัดการสลิปเงินเดือน'))
  ))
  const canExportLedger = hasDocumentPermission('ส่งออกสมุดบันทึกการลา')
  const { showToast } = useToast()
  const dateText = (value: string) => new Intl.DateTimeFormat(copy.dateLocale, { day: 'numeric', month: 'short', year: '2-digit' }).format(new Date(`${value}T00:00:00`))
  const KIND_INFO = Object.fromEntries(Object.entries(KIND_INFO_DEFAULT).map(([key, info]) => [key, { ...info, title: copy.kinds[key as DocKind], description: copy.kindDescriptions[key as DocKind] }])) as typeof KIND_INFO_DEFAULT
  const LEAVE_TYPES = copy.leaveTypes
  const FORM_FIELDS = Object.fromEntries(Object.entries(FORM_FIELDS_DEFAULT).map(([kind, fields]) => [kind, fields.map((field) => ({ ...field, label: copy.fieldLabels[field.key as keyof typeof copy.fieldLabels] ?? field.label, ...(field.key === 'leaveType' ? { options: Object.fromEntries(Object.entries(LEAVE_TYPES).filter(([key]) => key !== 'compassionate_spouse_parent')) } : field.options ? { options: Object.fromEntries(Object.entries(field.options).map(([key, label]) => [key, copy.fieldOptions[key as keyof typeof copy.fieldOptions] ?? label])) } : {}) }))])) as typeof FORM_FIELDS_DEFAULT
  // cancelled: เอกสารถูกยกเลิก — คลิกแจ้งเตือนเข้ามายังต้องแสดงรายละเอียดได้ ไม่งั้น STATUS_INFO[status] เป็น undefined แล้วหน้าจอขาว
  const STATUS_INFO: Record<DisplayStatus, { label: string }> = {
    pending_mgr: { label: copy.statuses.pending_mgr },
    pending_exec: { label: copy.statuses.pending_exec },
    pending_hr: { label: copy.statuses.pending_hr },
    approved: { label: copy.statuses.approved },
    rejected: { label: copy.statuses.rejected },
    cancelled: { label: copy.statuses.cancelled },
    resubmitted: { label: copy.statuses.resubmitted },
  }

  const [policy, setPolicy] = useState<MockPolicy>(() => ({ ...INITIAL_POLICY, ...readMockSnapshot().policy }))
  const [policyDraft, setPolicyDraft] = useState<MockPolicy>(() => ({ ...INITIAL_POLICY, ...readMockSnapshot().policy }))
  const [documents, setDocuments] = useState<MockDocument[]>(() => USE_DB ? [] : (readMockSnapshot().documents ?? INITIAL_DOCS))
  const [employees, setEmployees] = useState(() => readMockSnapshot().employees ?? INITIAL_EMPLOYEES)
  const [dbPeople, setDbPeople] = useState<import('./services/employee-requests.service').ApiPerson[]>([])
  const [notifications, setNotifications] = useState(() => readMockSnapshot().notifications ?? INITIAL_NOTIFICATIONS)
  const [mockRole, setMockRole] = useState<MockEmployee['role']>(() => readMockSnapshot().mockRole ?? 'พนักงาน')
  const [ledgerEmployeeId, setLedgerEmployeeId] = useState(() => readMockSnapshot().ledgerEmployeeId ?? 'e1')
  const [ledgerPolicyYear, setLedgerPolicyYear] = useState(INITIAL_POLICY.year)
  const [ledgerPolicyYears, setLedgerPolicyYears] = useState<import('./services/employee-requests.service').ApiPolicyYear[]>([])
  const [notificationTab, setNotificationTab] = useState<'app' | 'email'>('app')
  const [emailEnabled, setEmailEnabled] = useState(() => readMockSnapshot().emailEnabled ?? true)
  const [employeeQuery, setEmployeeQuery] = useState('')
  const [dbEmployees, setDbEmployees] = useState<User[]>([])
  const [dbEmployeesLoading, setDbEmployeesLoading] = useState(false)
  const [dbEmployeesError, setDbEmployeesError] = useState('')
  const [selectedDocumentId, setSelectedDocumentId] = useState<number | null>(null)
  const [signingDocumentId, setSigningDocumentId] = useState<number | null>(null)
  const [savedSignature, setSavedSignature] = useState(() => readMockSnapshot().savedSignature ?? '')
  const [signatureImage, setSignatureImage] = useState('')
  const [signatureProcessing, setSignatureProcessing] = useState(false)
  const [rememberSignature, setRememberSignature] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  // ขอบเขตการแสดงผล: 'mine' = เฉพาะเอกสารของตัวเอง (ค่าเริ่มต้น) · 'related' = ของตัวเอง + ที่เกี่ยวข้อง
  const [scope, setScope] = useState<'mine' | 'related'>('mine')
  const [kindFilter, setKindFilter] = useState('all')
  // กรองตามแผนกของผู้ยื่น (ทางเลือก: 'all' = ทุกแผนก)
  const [departmentFilter, setDepartmentFilter] = useState('all')
  const [draftDepartment, setDraftDepartment] = useState('all')
  // กรองตามผู้ยื่น (ทางเลือก: 'all' = ทุกคน)
  const [employeeFilter, setEmployeeFilter] = useState('all')
  const [draftEmployee, setDraftEmployee] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [draftStatus, setDraftStatus] = useState('all')
  const [draftKind, setDraftKind] = useState('all')
  // จำมุมมอง card/list ไว้ตามผู้ใช้ (persist ใน localStorage แยกตาม email)
  const [layout, setLayout] = useState<'grid' | 'list'>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('doc:layout') ?? '{}') as Record<string, string>
      return stored[user?.email ?? 'guest'] === 'list' ? 'list' : 'grid'
    } catch { return 'grid' }
  })
  // บันทึกมุมมองที่เลือกไว้ตาม email ผู้ใช้ ให้จำได้แม้ออกจากระบบ/ปิดเบราว์เซอร์
  const changeLayout = (next: 'grid' | 'list') => {
    setLayout(next)
    try {
      const stored = JSON.parse(localStorage.getItem('doc:layout') ?? '{}') as Record<string, string>
      stored[user?.email ?? 'guest'] = next
      localStorage.setItem('doc:layout', JSON.stringify(stored))
    } catch { /* ignore */ }
  }
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [restoredSubmissionDraft] = useState(() => readSubmissionDraft(user?.id))
  const [restoredSubmissionFiles] = useState(() => user?.id ? submissionDraftFiles.get(user.id) : undefined)
  const [formOpen, setFormOpen] = useState(() => restoredSubmissionDraft?.formOpen ?? false)
  const [selectedKind, setSelectedKind] = useState<DocKind | ''>(() => restoredSubmissionDraft?.selectedKind ?? '')
  const [formValues, setFormValues] = useState<FormValues>(() => restoredSubmissionDraft?.formValues ?? {})
  const [medicalCertificateFile, setMedicalCertificateFile] = useState<File | null>(() => restoredSubmissionFiles?.medicalCertificateFile ?? null)
  const [supportingDocumentFiles, setSupportingDocumentFiles] = useState<File[]>(() => restoredSubmissionFiles?.supportingDocumentFiles ?? [])
  const [pendingSubmission, setPendingSubmission] = useState<{ kind: DocKind; values: FormValues } | null>(null)
  const [editingRequestId, setEditingRequestId] = useState<number | null>(null)
  const [editingRecordVersion, setEditingRecordVersion] = useState<number | null>(null)
  const [resubmissionSource, setResubmissionSource] = useState<{ id: number; no: string; note?: string; recordVersion: number } | null>(() => restoredSubmissionDraft?.resubmissionSource ?? null)
  const [rejectTarget, setRejectTarget] = useState<MockDocument | null>(null)
  const [rejectSubmitting, setRejectSubmitting] = useState(false)
  const [cancelTargetId, setCancelTargetId] = useState<number | null>(null)
  const [cancelSubmitting, setCancelSubmitting] = useState(false)
  const [leaveDatesEditOpen, setLeaveDatesEditOpen] = useState(false)
  const [leaveDatesEditSubmitting, setLeaveDatesEditSubmitting] = useState(false)
  const [docsLoading, setDocsLoading] = useState(false)
  const [docsError, setDocsError] = useState('')
  const [detail, setDetail] = useState<{ doc: MockDocument; recordVersion: number; canApprove: boolean; canCancel: boolean; canEdit: boolean; canViewMedicalCertificate: boolean; canEditRequestDates: boolean; editLogs: ApiEditLog[] } | null>(null)
  const [serverChecks, setServerChecks] = useState<FormCheck[]>([])
  const [validatingForm, setValidatingForm] = useState(false)

  const mapperText = useMemo(() => ({ locale: copy.dateLocale, kinds: copy.kinds, leaveTypes: copy.leaveTypes, day: copy.ledger.day, hour: copy.ledger.hour, hoursPerDay: policy.hoursPerDay, hourStep: policy.hourStep }), [copy, policy])
  const errorText = useCallback((error: unknown) => isCompanyModuleDisabledError(error) ? '' : translateServerErrorMessage(error instanceof ApiError && error.errors?.length
    ? toFormChecks(error.errors.map((item) => ({ ok: false, ...item })), copy).map((item) => item.message).join(' / ')
    : error instanceof Error ? error.message : 'Error', language), [copy, language])

  // Keep an unfinished submission when DocumentPage unmounts during navigation or this tab reloads.
  useEffect(() => {
    if (!user?.id) return
    const key = `${SUBMISSION_DRAFT_KEY}${user.id}`
    if (!formOpen && pendingSubmission === null) {
      try { sessionStorage.removeItem(key) } catch { /* browser storage may be unavailable */ }
      submissionDraftFiles.delete(user.id)
      return
    }
    const draft: SubmissionDraft = { formOpen: true, selectedKind, formValues, resubmissionSource }
    try { sessionStorage.setItem(key, JSON.stringify(draft)) } catch { /* browser storage may be unavailable */ }
    submissionDraftFiles.set(user.id, { medicalCertificateFile, supportingDocumentFiles })
  }, [user?.id, formOpen, selectedKind, formValues, resubmissionSource, pendingSubmission, medicalCertificateFile, supportingDocumentFiles])

  // เก็บ mock ลง localStorage เฉพาะโหมด mock
  useEffect(() => {
    if (USE_DB) return
    const snapshot: MockSnapshot = { policy, documents, employees, notifications, mockRole, emailEnabled, ledgerEmployeeId, savedSignature }
    try { localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(snapshot)) } catch (error) { console.warn('Could not save mock leave data', error) }
  }, [policy, documents, employees, notifications, mockRole, emailEnabled, ledgerEmployeeId, savedSignature])

  const selectedDocument = USE_DB ? detail?.doc ?? null : documents.find((doc) => doc.id === selectedDocumentId) ?? null
  const recordVersionFor = (doc: MockDocument | null | undefined) => Number(doc && detail?.doc.id === doc.id ? detail.recordVersion : doc?.recordVersion ?? 1)
  // โหมด DB: dialog ลายเซ็นเปิดเฉพาะเมื่อผู้ใช้กดปุ่มเซ็นเอง (signingDocumentId ตั้งเอง) ไม่ fallback ไป detail — ไม่งั้น dialog จะเด้งทับ popup รายละเอียด
  const signingDocument = signingDocumentId === null ? null : documents.find((doc) => doc.id === signingDocumentId) ?? detail?.doc ?? null
  const detailValues = selectedDocument?.formData ?? {}
  const currentSubmitter = mockRole === 'พนักงาน' ? employees[0] : mockRole === 'ผู้จัดการแผนก' ? employees[1] : employees[3]
  const currentSubmitterName = USE_DB ? ((user as unknown as { name?: string } | null)?.name ?? '') : currentSubmitter.name
  const canCancel = mockRole === 'พนักงาน'
  const baseFormChecks = USE_DB ? serverChecks : selectedKind ? validateSubmission(selectedKind, { ...formValues }, documents, currentSubmitter, policy, copy) : []
  const outingRequiredFields: Array<[string, string]> = [
    ['from', 'validRange'],
    ['to', 'validRange'],
    ['outTime', 'outTimeRequired'],
    ['company', 'companyRequired'],
    ['project', 'projectRequired'],
    ['customerName', 'customerNameRequired'],
    ['address', 'addressRequired'],
    ['workDetails', 'workDetailsRequired'],
    ['phone', 'phoneRequired'],
  ]
  const outingRequiredChecks: FormCheck[] = selectedKind === 'outing'
    ? outingRequiredFields.map(([field, key]) => ({
      ok: Boolean(String(formValues[field] ?? '').trim()),
      message: String(copy.validation[key] ?? key),
      key,
    }))
    : []
  const outingPhone = String(formValues.phone ?? '').trim()
  const outingPhoneCheck: FormCheck[] = selectedKind === 'outing' && outingPhone
    ? [{
      ok: /^(?:\d{1,10}|-)$/.test(outingPhone),
      message: String(copy.validation.phoneInvalid ?? 'phoneInvalid'),
      key: 'phoneInvalid',
    }]
    : []
  const outingCheckKeys = [...outingRequiredFields.map(([, key]) => key), 'phoneInvalid']
  const emergencyServerCheck = selectedKind === 'leave' && formValues.leaveType === 'emergency'
    ? baseFormChecks.find((check) => check.key === 'emergencyLimit')
    : undefined
  const emergencyDays = Number(formValues.days)
    || (Number(formValues.hours) > 0 ? Number(formValues.hours) / policy.hoursPerDay : 0)
  const emergencyLimitCheck: FormCheck[] = selectedKind === 'leave' && formValues.leaveType === 'emergency'
    ? [{
      ok: emergencyDays <= policy.emergencyMaxDays && emergencyServerCheck?.ok !== false,
      message: emergencyServerCheck?.message
        ?? String(copy.validation.emergencyLimit ?? '')
          .replace('{days}', String(policy.emergencyMaxDays))
          .replace('{limit}', String(policy.emergencyMaxDays)),
      key: 'emergencyLimit',
    }]
    : []
  const formChecks = [
    ...baseFormChecks.filter((check) => (
      !(selectedKind === 'outing' && outingCheckKeys.includes(check.key ?? ''))
      && !(selectedKind === 'leave' && formValues.leaveType === 'emergency' && check.key === 'emergencyLimit')
    )),
    ...outingRequiredChecks,
    ...outingPhoneCheck,
    ...emergencyLimitCheck,
  ]
  const certificateRequired = formChecks.some((check) => !check.ok && check.key === 'certificateRequired')
  // โหมด DB: ผู้ยื่นเซ็นตอนส่งเอกสารแล้ว จึงไม่มีขั้น "เซ็นภายหลัง"
  const canSignAsSubmitter = (doc: MockDocument) => !USE_DB && mockRole === 'พนักงาน' && doc.employee === 'สมชาย ใจดี' && doc.status.startsWith('pending') && !doc.signatures?.['ผู้ยื่น']
  // โหมด DB: ถ้าอยู่ในหน้ารายละเอียด ให้ปุ่มเซ็นเปิด dialog ทับ popup รายละเอียดได้ตั้งใจ — แต่ต้องตั้ง signingDocumentId เองเท่านั้น
  const signatureStage = (doc: MockDocument): SignatureStage => canSignAsSubmitter(doc) ? 'ผู้ยื่น' : doc.status === 'pending_mgr' ? 'ผู้จัดการแผนก' : doc.status === 'pending_exec' ? 'ผู้ประกอบการ' : 'HR'

  // ---------- โหลดข้อมูลจาก API ----------
  const reload = useCallback(async () => {
    if (!USE_DB) return
    setDocsLoading(true); setDocsError('')
    try {
      // หน้าเอกสารรายบุคคล (view 'all'): ปุ่มสลับ "ของตัวเอง" / "ที่เกี่ยวข้อง" — mine=me ให้ server กรองเฉพาะเอกสารของผู้ใช้
      const rows = await listRequests(view === 'pending' ? { awaiting: 'me' } : view === 'all' && scope === 'mine' ? { mine: 'me' } : {})
      setDocuments(rows.filter((row) => row.status !== 'cancelled').map((row) => mapListRow(row, mapperText)))
    } catch (error) { setDocsError(errorText(error)) } finally { setDocsLoading(false) }
  }, [view, scope, mapperText, errorText])

  useEffect(() => { if (USE_DB && ['all', 'pending', 'ledger', 'calendar'].includes(view)) void reload() }, [view, reload])

  // Real-time: ไม่ poll ตามเวลาแล้ว — รีเฟรชเมื่อ "มีการกระทำ" เท่านั้น (event dms:doc-data-changed)
  // และตอนกลับมาที่แท็บ/โฟกัสหน้าต่าง (ครั้งเดียวต่อการกลับมา ไม่รบกวนระหว่างใช้งาน)
  // เงื่อนไข: ไม่รีเฟรชระหว่างที่ผู้ใช้กำลังกรอกฟอร์ม/เซ็น/ยืนยันอะไรอยู่ — รอให้ทำจนเสร็จแล้วค่อยรีเฟรช
  const realtimeBusyRef = useRef(false)
  useEffect(() => {
    if (!USE_DB) return
    realtimeBusyRef.current = formOpen || pendingSubmission !== null || signingDocumentId !== null || rejectTarget !== null || cancelTargetId !== null
  }, [formOpen, pendingSubmission, signingDocumentId, rejectTarget, cancelTargetId])
  useEffect(() => {
    if (!USE_DB || !['all', 'pending', 'ledger', 'calendar'].includes(view)) return
    const refreshQuietly = () => {
      if (document.hidden || realtimeBusyRef.current) return
      void reload()
      if (selectedDocumentId !== null) {
        // รายละเอียดที่เปิดค้างไว้ก็อัปเดตตาม (สถานะเปลี่ยน เช่น ถูกอนุมัติแล้ว ต้องเห็นทันที)
        getRequest(selectedDocumentId).then((row) => setDetail({ doc: mapDetail(row, mapperText), recordVersion: Number(row.recordVersion ?? 1), canApprove: row.canApprove, canCancel: row.canCancel, canEdit: Boolean(row.canEdit), canViewMedicalCertificate: row.canViewMedicalCertificate, canEditRequestDates: Boolean(row.canEditRequestDates), editLogs: row.editLogs ?? [] })).catch(() => {})
      }
    }
    window.addEventListener('dms:doc-data-changed', refreshQuietly)
    window.addEventListener('focus', refreshQuietly)
    document.addEventListener('visibilitychange', refreshQuietly)
    return () => {
      window.removeEventListener('dms:doc-data-changed', refreshQuietly)
      window.removeEventListener('focus', refreshQuietly)
      document.removeEventListener('visibilitychange', refreshQuietly)
    }
  }, [view, reload, selectedDocumentId, mapperText])

  // โหมด DB: รวมแจ้งเตือนเอกสารและคำขอทวิ 50 ไว้ในกล่องเดียวกัน
  const reloadNotifications = useCallback(async () => {
    if (!USE_DB) return
    const [documentsResult, taxCertificatesResult] = await Promise.allSettled([
      listNotifications(),
      listTaxCertificateNotifications(),
    ])
    if (documentsResult.status === 'rejected' && taxCertificatesResult.status === 'rejected') {
      showToast(errorText(documentsResult.reason), 'error')
      return
    }
    const documentNotifications = documentsResult.status === 'fulfilled'
      ? documentsResult.value.map((row) => ({
        id: row.notificationId,
        title: `${row.employeeName} · ${mapperText.kinds[row.kind] ?? row.requestNo}`,
        // แสดงสถานะเป็นข้อความที่อ่านได้ เช่น "ยกเลิกแล้ว" / "รอผู้จัดการแผนก" (ไม่แสดง enum ดิบ)
        body: row.event === 'leave_dates_edited' || row.event === 'outing_dates_edited'
          ? copy.notifications.requestDatesEdited ?? copy.notifications.leaveDatesEdited ?? 'HR แก้ไขวันที่ของคุณแล้ว'
          : row.event === 'requested_info'
            ? [copy.detail.requestInfoReason ?? 'ข้อมูลที่ผู้พิจารณาขอเพิ่มเติม', row.infoRequestNote ?? '', copy.statuses[row.status as keyof typeof copy.statuses] ?? row.status].filter(Boolean).join(' · ')
            : [row.reason ?? row.otTask ?? row.place ?? '', copy.statuses[row.status as keyof typeof copy.statuses] ?? row.status].filter(Boolean).join(' · '),
        date: row.createdAt,
        read: row.isRead,
        documentId: row.id,
        event: row.event,
      }))
      : []
    const taxCertificateNotifications = taxCertificatesResult.status === 'fulfilled'
      ? taxCertificatesResult.value.map((row) => {
        const fill = (template: string, values: Record<string, string>) =>
          template.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '')
        const year = new Intl.DateTimeFormat(copy.dateLocale, { year: 'numeric' }).format(new Date(row.taxYear, 0, 1))
        return {
          id: -row.notificationId,
          title: fill(copy.notifications.taxCertificateTitle, { name: row.employeeName, year }),
          body: fill(copy.notifications.taxCertificateBody, { reason: row.requestReason ?? '' }),
          date: row.createdAt,
          read: row.isRead,
          taxCertificateNotificationId: row.notificationId,
          taxCertificateId: row.taxCertificateId,
          event: 'tax_certificate_requested',
        }
      })
      : []
    setNotifications([...documentNotifications, ...taxCertificateNotifications].sort(
      (left, right) => new Date(right.date).getTime() - new Date(left.date).getTime(),
    ))
    if (documentsResult.status === 'rejected') showToast(errorText(documentsResult.reason), 'error')
    if (taxCertificatesResult.status === 'rejected') showToast(errorText(taxCertificatesResult.reason), 'error')
  }, [mapperText, errorText, showToast, copy.dateLocale, copy.notifications])
  useEffect(() => { if (USE_DB && view === 'notifications') void reloadNotifications() }, [view, reloadNotifications])
  // Real-time หน้าแจ้งเตือน: ไม่ poll ตามเวลา — รีเฟรชเมื่อมีการกระทำ (event) + ตอนกลับมาที่แท็บ
  useEffect(() => {
    if (!USE_DB || view !== 'notifications') return
    const refreshQuietly = () => { if (!document.hidden) void reloadNotifications() }
    window.addEventListener('dms:doc-data-changed', refreshQuietly)
    window.addEventListener('focus', refreshQuietly)
    document.addEventListener('visibilitychange', refreshQuietly)
    return () => {
      window.removeEventListener('dms:doc-data-changed', refreshQuietly)
      window.removeEventListener('focus', refreshQuietly)
      document.removeEventListener('visibilitychange', refreshQuietly)
    }
  }, [view, reloadNotifications])

  // Topbar คลิกแจ้งเตือน → ส่ง document id มาทาง sessionStorage + custom event → เปิด popup รายละเอียดเอกสารทันที
  // (custom event สำคัญ: ถ้าอยู่หน้าเอกสารอยู่แล้ว component ไม่ re-mount effect ต้องฟัง event เอง)
  const openDocumentFromSession = () => {
    const raw = sessionStorage.getItem(OPEN_DOCUMENT_KEY)
    if (!raw) return
    sessionStorage.removeItem(OPEN_DOCUMENT_KEY)
    const id = Number(raw)
    if (Number.isSafeInteger(id) && id > 0) setSelectedDocumentId(id)
  }
  useEffect(() => {
    if (!USE_DB) return
    openDocumentFromSession()
    const handler = () => openDocumentFromSession()
    window.addEventListener('dms:open-doc', handler)
    return () => window.removeEventListener('dms:open-doc', handler)
  }, [view])

  // Event กลาง: ยิงเมื่อมีการกระทำในโมดูลเอกสารสำเร็จ (ยื่น/อนุมัติ/ปฏิเสธ/ยกเลิก/แก้พนักงาน/อ่านแจ้งเตือน ฯลฯ)
  // เพื่อให้ badge (sidebar / topbar) รีเฟรชทันทีโดยไม่ต้องรอ polling
  const notifyDocChanged = useCallback(() => window.dispatchEvent(new Event('dms:doc-data-changed')), [])

  // เมื่อคำขอถูกแก้ไขจากอีกหน้าต่างระหว่างที่ผู้ใช้กำลังดำเนินการ
  // ปิดข้อมูลชุดเก่า โหลดรายการใหม่ แล้วให้ผู้ใช้เปิดรายละเอียดล่าสุดเอง
  const isStaleMutation = (error: unknown) => error instanceof ApiError
    && (error.status === 409 && error.message.includes('โหลดข้อมูลล่าสุด')
      || error.status === 400 && error.message.startsWith('ข้อมูลคำขอล้าสมัย'))
  const reloadAfterStaleMutation = useCallback(async () => {
    setSelectedDocumentId(null)
    setDetail(null)
    setSigningDocumentId(null)
    setRejectTarget(null)
    setCancelTargetId(null)
    setLeaveDatesEditOpen(false)
    setFormOpen(false)
    setEditingRequestId(null)
    setEditingRecordVersion(null)
    setPendingSubmission(null)
    setSelectedKind('')
    setFormValues({})
    setMedicalCertificateFile(null)
    setSupportingDocumentFiles([])
    setResubmissionSource(null)
    await reload()
    notifyDocChanged()
    showToast(language === 'th'
      ? 'ข้อมูลคำขอถูกแก้ไขแล้ว โหลดข้อมูลล่าสุดเรียบร้อย กรุณาเปิดดูใหม่'
      : 'This request was updated. The latest data was loaded; please reopen it.', 'error')
  }, [language, notifyDocChanged, reload, showToast])

  // นโยบาย + ลายเซ็นที่จดจำไว้ + รายชื่อพนักงาน (ledger)
  useEffect(() => {
    if (!USE_DB) return
    if (['all', 'pending', 'ledger', 'employees', 'policy'].includes(view)) {
      getPolicy().then((p) => {
        const next: MockPolicy = { ...INITIAL_POLICY, ...p, expiry: p.expiryDate }
        setPolicy(next); setPolicyDraft(next); setLedgerPolicyYear(p.year)
      }).catch((error) => showToast(errorText(error), 'error'))
    }
    if (view === 'ledger') listPolicyYears().then(setLedgerPolicyYears).catch((error) => showToast(errorText(error), 'error'))
    if (view === 'all' || view === 'pending') getMySignature().then((r) => setSavedSignature(r.signature)).catch((error) => showToast(errorText(error), 'error'))
    if (view === 'ledger' || view === 'employees') listPeople().then((rows) => setDbPeople(rows)).catch((error) => showToast(errorText(error), 'error'))
  }, [view, errorText, showToast])

  // รายละเอียดเอกสาร (ลายเซ็น, formData, canApprove/canCancel จาก server)
  useEffect(() => {
    if (!USE_DB) return
    if (selectedDocumentId === null) { setDetail(null); return }
    let cancelled = false
    getRequest(selectedDocumentId)
      .then((row) => { if (!cancelled) setDetail({ doc: mapDetail(row, mapperText), recordVersion: Number(row.recordVersion ?? 1), canApprove: row.canApprove, canCancel: row.canCancel, canEdit: Boolean(row.canEdit), canViewMedicalCertificate: row.canViewMedicalCertificate, canEditRequestDates: Boolean(row.canEditRequestDates), editLogs: row.editLogs ?? [] }) })
      .catch((error) => { if (!cancelled) { showToast(errorText(error), 'error'); setSelectedDocumentId(null) } })
    return () => { cancelled = true }
  }, [selectedDocumentId, mapperText, errorText, showToast])

  // เช็คลิสต์ในฟอร์มจาก server (debounce 300ms)
  useEffect(() => {
    if (!USE_DB || !selectedKind) {
      setServerChecks([])
      setValidatingForm(false)
      return
    }
    let cancelled = false
    setServerChecks([])
    setValidatingForm(true)
    const timer = window.setTimeout(() => {
      validateRequestDryRun(selectedKind, formValues)
        .then((r) => { if (!cancelled) setServerChecks(toFormChecks(r.checks, copy)) })
        .catch((error: unknown) => { if (!cancelled) setServerChecks([{ ok: false, message: errorText(error) }]) })
        .finally(() => { if (!cancelled) setValidatingForm(false) })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [selectedKind, formValues, copy, errorText])

  useEffect(() => {
    if (signingDocumentId === null && !pendingSubmission) return
    setSignatureImage(savedSignature)
  }, [signingDocumentId, pendingSubmission, savedSignature])

  const pageTitle = view === 'pending' ? copy.pendingTitle : view === 'ledger' ? copy.ledgerTitle : view === 'calendar' ? copy.calendarTitle : view === 'employees' ? copy.employeesTitle : view === 'policy' ? copy.policyTitle : view === 'flowRules' ? copy.flowRulesTitle : view === 'notifications' ? copy.notificationsTitle : copy.allTitle
  const visibleDocs = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('th')
    return documents.filter((doc) => {
      // โหมด DB: server กรองสิทธิ์การมองเห็นและกรองหน้า pending (awaiting=me) ให้แล้ว
      const roleMatches = USE_DB || view === 'pending' || mockRole === 'HR'
        || (mockRole === 'พนักงาน' && doc.employee === 'สมชาย ใจดี')
        || (mockRole === 'ผู้จัดการแผนก' && doc.department === 'การตลาด')
      const displayStatus = displayStatusOf(doc)
      const statusMatches = USE_DB && view === 'pending'
        ? true
        : view === 'pending' ? doc.status === 'pending_hr' && doc.employee !== 'ศิริพร แก้วมณี'
          : statusFilter === 'all' || (statusFilter === 'pending' ? displayStatus.startsWith('pending') : displayStatus === statusFilter)
      const group = KIND_INFO[doc.kind].group
      const kindMatches = kindFilter === 'all' || group === kindFilter || doc.kind === kindFilter
      const searchMatches = !query || [doc.no, doc.title, doc.summary, doc.employee, doc.department, doc.note].some((field) => String(field ?? '').toLocaleLowerCase('th').includes(query))
      const departmentMatches = departmentFilter === 'all' || doc.department === departmentFilter
      const employeeMatches = employeeFilter === 'all' || doc.employee === employeeFilter
      return roleMatches && statusMatches && kindMatches && searchMatches && departmentMatches && employeeMatches
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documents, kindFilter, mockRole, search, statusFilter, view, copy, departmentFilter, employeeFilter])
  // ตัวเลือกแผนก: โหมด DB ใช้แผนกทั้งหมดของบริษัท (เหมือน "ทุกสถานะ" ที่เป็นตัวเลือกคงที่) ไม่จำกัดเฉพาะแผนกที่มีเอกสารแล้ว
  const [allDepartments, setAllDepartments] = useState<string[]>([])
  useEffect(() => {
    if (!USE_DB) return
    let cancelled = false
    listDepartments()
      .then((response) => { if (!cancelled) setAllDepartments(response.data.filter((department) => Boolean(department.isActive) && department.companyId === user?.company?.id).map((department) => department.name).sort((left, right) => left.localeCompare(right))) })
      .catch(() => { /* โหลดไม่สำเร็จ → fallback ใช้แผนกจากเอกสารที่มีอยู่ */ })
    return () => { cancelled = true }
  }, [user?.company?.id])
  const departmentOptions = useMemo(
    () => Array.from(new Set([...allDepartments, ...documents.map((doc) => doc.department).filter(Boolean)])).sort((left, right) => left.localeCompare(right)),
    [allDepartments, documents],
  )
  // ตัวเลือกผู้ยื่น: จากเอกสารที่มองเห็น
  const employeeOptions = useMemo(() => Array.from(new Set(documents.map((doc) => doc.employee).filter(Boolean))).sort((left, right) => left.localeCompare(right)), [documents])

  // จำนวนเอกสารแยกตามสถานะที่แสดงผล (เอกสารที่ยื่นแก้ไขแล้วนับเป็น "ยื่นแก้ไขใหม่" ไม่ปนกับรอพิจารณา)
  const statusCounts = useMemo(() => {
    const counts = { all: documents.length, pending: 0, resubmitted: 0, rejected: 0, approved: 0 }
    for (const doc of documents) {
      const status = displayStatusOf(doc)
      if (status === 'resubmitted') counts.resubmitted += 1
      else if (status.startsWith('pending')) counts.pending += 1
      else if (status === 'rejected') counts.rejected += 1
      else if (status === 'approved') counts.approved += 1
    }
    return counts
  }, [documents])
  const statusTabs: Array<{ key: string; label: string; count: number }> = [
    { key: 'all', label: copy.filters.all, count: statusCounts.all },
    { key: 'pending', label: copy.filters.pending, count: statusCounts.pending },
    { key: 'resubmitted', label: copy.statuses.resubmitted, count: statusCounts.resubmitted },
    { key: 'rejected', label: copy.statuses.rejected, count: statusCounts.rejected },
    { key: 'approved', label: copy.statuses.approved, count: statusCounts.approved },
  ]
  const changeStatusFilter = (status: string) => {
    setStatusFilter(status)
    setDraftStatus(status)
    setPage(1)
  }

  // แบ่งหน้า (เหมือนหน้าจอ survey): ทั้ง pending และ all ใช้ pagination
  const totalDocs = visibleDocs.length
  const totalPages = Math.max(Math.ceil(totalDocs / pageSize), 1)
  const pageSafe = Math.max(1, Math.min(page, totalPages))
  const pagedDocs = visibleDocs.slice((pageSafe - 1) * pageSize, pageSafe * pageSize)
  const resetPage = () => setPage(1)

  // สมุดบันทึกการลา: โหมด DB แสดงของตัวเองเป็นค่าเริ่มต้น (ถ้าอยู่ในรายชื่อ) — ถ้าจะดูของคนอื่นค่อยเลือกจาก dropdown
  useEffect(() => {
    if (!USE_DB || dbPeople.length === 0) return
    const mine = dbPeople.find((person) => person.id === user?.id)
    if (mine && String(mine.id) !== ledgerEmployeeId) setLedgerEmployeeId(String(mine.id))
  }, [dbPeople, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const availableLedgerEmployees = USE_DB
    ? dbPeople.map((person) => ({
        id: String(person.id), name: person.name, code: person.employeeCode ?? '', department: person.departmentName ?? '',
        sick: person.sick, personal: person.personal, vacation: person.vacation, other: person.other, active: person.isActive,
        role: 'พนักงาน' as const, email: person.email, emailNotify: Boolean(person.emailNotificationsEnabled),
        startDate: person.startDate ?? '', appointedDate: person.appointedDate ?? '',
      }))
    : mockRole === 'HR' ? employees : mockRole === 'ผู้จัดการแผนก' ? employees.filter((employee) => employee.id === 'e2') : employees.filter((employee) => employee.id === 'e1')
  const ledgerEmployee = availableLedgerEmployees.find((employee) => employee.id === ledgerEmployeeId) ?? availableLedgerEmployees[0] ?? employees[0]
  const availablePolicyYears = ledgerPolicyYears.length
    ? ledgerPolicyYears
    : [{ year: policy.year, yearStart: policy.yearStart, yearEnd: policy.yearEnd }]
  const selectedLedgerPolicy = availablePolicyYears.find((item) => item.year === ledgerPolicyYear) ?? availablePolicyYears[0]
  // สมุดบันทึกการลา: แสดงเฉพาะรายการที่ยังไม่ถูกปฏิเสธ (ปฏิเสธแล้วต้องไม่ค้างในสมุด)
  const ledgerRows = documents.filter((doc) => doc.kind === 'leave' && doc.status !== 'rejected' && (!USE_DB || doc.employee === ledgerEmployee.name)
    && (!USE_DB || !selectedLedgerPolicy || Boolean(doc.from && doc.from >= selectedLedgerPolicy.yearStart && doc.from <= selectedLedgerPolicy.yearEnd)))
    .sort((left, right) => (left.from ?? '').localeCompare(right.from ?? ''))
  // ชื่อบริษัทเต็มบนหัวกระดาษสมุดบันทึกการลา — อิงบริษัทของผู้ใช้ + ภาษาที่เลือก
  const COMPANY_FULL_NAMES: Record<string, Record<'th' | 'en', string>> = {
    boswell: { th: 'บริษัท บอสเวลล์ คอนเนคชั่น กรุ๊ป จำกัด', en: 'Boswell Connection Group Co., Ltd.' },
    'big money': { th: 'บริษัท บิ๊ก มันนี่ พลัส จำกัด', en: 'Big Money Plus Co., Ltd' },
    'boswell digital': { th: 'บริษัท บอสเวลล์ ดิจิทัล โฮลดิ้ง จำกัด', en: 'Boswell Digital Holding Co., Ltd' },
  }
  const companyKey = Object.keys(COMPANY_FULL_NAMES).find((key) => (user?.company?.name ?? '').trim().toLowerCase().includes(key))
  const ledgerCompanyName = companyKey ? COMPANY_FULL_NAMES[companyKey][language] : user?.company?.name

  useEffect(() => {
    if (view !== 'employees') return
    let cancelled = false
    const loadEmployees = async () => {
      setDbEmployeesLoading(true)
      setDbEmployeesError('')
      try {
        const firstPage = await listUsers({ status: 'all', page: 1, limit: 100 })
        const pages = await Promise.all(Array.from({ length: Math.max(0, firstPage.pagination.totalPages - 1) }, (_, index) => listUsers({ status: 'all', page: index + 2, limit: 100 })))
        const rows = [
          ...firstPage.data,
          ...pages.flatMap((page) => page.data),
        ].filter((employee) => !user?.company?.id || employee.companyId === user.company.id)
        if (!cancelled) setDbEmployees(rows)
      } catch (error) {
        if (!cancelled) setDbEmployeesError(error instanceof Error ? error.message : copy.employees.loadError)
      } finally {
        if (!cancelled) setDbEmployeesLoading(false)
      }
    }
    void loadEmployees()
    return () => { cancelled = true }
  }, [view, user?.company?.id, copy.employees.loadError])

  const submitMock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedKind) return
    if (USE_DB) {
      if (validatingForm || serverChecks.length === 0 || formChecks.some((check) => !check.ok)) return
    } else {
      const submitter = mockRole === 'พนักงาน' ? employees[0] : mockRole === 'ผู้จัดการแผนก' ? employees[1] : employees[3]
      const checks = validateSubmission(selectedKind, { ...formValues }, documents, submitter, policy, copy)
      if (checks.some((check) => !check.ok)) return
    }
    if (USE_DB && editingRequestId !== null) {
      const requestId = editingRequestId
      try {
        await updateRequest(requestId, { kind: selectedKind, values: { ...formValues }, recordVersion: editingRecordVersion ?? detail?.recordVersion ?? 1 })
        setEditingRequestId(null); setEditingRecordVersion(null)
        setFormOpen(false); setSelectedKind(''); setFormValues({}); setMedicalCertificateFile(null); setSupportingDocumentFiles([])
        await reload()
        setSelectedDocumentId(requestId)
        showToast(copy.messages.updatedToast ?? 'บันทึกการแก้ไขแล้ว', 'success')
        notifyDocChanged()
      } catch (error) {
        if (isStaleMutation(error)) await reloadAfterStaleMutation()
        else showToast(errorText(error), 'error')
      }
      return
    }
    setPendingSubmission({ kind:selectedKind, values:{ ...formValues } })
    setSignatureImage(savedSignature)
    setFormOpen(false)
  }

  const resubmitRejectedDocument = () => {
    if (!selectedDocument || !detail || !canSubmitDocuments
      || selectedDocument.kind === 'leave'
      || selectedDocument.employeeUserId !== user?.id || selectedDocument.status !== 'rejected') return
    setEditingRequestId(null)
    setEditingRecordVersion(null)
    setSelectedKind(selectedDocument.kind)
    setFormValues({ ...detailValues })
    setMedicalCertificateFile(null)
    setSupportingDocumentFiles([])
    setResubmissionSource({ id: selectedDocument.id, no: selectedDocument.no, note: selectedDocument.note, recordVersion: detail.recordVersion })
    setDetail(null)
    setSelectedDocumentId(null)
    setFormOpen(true)
  }

  const editPendingDocument = () => {
    if (!selectedDocument || !detail?.canEdit || selectedDocument.employeeUserId !== user?.id) return
    setEditingRequestId(selectedDocument.id)
    setEditingRecordVersion(detail.recordVersion)
    setSelectedKind(selectedDocument.kind)
    setFormValues({ ...detailValues })
    setMedicalCertificateFile(null)
    setSupportingDocumentFiles([])
    setResubmissionSource(null)
    setDetail(null)
    setSelectedDocumentId(null)
    setFormOpen(true)
  }

  const updateFormValue = (key: string, value: string | boolean) => {
    if (key === 'leaveType' && value !== 'sick') {
      setMedicalCertificateFile(null)
      setFormValues((current) => ({ ...current, cert: false }))
    }
    if (key === 'leaveType' && value !== formValues.leaveType) setSupportingDocumentFiles([])
    setFormValues((current) => {
      const next = { ...current, [key]:value }
      if (key === 'leaveType' && value !== 'compassionate_employee_family') delete next.compassionateRelation
      if (key === 'leaveType' && value === 'compassionate_employee_family' && value !== current.leaveType) next.compassionateRelation = 'select_case'
      if ((selectedKind === 'leave' || selectedKind === 'outing') && (key === 'from' || key === 'to')) {
        if (next.from && !next.to) next.to = next.from
        if (next.to && !next.from) next.from = next.to
        if (key === 'from' && next.from && next.to && String(next.to) < String(next.from)) next.to = next.from
        const isCalendarLeave = selectedKind === 'leave' && calendarLeaveMax(String(next.leaveType ?? ''), policy, String(next.compassionateRelation ?? '')) !== null
        const isCompassionateLeave = selectedKind === 'leave' && ['compassionate_employee_family', 'compassionate_spouse_parent'].includes(String(next.leaveType ?? ''))
        next.days = String((isCalendarLeave
          ? isCompassionateLeave
            ? workdaysBetween(String(next.from ?? ''), String(next.to ?? ''))
            : calendarDaysBetween(String(next.from ?? ''), String(next.to ?? ''))
          : daysBetween(String(next.from ?? ''), String(next.to ?? ''))) || '')
        const autoDays = Number(next.days) || 0
        next.hours = isCalendarLeave ? '' : autoDays > 0 ? String(autoDays * policy.hoursPerDay) : ''
      }
      if (selectedKind === 'leave' && key === 'leaveType') {
        const specialLeave = calendarLeaveMax(String(value), policy, String(next.compassionateRelation ?? '')) !== null
        if (next.from && next.to) {
          const dateDays = specialLeave
            ? ['compassionate_employee_family', 'compassionate_spouse_parent'].includes(String(value))
              ? workdaysBetween(String(next.from), String(next.to))
              : calendarDaysBetween(String(next.from), String(next.to))
            : daysBetween(String(next.from), String(next.to))
          next.days = String(dateDays || '')
        }
        next.byHour = !['emergency', 'personal', 'sick', 'unpaid'].includes(String(next.leaveType)) ? false : (current.byHour === true)
        if (next.byHour === true) { next.start = ''; next.end = ''; next.to = next.from ?? '' }
        if (specialLeave) next.hours = ''
      }
      if (selectedKind === 'leave' && ['emergency', 'personal', 'sick', 'unpaid'].includes(String(next.leaveType)) && next.byHour === true) {
        next.to = next.from ?? ''
        const duration = (timeMinutes(String(next.end ?? '')) - timeMinutes(String(next.start ?? ''))) / 60
        next.hours = duration > 0 ? String(Math.ceil(duration / policy.hourStep) * policy.hourStep) : ''
        next.days = duration > 0 ? String(Math.ceil(duration / policy.hourStep) * policy.hourStep / policy.hoursPerDay) : ''
      }
      // จำนวนชั่วโมง: ระบบคำนวณจากเวลาเริ่ม/สิ้นสุดเท่านั้น ปิดไม่ให้กรอกเอง
      if (selectedKind === 'leave' && key === 'hours') {
        next.hours = ''
        next.byHour = false
        next.days = String(daysBetween(String(next.from ?? ''), String(next.to ?? '')) || '')
      }
      if (selectedKind === 'leave' && key === 'byHour') {
        if (value === true) {
          if (!next.from) next.from = next.to || todayInBangkok()
          next.to = next.from
          if (!next.start) next.start = currentTimeInBangkok()
          if (!next.end) next.end = currentTimeInBangkok(60)
          const duration = (timeMinutes(String(next.end)) - timeMinutes(String(next.start))) / 60
          next.hours = duration > 0 ? String(Math.ceil(duration / policy.hourStep) * policy.hourStep) : ''
          next.days = duration > 0 ? String(Math.ceil(duration / policy.hourStep) * policy.hourStep / policy.hoursPerDay) : ''
        } else {
          next.start = ''; next.end = ''
          const fullDays = daysBetween(String(next.from ?? ''), String(next.to ?? ''))
          next.days = String(fullDays || '')
          next.hours = fullDays > 0 ? String(fullDays * policy.hoursPerDay) : ''
        }
      }
      if (selectedKind === 'ot' && (key === 'start' || key === 'end')) {
        const hours = (timeMinutes(String(next.end ?? '')) - timeMinutes(String(next.start ?? ''))) / 60
        next.hours = hours > 0 ? String(Math.round(hours * 2) / 2) : ''
      }
      return next
    })
  }

  const updateMedicalCertificate = (file: File | null) => {
    if (file && file.size > 10 * 1024 * 1024) {
      setMedicalCertificateFile(null)
      setFormValues((current) => ({ ...current, cert: false }))
      showToast(copy.submission.medicalCertificateTooLarge, 'error')
      return
    }
    setMedicalCertificateFile(file)
    setFormValues((current) => ({ ...current, cert: Boolean(file) }))
  }

  const updateSupportingDocumentFiles = (files: File[]) => {
    if (files.length + supportingDocumentFiles.length > 5) {
      showToast(copy.submission.supportingDocumentsTooMany, 'error')
      return
    }
    if (files.some((file) => file.size > 10 * 1024 * 1024)) {
      showToast(copy.submission.medicalCertificateTooLarge, 'error')
      return
    }
    setSupportingDocumentFiles((current) => [...current, ...files])
  }
  const removeSupportingDocumentFile = (index: number) => {
    setSupportingDocumentFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
  }

  const cancelPendingSubmission = () => { setPendingSubmission(null); setEditingRequestId(null); setEditingRecordVersion(null); setFormOpen(true) }

  const mockDecision = (doc: MockDocument, reject = false, signature?: string, note = '') => {
    const nextStatus: Status = reject ? 'rejected' : doc.status === 'pending_mgr' || doc.status === 'pending_exec' ? 'pending_hr' : 'approved'
    const stage: SignatureStage = doc.status === 'pending_mgr' ? 'ผู้จัดการแผนก' : doc.status === 'pending_exec' ? 'ผู้ประกอบการ' : 'HR'
    const reviewer = stage === 'HR' ? employees.find((employee) => employee.role === 'HR') : employees.find((employee) => employee.role === mockRole)
    setDocuments((current) => current.map((item) => item.id === doc.id ? { ...item, status:nextStatus, ...(reject ? { note, rejectedBy:stage === 'ผู้จัดการแผนก' ? 'manager' as const : 'hr' as const } : {}), ...(signature ? { signatures: { ...item.signatures, [stage]: { image:signature, name:reviewer?.name ?? mockRole, date:new Date().toISOString().slice(0,10) } } } : {}) } : item))
    showToast(reject ? copy.messages.rejectedToast : doc.status === 'pending_mgr' ? copy.messages.forwardedToast : copy.messages.approvedToast, 'success')
  }

  // ---------- ไม่อนุมัติ / ยกเลิก ----------
  const rejectDocument = async (note: string) => {
    const doc = rejectTarget
    if (!doc || rejectSubmitting) return
    setRejectSubmitting(true)
    try {
      if (USE_DB) await rejectRequest(doc.id, note, recordVersionFor(doc))
      else mockDecision(doc, true, undefined, note)
      setRejectTarget(null)
      setSelectedDocumentId(null)
      if (USE_DB) showToast(copy.messages.rejectedToast, 'success')
      await reload()
      notifyDocChanged()
    } catch (error) {
      if (isStaleMutation(error)) await reloadAfterStaleMutation()
      else showToast(errorText(error), 'error')
    }
    finally { setRejectSubmitting(false) }
  }
  const cancelDocument = async () => {
    const id = cancelTargetId
    if (id === null || cancelSubmitting) return
    setCancelSubmitting(true)
    try {
      if (USE_DB) {
        const target = detail?.doc.id === id ? detail.doc : documents.find((doc) => doc.id === id)
        await cancelRequest(id, recordVersionFor(target))
      }
      else setDocuments((current) => current.filter((doc) => doc.id !== id))
      setCancelTargetId(null)
      setSelectedDocumentId(null)
      showToast(copy.messages.cancelledToast, 'success')
      if (USE_DB) await reload()
      notifyDocChanged()
    } catch (error) {
      if (isStaleMutation(error)) await reloadAfterStaleMutation()
      else showToast(errorText(error), 'error')
    }
    finally { setCancelSubmitting(false) }
  }

  // HR แก้ไขช่วงวันที่ของใบลา/คำขอออกนอกสถานที่
  const saveRequestDates = async (data: { from: string; to: string; note: string }) => {
    if (selectedDocumentId === null || leaveDatesEditSubmitting) return
    setLeaveDatesEditSubmitting(true)
    try {
      await updateRequestDates(selectedDocumentId, { ...data, recordVersion: detail?.recordVersion ?? recordVersionFor(selectedDocument) })
      setLeaveDatesEditOpen(false)
      showToast(copy.detail.editRequestDates?.savedToast ?? copy.detail.editLeaveDates.savedToast ?? 'บันทึกการแก้ไขวันที่แล้ว', 'success')
      await reload()
      notifyDocChanged()
    } catch (error) {
      if (isStaleMutation(error)) await reloadAfterStaleMutation()
      else showToast(errorText(error), 'error')
    }
    finally { setLeaveDatesEditSubmitting(false) }
  }

  const attachSignature = async (file: File | undefined) => {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      showToast(copy.signature.invalidFile, 'error')
      return
    }
    let bitmap: ImageBitmap | null = null
    setSignatureProcessing(true)
    try {
      bitmap = await createImageBitmap(file)
      if (bitmap.width * bitmap.height > 40_000_000) throw new Error(copy.signature.invalidFile)
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1200 / bitmap.width, 500 / bitmap.height)
      let width = Math.max(1, Math.round(bitmap.width * scale))
      let height = Math.max(1, Math.round(bitmap.height * scale))
      let image = ''
      for (let attempt = 0; attempt < 8; attempt += 1) {
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error(copy.signature.processError)
        context.fillStyle = '#fff'
        context.fillRect(0, 0, width, height)
        context.drawImage(bitmap, 0, 0, width, height)
        image = canvas.toDataURL('image/jpeg', Math.max(0.35, 0.88 - attempt * 0.08))
        if (image.length <= 180_000) break
        width = Math.max(1, Math.round(width * 0.8))
        height = Math.max(1, Math.round(height * 0.8))
      }
      bitmap.close()
      bitmap = null
      if (!image || image.length > 180_000) throw new Error(copy.signature.fileTooLarge)
      setSignatureImage(image)
    } catch (error) {
      bitmap?.close()
      showToast(error instanceof Error ? error.message : copy.signature.processError, 'error')
    } finally {
      setSignatureProcessing(false)
    }
  }
  const clearSignature = () => setSignatureImage('')
  const confirmSignature = async () => {
    if ((!signingDocument && !pendingSubmission) || signatureProcessing) return
    const image = signatureImage

    if (USE_DB) {
      try {
        if (pendingSubmission) {
          const resubmittedId = resubmissionSource?.id
          const result = resubmittedId !== undefined
            ? await resubmitRequest(
                resubmittedId,
                { kind: pendingSubmission.kind, values: pendingSubmission.values, signature: image, rememberSignature, recordVersion: resubmissionSource?.recordVersion ?? 1 },
                medicalCertificateFile ?? undefined,
                supportingDocumentFiles,
              )
            : await createRequest(
                { kind: pendingSubmission.kind, values: pendingSubmission.values, signature: image, rememberSignature },
                medicalCertificateFile ?? undefined,
                supportingDocumentFiles,
              )
          setPendingSubmission(null); setSelectedKind(''); setFormValues({})
          setResubmissionSource(null)
          setMedicalCertificateFile(null)
          setSupportingDocumentFiles([])
          showToast(resubmittedId !== undefined ? copy.messages.resubmittedToast : copy.messages.submittedToast, 'success')
          // เปิดเอกสารฉบับเดิมที่เพิ่งยื่นใหม่ เพื่อให้เห็นสถานะรอบใหม่ทันที
          if (resubmittedId !== undefined) setSelectedDocumentId(resubmittedId)
        } else if (signingDocument) {
          const result = await approveRequest(signingDocument.id, { signature: image, rememberSignature, recordVersion: recordVersionFor(signingDocument) })
          setSigningDocumentId(null); setSelectedDocumentId(null)
          showToast(result.status === 'pending_hr' || result.status === 'pending_exec' ? copy.messages.forwardedToast : copy.messages.approvedToast, 'success')
        }
        if (rememberSignature && image) setSavedSignature(image)
        await reload()
        notifyDocChanged()
      } catch (error) {
        if (isStaleMutation(error)) await reloadAfterStaleMutation()
        else showToast(errorText(error), 'error')
      }
      return
    }

    if (pendingSubmission) {
      const { kind, values } = pendingSubmission
      const submitter = mockRole === 'พนักงาน' ? employees[0] : mockRole === 'ผู้จัดการแผนก' ? employees[1] : employees[3]
      const nextId = Math.max(...documents.map((doc) => doc.id), 0) + 1
      const value = (key: string) => String(values[key] ?? '')
      const date = new Date().toISOString().slice(0,10)
      const leaveLabel = LEAVE_TYPES[value('leaveType')] ?? KIND_INFO[kind].title
      const leaveHours = Number(value('days')) * policy.hoursPerDay
      const title = kind === 'leave' ? `${leaveLabel} · ${leaveHours ? `${leaveHours} ชั่วโมง` : ''}`.replace(' · ', leaveHours ? ' · ' : '') || leaveLabel : kind === 'ot' ? `ทำ OT · ${value('hours')} ชั่วโมง` : KIND_INFO[kind].title
      const summary = kind === 'leave' ? `${dateText(value('from'))}${value('to') && value('to') !== value('from') ? ` – ${dateText(value('to'))}` : ''} · ${value('reason')}` : kind === 'ot' ? `${dateText(value('date'))} · ${value('start')}–${value('end')} · ${value('task')}` : kind === 'timefix' ? `${dateText(value('date'))} · ${value('reason')}` : kind === 'outing' ? `${dateText(value('from'))} – ${dateText(value('to'))} · ${value('company')} · ${value('address')}` : `${dateText(value('date'))} · ${value('reason')}`
      const doc: MockDocument = { id:nextId, no:`MOCK-${policy.year}-${String(nextId).padStart(4,'0')}`, kind, title, summary, employee:submitter.name, department:submitter.department, date, status:mockRole === 'พนักงาน' ? 'pending_mgr' : 'pending_hr', from:value(kind === 'leave' || kind === 'outing' ? 'from' : 'date'), to:value(kind === 'leave' || kind === 'outing' ? 'to' : 'date'), days:Number(value('days')) || undefined, reason:value('reason'), leaveType:kind === 'leave' ? value('leaveType') as MockDocument['leaveType'] : undefined, medicalCertificateAvailable:Boolean(medicalCertificateFile), formData:values, signatures: image ? { 'ผู้ยื่น':{ image, name:submitter.name, date } } : undefined }
      setDocuments((current) => [doc, ...current])
      if (rememberSignature && image) setSavedSignature(image)
      setPendingSubmission(null); setSelectedKind(''); setFormValues({})
      setMedicalCertificateFile(null)
      setSupportingDocumentFiles([])
      showToast(copy.messages.submittedToast, 'success')
      return
    }
    if (!signingDocument) return
    if (canSignAsSubmitter(signingDocument)) {
      setDocuments((current) => current.map((doc) => doc.id === signingDocument.id ? { ...doc, signatures:{ ...doc.signatures, 'ผู้ยื่น':{ image, name:doc.employee, date:new Date().toISOString().slice(0,10) } } } : doc))
      showToast(copy.messages.signedToast, 'success')
    } else {
      mockDecision(signingDocument, false, image)
    }
    if (rememberSignature && image) setSavedSignature(image)
    setSigningDocumentId(null)
  }

  // ---------- นโยบาย ----------
  const savePolicyDraft = async () => {
    if (!canManagePolicy) return
    if (!policyDraft.yearStart || !policyDraft.yearEnd || policyDraft.yearEnd < policyDraft.yearStart) { showToast(copy.messages.policyInvalid, 'error'); return }
    if (!USE_DB) { setPolicy({ ...policyDraft }); showToast(copy.messages.policySaved, 'success'); return }
    try {
      const saved = await savePolicy({
        year: policyDraft.year, yearStart: policyDraft.yearStart, yearEnd: policyDraft.yearEnd,
        leadPersonal: policyDraft.leadPersonal, leadVacation: policyDraft.leadVacation,
        hoursPerDay: policyDraft.hoursPerDay, hourStep: policyDraft.hourStep,
        certDays: policyDraft.certDays, otMax: policyDraft.otMax, fixDays: policyDraft.fixDays,
        emergencyMaxDays: policyDraft.emergencyMaxDays,
        ordainMaxDays: policyDraft.ordainMaxDays,
        compassionateEmployeeMaxDays: policyDraft.compassionateEmployeeMaxDays,
        compassionateEmployeePaidDays: policyDraft.compassionateEmployeePaidDays,
        compassionateSpouseParentMaxDays: policyDraft.compassionateSpouseParentMaxDays,
        compassionateSpouseParentPaidDays: policyDraft.compassionateSpouseParentPaidDays,
        maternityMaxDays: policyDraft.maternityMaxDays,
        childcareMaxDays: policyDraft.childcareMaxDays,
        childcarePayPercent: policyDraft.childcarePayPercent,
        spouseChildbirthMaxDays: policyDraft.spouseChildbirthMaxDays,
        spouseChildbirthWindowDays: policyDraft.spouseChildbirthWindowDays,
      })
      if ([
        'emergencyMaxDays', 'ordainMaxDays', 'compassionateEmployeeMaxDays', 'compassionateEmployeePaidDays',
        'compassionateSpouseParentMaxDays', 'compassionateSpouseParentPaidDays', 'maternityMaxDays',
        'childcareMaxDays', 'childcarePayPercent', 'spouseChildbirthMaxDays', 'spouseChildbirthWindowDays',
      ].some((key) => Number(saved[key as keyof typeof saved]) !== Number(policyDraft[key as keyof MockPolicy]))) {
        showToast(copy.policy.policySaveError, 'error')
        return
      }
      const next: MockPolicy = { ...INITIAL_POLICY, ...saved, expiry: saved.expiryDate }
      setPolicy(next); setPolicyDraft(next)
      setLedgerPolicyYears((current) => [
        ...current.filter((item) => item.year !== saved.year),
        { year: saved.year, yearStart: saved.yearStart, yearEnd: saved.yearEnd },
      ].sort((left, right) => right.year - left.year))
      setLedgerPolicyYear(saved.year)
      showToast(copy.messages.policySaved, 'success')
    } catch (error) { showToast(errorText(error), 'error') }
  }
  const resetPolicyAndMock = () => {
    if (USE_DB) { setPolicyDraft({ ...policy }); return } // โหมด DB: คืนค่าที่บันทึกล่าสุด ไม่ล้างข้อมูลจริง
    setPolicy({ ...INITIAL_POLICY }); setPolicyDraft({ ...INITIAL_POLICY }); setDocuments(INITIAL_DOCS); setEmployees(INITIAL_EMPLOYEES); setNotifications(INITIAL_NOTIFICATIONS)
    setMockRole('พนักงาน'); setLedgerEmployeeId('e1'); setEmailEnabled(true); setSavedSignature(''); showToast(copy.messages.resetDone, 'success')
  }

  const markAllRead = () => {
    if (USE_DB) {
      if (!canManageNotifications && !canManageTaxCertificates) return
      const updates: Promise<unknown>[] = []
      if (canManageNotifications) updates.push(markNotificationsRead())
      if (canManageTaxCertificates) updates.push(markTaxCertificateNotificationsRead())
      Promise.all(updates)
        .then(() => reloadNotifications())
        .then(() => { notifyDocChanged(); showToast(copy.notifications.readAll, 'success') })
        .catch((error) => showToast(errorText(error), 'error'))
      return
    }
    setNotifications((current) => current.map((notification) => ({ ...notification, read:true })))
    showToast(copy.notifications.readAll, 'success')
  }
  return <section className="feature-page feature-page--wide documents-page">
    <p className={view === 'ledger' ? 'dms-kicker' : 'feature-kicker'}>{view === 'pending' ? copy.pendingTitle : copy.section}</p>
    {view === 'ledger' ? <div className="dms-title-row documents-ledger-title"><div className="dms-title-block"><h1>{pageTitle}</h1><div className="dms-subtitle">{copy.ledgerSubtitle}</div></div></div> : view !== 'employees' && <div className="documents-heading"><div><h1>{pageTitle}</h1><span>{view === 'pending' ? copy.pendingSubtitle : view === 'policy' ? copy.policySubtitle : view === 'flowRules' ? copy.flowRulesSubtitle : view === 'notifications' ? copy.notificationsSubtitle : view === 'calendar' ? copy.calendarSubtitle : copy.allSubtitle}</span></div>{view === 'all' && canSubmitDocuments && <button className="documents-primary" onClick={() => { setEditingRequestId(null); setEditingRecordVersion(null); setFormOpen(true) }}><FaPlus /> {copy.submitNew}</button>}</div>}
    {view === 'ledger' && <LeaveLedger person={ledgerEmployee} people={availableLedgerEmployees} entries={ledgerRows.map((entry) => ({ ...entry, leaveType: entry.leaveType === 'emergency' ? 'vacation' : ['personal','sick','vacation','unpaid','other'].includes(String(entry.leaveType)) ? entry.leaveType as LedgerEntry['leaveType'] : 'other' }))} onPersonChange={setLedgerEmployeeId} companyName={ledgerCompanyName} hoursPerDay={policy.hoursPerDay} hourStep={policy.hourStep} policyYear={selectedLedgerPolicy?.year ?? ledgerPolicyYear} policyYearEnd={selectedLedgerPolicy?.yearEnd ?? policy.yearEnd} policyYears={availablePolicyYears} onPolicyYearChange={setLedgerPolicyYear} canExport={canExportLedger} copy={copy} />}

    {view === 'calendar' && <DocCalendar documents={documents} language={language} leaveTypes={copy.leaveTypes} onOpenLeave={setSelectedDocumentId} />}

    {view === 'employees' && <DocDatabaseEmployeesPanel users={dbEmployees} leaveBalances={dbPeople} hoursPerDay={policy.hoursPerDay} title={pageTitle} subtitle={copy.employeesSubtitle} companyId={user?.company?.id ?? 0} companyName={user?.company?.name ?? ''} loading={dbEmployeesLoading} error={dbEmployeesError} query={employeeQuery} onQuery={setEmployeeQuery} onUpdated={(updated) => { setDbEmployees((current) => current.map((employee) => employee.id === updated.id ? updated : employee)); notifyDocChanged() }} onCreated={(created) => { setDbEmployees((current) => [created, ...current]); notifyDocChanged() }} copy={copy} />}

    {view === 'flowRules' && <DocFlowRulesSettings
      copy={copy}
      showToast={showToast}
      canManage={canManageFlow}
    />}

    {view === 'policy' && <DocLeavePolicySettings
      policyDraft={policyDraft}
      copy={copy}
      onChange={setPolicyDraft}
      onReset={resetPolicyAndMock}
      canManage={canManagePolicy}
      onSave={() => { void savePolicyDraft() }}
    />}

    {view === 'notifications' && <DocNotificationsPanel
      notifications={notifications} emailEnabled={emailEnabled} onEmailEnabled={setEmailEnabled} onReadAll={markAllRead} canManage={canManageNotifications || canManageTaxCertificates}
      copy={copy}
      tab={notificationTab} onTab={setNotificationTab}
      // คลิกแจ้งเตือน: ทำเครื่องหมายว่าอ่านแล้ว แล้วเปิด popup รายละเอียดเอกสารทันที
      onOpen={(notification) => {
        const docId = notification.documentId ?? null
        if (USE_DB) {
          if (notification.taxCertificateNotificationId !== undefined) {
            void markTaxCertificateNotificationsRead(notification.taxCertificateNotificationId)
              .then(() => reloadNotifications())
              .then(() => notifyDocChanged())
              .catch((error) => showToast(errorText(error), 'error'))
          } else if (canManageNotifications) void markNotificationsRead(notification.id)
            .then(() => reloadNotifications())
            .then(() => notifyDocChanged())
            .catch((error) => showToast(errorText(error), 'error'))
        } else setNotifications(current => current.map(item => item.id === notification.id ? {...item,read:true} : item))
        if (docId !== null) setSelectedDocumentId(docId)
      }}
    />}

    {view === 'all' && <DocAllDocumentsFilters
      search={search} onSearch={setSearch} layout={layout} onLayout={changeLayout} status={statusFilter} kind={kindFilter} department={departmentFilter} employee={employeeFilter}
      draftStatus={draftStatus} draftKind={draftKind} draftDepartment={draftDepartment} draftEmployee={draftEmployee}
      onDraftStatus={setDraftStatus} onDraftKind={setDraftKind} onDraftDepartment={setDraftDepartment} onDraftEmployee={setDraftEmployee}
      departmentOptions={departmentOptions} employeeOptions={employeeOptions}
      filterOpen={filterOpen} onToggle={() => { setDraftStatus(statusFilter); setDraftKind(kindFilter); setDraftDepartment(departmentFilter); setDraftEmployee(employeeFilter); setFilterOpen(open => !open) }} count={visibleDocs.length}
      onApply={() => { setStatusFilter(draftStatus); setKindFilter(draftKind); setDepartmentFilter(draftDepartment); setEmployeeFilter(draftEmployee); setPage(1); setFilterOpen(false) }}
      scope={scope} onScope={(next) => { if (next !== scope) { setScope(next); setPage(1) } }}
      onReset={() => { setDraftStatus('all'); setDraftKind('all'); setDraftDepartment('all'); setDraftEmployee('all'); setStatusFilter('all'); setKindFilter('all'); setDepartmentFilter('all'); setEmployeeFilter('all'); setPage(1); setFilterOpen(false) }} copy={copy}
    />}

    {view === 'all' && <div className="documents-status-tabs" role="tablist" aria-label={copy.filters.status}>
      {statusTabs.map((tab) => <button
        key={tab.key}
        type="button"
        role="tab"
        aria-selected={statusFilter === tab.key}
        className={`documents-status-tab${statusFilter === tab.key ? ' is-active' : ''}`}
        onClick={() => changeStatusFilter(tab.key)}
      >
        {tab.label}<b>{tab.count}</b>
      </button>)}
    </div>}

    {view === 'all' && <DocAllDocumentsList
      documents={pagedDocs} layout={layout} kindInfo={KIND_INFO} statusInfo={STATUS_INFO} dateText={dateText}
      onSelect={setSelectedDocumentId}
      onCancel={(id) => setCancelTargetId(id)}
      canCancel={USE_DB ? false : canCancel} canResubmit={canResubmitDocument} copy={copy}
    />}
    {view === 'all' && totalDocs > 0 && <PaginationFooter
      page={pageSafe} pageSize={pageSize} total={totalDocs}
      labels={{ previous: copy.filters.previous, next: copy.filters.next, page: copy.filters.page, perPage: copy.filters.perPage }}
      onPageChange={(p: number) => setPage(Math.max(1, Math.min(p, totalPages)))}
      onPageSizeChange={(s: number) => { setPageSize(s); setPage(1) }}
    />}
    {view === 'pending' && <DocPendingApproval
      documents={pagedDocs} totalDocs={totalDocs} page={pageSafe} totalPages={totalPages} pageSize={pageSize}
      layout={layout} onLayout={changeLayout} search={search} onSearch={(value) => { setSearch(value); setPage(1) }}
      onPageChange={(p) => setPage(Math.max(1, Math.min(p, totalPages)))}
      onPageSizeChange={(s) => { setPageSize(s); setPage(1) }} mockRole={mockRole}
      kindInfo={KIND_INFO} statusInfo={STATUS_INFO} dateText={dateText}
      onSelect={setSelectedDocumentId}
      onCancel={(id) => setCancelTargetId(id)}
      kind={kindFilter} department={departmentFilter} employee={employeeFilter}
      draftKind={draftKind} draftDepartment={draftDepartment} draftEmployee={draftEmployee}
      onDraftKind={setDraftKind} onDraftDepartment={setDraftDepartment} onDraftEmployee={setDraftEmployee}
      departmentOptions={departmentOptions} employeeOptions={employeeOptions}
      filterOpen={filterOpen}
      onToggleFilter={() => { setDraftKind(kindFilter); setDraftDepartment(departmentFilter); setDraftEmployee(employeeFilter); setFilterOpen(open => !open) }}
      onApplyFilter={() => { setKindFilter(draftKind); setDepartmentFilter(draftDepartment); setEmployeeFilter(draftEmployee); setPage(1); setFilterOpen(false) }}
      onResetFilter={() => { setDraftKind('all'); setDraftDepartment('all'); setDraftEmployee('all'); setKindFilter('all'); setDepartmentFilter('all'); setEmployeeFilter('all'); setPage(1); setFilterOpen(false) }}
      copy={copy}
    />}

    {selectedDocument && <DocAllDocumentsDetail
      document={selectedDocument}
      policy={policy}
      detailValues={detailValues}
      kindTitle={KIND_INFO[selectedDocument.kind].title}
      statusLabel={STATUS_INFO[displayStatusOf(selectedDocument)]?.label ?? selectedDocument.status}
      dateText={dateText}
      copy={copy}
      canApprove={USE_DB ? Boolean(detail?.canApprove) : false}
      canCancel={USE_DB ? Boolean(detail?.canCancel) : false}
      canEdit={USE_DB ? selectedDocument.kind !== 'leave' && Boolean(detail?.canEdit) : false}
      canResubmit={Boolean(USE_DB && canSubmitDocuments && user && selectedDocument.kind !== 'leave' && selectedDocument.employeeUserId === user.id && selectedDocument.status === 'rejected')}
      canViewMedicalCertificate={USE_DB ? Boolean(detail?.canViewMedicalCertificate) : false}
      canEditRequestDates={USE_DB ? Boolean(detail?.canEditRequestDates) && !['rejected', 'cancelled'].includes(selectedDocument.status) : false}
      editLogs={detail?.editLogs ?? []}
      onClose={() => setSelectedDocumentId(null)}
      onSign={() => setSigningDocumentId(selectedDocument.id)}
      onReject={() => setRejectTarget(selectedDocument)}
      onCancel={() => setCancelTargetId(selectedDocument.id)}
      onEdit={editPendingDocument}
      onResubmit={resubmitRejectedDocument}
      onEditLeaveDates={() => setLeaveDatesEditOpen(true)}
    />}

    <DocLeaveDatesEditModal
      open={leaveDatesEditOpen}
      documentTitle={selectedDocument?.title ?? ''}
      documentNo={selectedDocument?.no ?? ''}
      documentKind={selectedDocument?.kind === 'outing' ? 'outing' : 'leave'}
      initialFrom={selectedDocument?.from ?? ''}
      initialTo={selectedDocument?.to ?? ''}
      submitting={leaveDatesEditSubmitting}
      onClose={() => setLeaveDatesEditOpen(false)}
      onConfirm={(data: { from: string; to: string; note: string }) => void saveRequestDates(data)}
      copy={copy}
    />

    <DocRejectModal
      open={rejectTarget !== null}
      title={rejectTarget?.title ?? ''}
      subtitle={rejectTarget?.no}
      submitting={rejectSubmitting}
      onClose={() => setRejectTarget(null)}
      onConfirm={(note) => void rejectDocument(note)}
      copy={copy}
    />
    <ConfirmDialog
      open={cancelTargetId !== null}
      title={copy.messages.cancelDocumentTitle}
      description={copy.messages.cancelDocumentConfirm}
      confirmLabel={copy.messages.confirm}
      cancelLabel={copy.messages.cancel}
      loading={cancelSubmitting}
      variant="danger"
      onOpenChange={(open) => { if (!open) setCancelTargetId(null) }}
      onConfirm={() => void cancelDocument()}
    />

    {(signingDocument || pendingSubmission) && <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { if (pendingSubmission) cancelPendingSubmission(); else setSigningDocumentId(null) } }}><section className="documents-modal documents-signature-modal" role="dialog" aria-modal="true" aria-labelledby="signature-modal-title"><div className="documents-modal-head"><div><h2 id="signature-modal-title">{pendingSubmission ? copy.signature.submitter : signatureStage(signingDocument!) === 'ผู้ยื่น' ? copy.signature.submitter : `${copy.signature.approve} · ${signatureStage(signingDocument!) === 'HR' ? copy.detail.hr : copy.detail.manager}`}</h2><p>{pendingSubmission ? KIND_INFO[pendingSubmission.kind].title + ' · ' + currentSubmitterName : `${copy.sampleDocuments[String(signingDocument!.id)]?.title ?? signingDocument!.title} · ${signingDocument!.employee}`}</p></div><button aria-label={copy.detail.close} onClick={() => { if (pendingSubmission) cancelPendingSubmission(); else setSigningDocumentId(null) }}><FaXmark /></button></div><label className="documents-signature-upload"><span>{copy.signature.upload}</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { void attachSignature(event.target.files?.[0]); event.currentTarget.value = '' }} /><small>{signatureProcessing ? copy.signature.processing : copy.signature.uploadHelp}</small></label><div className={`documents-signature-preview${signatureImage ? '' : ' is-empty'}`}>{signatureImage ? <img src={signatureImage} alt={copy.signature.preview} /> : <span>{copy.signature.noImage}</span>}</div><label className="documents-remember-signature"><input type="checkbox" checked={rememberSignature} onChange={(event) => setRememberSignature(event.target.checked)} /> {copy.signature.remember}</label><div className="documents-signature-actions"><button type="button" onClick={clearSignature} disabled={!signatureImage || signatureProcessing}>{copy.signature.remove}</button><button type="button" className="documents-primary" onClick={() => void confirmSignature()} disabled={signatureProcessing}>{signatureProcessing ? copy.signature.processing : signatureImage ? copy.signature.confirmOrSend : copy.signature.confirmWithoutSign}</button></div></section></div>}

    <DocNewDocumentModal
      open={formOpen} selectedKind={selectedKind} kindInfo={KIND_INFO} fields={FORM_FIELDS} values={formValues} checks={formChecks} validating={validatingForm} today={todayInBangkok()} leadPersonal={policy.leadPersonal} leadVacation={policy.leadVacation} hoursPerDay={policy.hoursPerDay} hourStep={policy.hourStep} fixDays={policy.fixDays} ordainMaxDays={policy.ordainMaxDays} compassionateEmployeeMaxDays={policy.compassionateEmployeeMaxDays} compassionateEmployeePaidDays={policy.compassionateEmployeePaidDays} compassionateSpouseParentMaxDays={policy.compassionateSpouseParentMaxDays} compassionateSpouseParentPaidDays={policy.compassionateSpouseParentPaidDays} maternityMaxDays={policy.maternityMaxDays} childcareMaxDays={policy.childcareMaxDays} childcarePayPercent={policy.childcarePayPercent} spouseChildbirthMaxDays={policy.spouseChildbirthMaxDays} spouseChildbirthWindowDays={policy.spouseChildbirthWindowDays} language={language} role={mockRole} copy={copy} translations={translations}
      editing={editingRequestId !== null}
      resubmission={resubmissionSource ?? undefined}
      onSubmit={submitMock}
      onClose={() => { setFormOpen(false); setEditingRequestId(null); setEditingRecordVersion(null); setSelectedKind(''); setFormValues({}); setResubmissionSource(null); setMedicalCertificateFile(null); setSupportingDocumentFiles([]) }}
      onClearKind={() => { if (editingRequestId !== null) return; setSelectedKind(''); setFormValues({}); setResubmissionSource(null); setMedicalCertificateFile(null); setSupportingDocumentFiles([]) }}
      onPickKind={(kind) => {
        setSelectedKind(kind)
        setMedicalCertificateFile(null)
        setSupportingDocumentFiles([])
        setFormValues((current) => {
          if (kind === 'outing' && selectedKind === 'outing') return current
          const values = Object.fromEntries(FORM_FIELDS[kind].map((field) => [field.key, field.type === 'select' ? Object.keys(field.options ?? {})[0] : field.type === 'checkbox' ? false : '']))
          if (kind === 'outing') {
            values.outTime = currentTimeInBangkok()
            values.backTime = currentTimeInBangkok(60)
          }
          return values
        })
      }}
      onChange={updateFormValue}
      medicalCertificateFile={medicalCertificateFile}
      supportingDocumentFiles={supportingDocumentFiles}
      certificateRequired={certificateRequired}
      onMedicalCertificateFile={updateMedicalCertificate}
      onSupportingDocumentFiles={updateSupportingDocumentFiles}
      onRemoveSupportingDocumentFile={removeSupportingDocumentFile}
    />

    {/* สถานะโหลด/ผิดพลาดแบบลอยมุมล่างขวา — ไม่กินพื้นที่ในหน้า จึงไม่ดันเลย์เอาต์ขึ้นลงเวลาข้อมูลรีเฟรช */}
    {USE_DB && (docsLoading || docsError) && ['all', 'pending', 'calendar'].includes(view) && (
      <div
        className={`documents-load-status${docsError ? ' is-error' : ''}`}
        role={docsError ? 'alert' : 'status'}
        aria-live="polite"
      >
        {!docsError && <span className="documents-load-spinner" aria-hidden="true" />}
        <span>{docsError || copy.loadingDocuments}</span>
      </div>
    )}
  </section>
}
