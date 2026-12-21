import { useState } from 'react'
import {
  MONTHS_TH,
  PROJECT_STATUS_META,
  WEEKDAYS_TH,
  bangkokToday,
  projectCarsText,
  projectColor,
  shortDate,
} from '../constants'
import type {
  CarBookingProject,
  CarBookingReservation,
  CarBookingVehicle,
} from '../types'

const pad = (value: number) => String(value).padStart(2, '0')

export default function CalendarView({
  vehicles,
  reservations,
  projects,
}: {
  vehicles: CarBookingVehicle[]
  reservations: CarBookingReservation[]
  projects: CarBookingProject[]
}) {
  const today = bangkokToday()
  const [ym, setYm] = useState(() => {
    const [y, m] = today.split('-').map(Number)
    return { year: y ?? 2026, month: (m ?? 1) - 1 }
  })
  const [selectedDate, setSelectedDate] = useState('')

  const moveMonth = (step: number) => {
    setYm((current) => {
      const next = current.month + step
      if (next < 0) return { year: current.year - 1, month: 11 }
      if (next > 11) return { year: current.year + 1, month: 0 }
      return { year: current.year, month: next }
    })
  }

  const daysInMonth = new Date(ym.year, ym.month + 1, 0).getDate()
  const days = Array.from({ length: daysInMonth }, (_, index) => index + 1)
  const dateStr = (day: number) => `${ym.year}-${pad(ym.month + 1)}-${pad(day)}`

  const reservationOn = (vehicleId: number, date: string) => reservations.find((reservation) => (
    reservation.vehicleId === vehicleId
    && reservation.startDate <= date
    && reservation.effectiveEnd >= date
  ))

  const activeProjects = projects.filter((project) => project.status !== 'cancelled')
  const freeCount = (date: string) => vehicles.filter((vehicle) => !reservationOn(vehicle.id, date)).length

  return (
    <div>
      <div className="cb-bar" style={{ justifyContent: 'space-between', margin: '0 0 12px' }}>
        <button type="button" className="cb-btn cb-btn--ghost" onClick={() => moveMonth(-1)}>‹ เดือนก่อน</button>
        <b style={{ fontSize: 18 }}>{MONTHS_TH[ym.month]} {ym.year + 543}</b>
        <button type="button" className="cb-btn cb-btn--ghost" onClick={() => moveMonth(1)}>เดือนถัดไป ›</button>
      </div>

      <div className="cb-sc">
        <table className="cb-cal">
          <thead>
            <tr>
              <th className="cb-cal-l">ทะเบียนรถ</th>
              {days.map((day) => {
                const date = dateStr(day)
                const weekday = new Date(ym.year, ym.month, day).getDay()
                const classes = [
                  date === today ? 'cb-cal-td' : '',
                  weekday === 0 || weekday === 6 ? 'cb-cal-we' : '',
                ].filter(Boolean).join(' ')
                return (
                  <th key={day} className={classes || undefined}>
                    {day}<br /><small>{WEEKDAYS_TH[weekday]}</small>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {vehicles.map((vehicle) => (
              <tr key={vehicle.id}>
                <th className="cb-cal-l">{vehicle.licensePlate}</th>
                {days.map((day) => {
                  const date = dateStr(day)
                  const reservation = reservationOn(vehicle.id, date)
                  const todayClass = date === today ? ' cb-cal-td' : ''
                  if (reservation) {
                    const statusLabel = PROJECT_STATUS_META[reservation.projectStatus].label
                    return (
                      <td
                        key={day}
                        className={`cb-cal-bz${reservation.projectStatus !== 'active' ? ' cb-cal-pd' : ''}${todayClass}`}
                        style={{ backgroundColor: projectColor(reservation.projectId) }}
                        title={`${vehicle.licensePlate} · ${reservation.projectName} (${reservation.responsibleName}) ${shortDate(reservation.startDate)}–${shortDate(reservation.endDate)} · ${statusLabel}`}
                      >
                        {reservation.projectName.slice(-1)}
                      </td>
                    )
                  }
                  return (
                    <td
                      key={day}
                      className={`cb-cal-fr${todayClass}`}
                      title={`${vehicle.licensePlate} ว่าง ${shortDate(date)}`}
                    />
                  )
                })}
              </tr>
            ))}
            <tr className="cb-cal-sub">
              <th className="cb-cal-l">รถว่าง (คัน)</th>
              {days.map((day) => <td key={day}>{freeCount(dateStr(day))}</td>)}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="cb-leg">
        <span><i className="cb-dot" style={{ background: 'var(--cb-ok)', border: '1px solid var(--cb-bd)' }}></i>ว่าง</span>
        <span><i className="cb-dot" style={{ background: 'var(--cb-mu)' }}></i>ถูกใช้ (ยืนยันแล้ว)</span>
        <span><i className="cb-dot cb-dot--pdl"></i>จองไว้ รอยืนยัน</span>
        <span><i className="cb-dot" style={{ boxShadow: 'inset 0 0 0 2px var(--cb-pr)' }}></i>วันนี้</span>
      </div>

      <div className="cb-leg">
        {activeProjects.map((project) => (
          <span className="cb-chip cb-chip--static" key={project.id}>
            <i className="cb-dot" style={{ background: projectColor(project.id) }}></i>
            {project.name} · {shortDate(project.startDate)}–{shortDate(project.endDate)} · {projectCarsText(project)} · {PROJECT_STATUS_META[project.status].label}
          </span>
        ))}
      </div>

      <div className="cb-box">
        <label>เลือกวันที่ ดูว่ารถคันไหนว่าง</label>
        <input
          type="date"
          value={selectedDate}
          style={{ maxWidth: 220 }}
          onChange={(event) => setSelectedDate(event.target.value)}
        />
      </div>

      {selectedDate ? (
        <div className="cb-box">
          <h4>วันที่ {shortDate(selectedDate)} · ว่าง {freeCount(selectedDate)}/{vehicles.length} คัน</h4>
          {vehicles.map((vehicle) => {
            const reservation = reservationOn(vehicle.id, selectedDate)
            const next = reservations
              .filter((item) => item.vehicleId === vehicle.id && item.startDate > selectedDate)
              .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0))[0]
            return (
              <p key={vehicle.id}>
                <b>{vehicle.licensePlate}</b> ·{' '}
                {reservation ? (
                  <>
                    <span className="cb-badge cb-badge--e">ไม่ว่าง</span>{' '}
                    {reservation.projectName} ({reservation.responsibleName}) ถึง {shortDate(reservation.effectiveEnd)}
                  </>
                ) : (
                  <>
                    <span className="cb-badge cb-badge--o">ว่าง</span>{' '}
                    {next
                      ? `จนถึง ${shortDate(next.startDate)} (โครงการ ${next.projectName} เริ่มใช้)`
                      : 'ต่อเนื่องไม่มีคิว'}
                  </>
                )}
              </p>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
