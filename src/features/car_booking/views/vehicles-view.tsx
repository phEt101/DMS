import { useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import { shortDate } from '../constants'
import { addVehicle, deleteVehicle, setVehicleActive } from '../services/car-booking.service'
import type { CarBookingVehicleStatus } from '../types'
import CarSvg from '../components/car-svg'

export default function VehiclesView({
  vehicles,
  canManage,
  refresh,
}: {
  vehicles: CarBookingVehicleStatus[]
  canManage: boolean
  refresh: () => Promise<void>
}) {
  const { showToast } = useToast()
  const [plate, setPlate] = useState('')
  const [busy, setBusy] = useState(false)

  const handleAdd = async () => {
    if (busy) return
    const value = plate.trim()
    if (!value) {
      showToast('กรอกทะเบียนรถ', 'error')
      return
    }
    setBusy(true)
    try {
      await addVehicle(value)
      setPlate('')
      await refresh()
      showToast('เพิ่มรถแล้ว', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'เพิ่มรถไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = async (vehicle: CarBookingVehicleStatus) => {
    if (busy) return
    setBusy(true)
    try {
      await setVehicleActive(vehicle.id, !vehicle.isActive)
      await refresh()
      showToast(vehicle.isActive ? 'ปิดใช้งานรถแล้ว' : 'เปิดใช้งานรถแล้ว', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'เปลี่ยนสถานะรถไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (vehicle: CarBookingVehicleStatus) => {
    if (busy) return
    if (!window.confirm(`ลบรถ ${vehicle.licensePlate} ใช่หรือไม่`)) return
    setBusy(true)
    try {
      await deleteVehicle(vehicle.id)
      await refresh()
      showToast('ลบรถแล้ว', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'ลบรถไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  const activeCount = vehicles.filter((vehicle) => vehicle.isActive).length
  const freeTodayCount = vehicles.filter((vehicle) => vehicle.isActive && !vehicle.today).length

  return (
    <div>
      <div className="cb-vehicle-summary" aria-label="สรุปข้อมูลรถ">
        <div><b>{vehicles.length}</b><small>รถทั้งหมด</small></div>
        <div><b>{activeCount}</b><small>เปิดใช้งาน</small></div>
        <div><b>{freeTodayCount}</b><small>ว่างวันนี้</small></div>
        <div><b>{vehicles.length - activeCount}</b><small>ปิดใช้งาน</small></div>
      </div>
      {canManage ? (
        <div className="cb-vehicle-add">
          <input
            placeholder="ทะเบียนรถ เช่น 3ฒห 1046"
            aria-label="ทะเบียนรถ"
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void handleAdd() }}
          />
          <button type="button" className="cb-btn" onClick={() => { void handleAdd() }} disabled={busy}>
            ＋ เพิ่มรถ
          </button>
        </div>
      ) : null}
      {vehicles.length ? (
        <div className="cb-vehicle-grid">
          {vehicles.map((vehicle) => (
            <article className={`cb-vehicle-card${vehicle.isActive ? '' : ' cb-vehicle-card--inactive'}`} key={vehicle.id}>
              <div className="cb-vehicle-top">
                {!vehicle.isActive ? (
                  <span className="cb-badge cb-badge--inactive">ปิดใช้งาน</span>
                ) : vehicle.today ? (
                  <span className="cb-badge cb-badge--e">ถูกใช้ถึง {shortDate(vehicle.today.until)}</span>
                ) : (
                  <span className="cb-badge cb-badge--o">ว่างวันนี้</span>
                )}
                <label className="cb-switch">
                  <input
                    type="checkbox"
                    checked={vehicle.isActive}
                    disabled={!canManage || busy}
                    aria-label={`${vehicle.isActive ? 'ปิด' : 'เปิด'}ใช้งานรถ ${vehicle.licensePlate}`}
                    onChange={() => { void handleToggle(vehicle) }}
                  />
                  <span />
                </label>
              </div>
              <CarSvg plate={vehicle.licensePlate} />
              <h3>{vehicle.licensePlate}</h3>
              <small className="cb-vehicle-type">{vehicle.vehicleType}</small>
              <div className="cb-vehicle-queue">
                {vehicle.today
                  ? `กำลังใช้: ${vehicle.today.projectName}`
                  : vehicle.next
                    ? `คิวถัดไป: ${vehicle.next.projectName} (${shortDate(vehicle.next.startDate)}–${shortDate(vehicle.next.endDate)})`
                    : 'ไม่มีคิวล่วงหน้า'}
              </div>
              {canManage ? (
                <button
                  type="button"
                  className="cb-btn cb-btn--ghost cb-btn--sm cb-vehicle-delete"
                  onClick={() => { void handleDelete(vehicle) }}
                  disabled={busy}
                >
                  ลบรถ
                </button>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <div className="cb-box cb-vehicle-empty">ยังไม่มีรถในระบบ</div>
      )}
    </div>
  )
}
