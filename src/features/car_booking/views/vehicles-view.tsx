import { useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import { shortDate } from '../constants'
import { addVehicle } from '../services/car-booking.service'
import type { CarBookingVehicleStatus } from '../types'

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

  return (
    <div>
      {canManage ? (
        <div className="cb-bar" style={{ margin: '0 0 14px', justifyContent: 'flex-start' }}>
          <input
            placeholder="ทะเบียนรถ เช่น 3ฒห 1046"
            style={{ maxWidth: 240 }}
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void handleAdd() }}
          />
          <button type="button" className="cb-btn" onClick={() => { void handleAdd() }} disabled={busy}>
            ＋ เพิ่มรถ
          </button>
        </div>
      ) : null}
      <div className="cb-sc">
        <table className="cb-doc-table" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th>ทะเบียน</th>
              <th>ประเภท</th>
              <th>สถานะวันนี้</th>
              <th>คิวถัดไป</th>
            </tr>
          </thead>
          <tbody>
            {vehicles.map((vehicle) => (
              <tr key={vehicle.id}>
                <td>{vehicle.licensePlate}</td>
                <td>{vehicle.vehicleType}</td>
                <td>
                  {vehicle.today ? (
                    <span className="cb-badge cb-badge--e">
                      ถูกใช้ · {vehicle.today.projectName} ถึง {shortDate(vehicle.today.until)}
                    </span>
                  ) : (
                    <span className="cb-badge cb-badge--o">ว่าง</span>
                  )}
                </td>
                <td>
                  {vehicle.next
                    ? `${vehicle.next.projectName} · ${shortDate(vehicle.next.startDate)}–${shortDate(vehicle.next.endDate)}`
                    : '-'}
                </td>
              </tr>
            ))}
            {!vehicles.length ? (
              <tr>
                <td colSpan={4} style={{ color: 'var(--cb-mu)' }}>ยังไม่มีรถในระบบ</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
