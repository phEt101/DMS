import { useEffect, useMemo, useState } from 'react'
import type { CarBookingEmployee } from '../types'
import CbAvatar from './avatar'

// ช่องพิมพ์ค้นหาพนักงานแบบ autocomplete (เหมือนหน้าเลือกผู้ใช้รถ) + ตัวกรองแผนก
// ใช้ร่วมกันทั้งหน้าเลือกผู้รับผิดชอบโครงการและหน้าเลือกผู้ใช้รถแต่ละคัน
export default function EmployeeCombo({
  employees,
  onPick,
  maxed = false,
  disabled = false,
  ariaLabel,
  placeholder = 'พิมพ์ค้นหาชื่อ รหัส หรือแผนก',
  defaultDepartment = '',
  emptyText = 'ไม่พบรายชื่อ',
}: {
  employees: CarBookingEmployee[]
  onPick: (employee: CarBookingEmployee) => void
  maxed?: boolean
  disabled?: boolean
  ariaLabel: string
  placeholder?: string
  defaultDepartment?: string
  emptyText?: string
}) {
  const [query, setQuery] = useState('')
  const [department, setDepartment] = useState(defaultDepartment)

  const departments = useMemo(
    () => [...new Set(employees.map((employee) => employee.department).filter((d): d is string => Boolean(d)))].sort(),
    [employees],
  )

  // รายชื่อที่เหลือจะหดลงทุกครั้งที่เลือกคน (คนที่เลือกแล้ว/อยู่คันอื่นถูกตัดออก)
  // ถ้าแผนกที่เคยเลือกไว้ไม่เหลือในรายชื่อแล้ว ให้รีเซ็ตเป็น "ทุกแผนก"
  // ไม่เช่นนั้น select จะแสดง "ทุกแผนก" แต่ตัวกรองยังล็อกอยู่ที่แผนกเดิม (ดูเหมือนค้าง)
  useEffect(() => {
    if (department && !departments.includes(department)) setDepartment('')
  }, [department, departments])

  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return employees.filter((employee) => (
      (!department || employee.department === department)
      && (!needle || `${employee.name} ${employee.employeeCode ?? ''} ${employee.department ?? ''}`.toLowerCase().includes(needle))
    ))
  }, [employees, query, department])

  if (disabled) return null

  return (
    <div className="cb-combo">
      <div className="cb-combo-row">
        <input
          autoComplete="off"
          type="search"
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label={`${ariaLabel} - กรองตามแผนก`}
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
        >
          <option value="">ทุกแผนก</option>
          {departments.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="cb-dd" role="listbox">
        {maxed ? (
          <div className="cb-dd-empty">เลือกครบจำนวนสูงสุดแล้ว</div>
        ) : candidates.length ? candidates.map((employee) => (
          <div
            key={employee.id}
            className="cb-dd-item"
            role="option"
            aria-selected={false}
            onMouseDown={(event) => { event.preventDefault(); onPick(employee); setQuery('') }}
          >
            <CbAvatar userId={employee.id} name={employee.name} />
            <span>
              <b>{employee.name}</b>
              <br />
              <small>{[employee.employeeCode, employee.department].filter(Boolean).join(' · ') || '-'}</small>
            </span>
          </div>
        )) : (
          <div className="cb-dd-empty">
            {emptyText}
            {department ? ' — ลองเลือก "ทุกแผนก"' : ''}
          </div>
        )}
      </div>
    </div>
  )
}
