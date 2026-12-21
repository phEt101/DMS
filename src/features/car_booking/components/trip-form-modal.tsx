import { useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import {
  CHECKLIST,
  FUEL_BANDS,
  badChecks,
  checksFromDraft,
  checksSummary,
  draftForReturn,
  draftFromChecks,
  fuelText,
  numberText,
  shortDate,
  type CheckDraft,
} from '../constants'
import { savePreTrip, saveReturnTrip } from '../services/car-booking.service'
import type { CarBookingProject, CarBookingProjectVehicle } from '../types'
import ChecklistFields from './checklist-fields'
import CbModal from './modal'

type LastDoneTrip = { name: string; at: string; checks: string[] }

function findLastDoneTrip(projects: CarBookingProject[], vehicleId: number): LastDoneTrip | null {
  let latest: LastDoneTrip | null = null
  for (const project of projects) {
    for (const item of project.vehicles) {
      if (item.vehicleId !== vehicleId || item.status !== 'done' || !item.returnCheckedAt) continue
      if (!latest || item.returnCheckedAt > latest.at) {
        latest = {
          name: item.returnFilledByName ?? '-',
          at: item.returnCheckedAt,
          checks: item.returnCheck,
        }
      }
    }
  }
  return latest
}

function ProjectCarBanner({ project, pv }: { project: CarBookingProject; pv: CarBookingProjectVehicle }) {
  return (
    <div className="cb-box">
      <h4>{project.name}{project.soNumber ? ` · ${project.soNumber}` : ''} · รถ {pv.licensePlate}</h4>
      <p>รถ: <b>{pv.licensePlate}</b> · ใช้รถ <b>{shortDate(project.startDate)}–{shortDate(project.endDate)}</b></p>
      <p>ผู้รับผิดชอบ: <b>{project.responsibleName}</b> · เพิ่มโครงการโดย: <b>{project.openerName}</b> (ผู้เปิดโครงการ)</p>
      <p>ผู้ใช้รถคันนี้: {pv.crew.map((member) => member.name).join(', ') || '-'}</p>
    </div>
  )
}

export default function TripFormModal({
  project,
  pv,
  kind,
  projects,
  refresh,
  onClose,
}: {
  project: CarBookingProject
  pv: CarBookingProjectVehicle
  kind: 'pre' | 'return'
  projects: CarBookingProject[]
  refresh: () => Promise<void>
  onClose: () => void
}) {
  if (kind === 'pre') {
    return <PreTripForm project={project} pv={pv} projects={projects} refresh={refresh} onClose={onClose} />
  }
  return <ReturnTripForm project={project} pv={pv} refresh={refresh} onClose={onClose} />
}

function PreTripForm({
  project,
  pv,
  projects,
  refresh,
  onClose,
}: {
  project: CarBookingProject
  pv: CarBookingProjectVehicle
  projects: CarBookingProject[]
  refresh: () => Promise<void>
  onClose: () => void
}) {
  const { showToast } = useToast()
  const editing = pv.status === 'pre'
  const [destination, setDestination] = useState(pv.destination ?? '')
  const [odometer, setOdometer] = useState(pv.preOdometer !== null ? String(pv.preOdometer) : '')
  const [fuel, setFuel] = useState(pv.preFuel ?? 1)
  const [draft, setDraft] = useState<CheckDraft[]>(() => draftFromChecks(pv.preCheck))
  const [busy, setBusy] = useState(false)

  const last = findLastDoneTrip(projects, pv.vehicleId)
  const hints = CHECKLIST.map((_, index) => (
    last
      ? `ครั้งก่อน (${last.name.split(' ')[0]}, ${shortDate(last.at)}): ${last.checks[index] ? `ไม่ปกติ – ${last.checks[index]}` : 'ปกติ'}`
      : ''
  ))
  const lastBad = badChecks(last?.checks)

  const handleSubmit = async () => {
    if (busy) return
    const odometerValue = Number(odometer)
    const dest = destination.trim()
    if (!dest || !Number.isInteger(odometerValue) || odometerValue < 1) {
      showToast('กรอกปลายทางและเลขไมล์ก่อนเดินทาง', 'error')
      return
    }
    setBusy(true)
    try {
      await savePreTrip(project.id, pv.id, {
        destination: dest,
        odometer: odometerValue,
        fuel,
        checks: checksFromDraft(draft),
      })
      showToast('ส่งข้อมูลก่อนเดินทางให้ HR ตรวจสอบแล้ว', 'success')
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'บันทึกข้อมูลไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CbModal title={editing ? 'แก้ไขข้อมูลก่อนเดินทาง' : 'กรอกข้อมูลก่อนเดินทาง'} onClose={onClose}>
      <ProjectCarBanner project={project} pv={pv} />
      {lastBad.length ? (
        <div className="cb-box cb-box--danger">
          <b className="cb-badt">⚠ สภาพรถล่าสุดที่ผู้ใช้คนก่อนคืนไว้ ({last?.name}, {shortDate(last?.at)})</b>
          <p>{lastBad.join(' | ')}</p>
          <p>ตรวจดูก่อนขึ้นรถ ถ้าเป็นของเดิมให้ใส่หมายเหตุว่าเป็นของเดิม</p>
        </div>
      ) : null}
      <div className="cb-grid">
        <div className="cb-full">
          <label>ปลายทาง <em>*</em></label>
          <input value={destination} placeholder="สถานที่ที่จะไป" onChange={(event) => setDestination(event.target.value)} />
        </div>
        <div>
          <label>เลขไมล์ก่อนเดินทาง <em>*</em></label>
          <input
            type="number"
            min={1}
            value={odometer}
            placeholder="กม."
            onChange={(event) => setOdometer(event.target.value)}
          />
        </div>
        <div>
          <label>น้ำมัน (%)</label>
          <div className="cb-fuel">
            {FUEL_BANDS.map((band, index) => (
              <label key={band}>
                <input
                  type="radio"
                  name="cb-pre-fuel"
                  checked={fuel === index}
                  onChange={() => setFuel(index)}
                />
                {band}
              </label>
            ))}
          </div>
        </div>
        <div className="cb-full">
          <label>เช็ครถก่อนเดินทาง (ดูภายนอก)</label>
          <ChecklistFields namePrefix="cb-pre-check" values={draft} onChange={setDraft} hints={hints} />
        </div>
      </div>
      <div className="cb-bar">
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={busy}>ปิด</button>
        <button type="button" className="cb-btn" onClick={() => { void handleSubmit() }} disabled={busy}>
          {busy ? 'กำลังบันทึก...' : editing ? 'บันทึกการแก้ไข ส่งให้ HR ตรวจสอบ' : 'ยืนยัน ส่งให้ HR ตรวจสอบ'}
        </button>
      </div>
    </CbModal>
  )
}

function ReturnTripForm({
  project,
  pv,
  refresh,
  onClose,
}: {
  project: CarBookingProject
  pv: CarBookingProjectVehicle
  refresh: () => Promise<void>
  onClose: () => void
}) {
  const { showToast } = useToast()
  const editing = pv.status === 'rsub'
  const preOdometer = Number(pv.preOdometer ?? 0)
  const [odometer, setOdometer] = useState(pv.returnOdometer !== null ? String(pv.returnOdometer) : '')
  const [fuel, setFuel] = useState(pv.returnFuel ?? 1)
  const [refuel, setRefuel] = useState<'y' | 'n'>(pv.returnRefuelCost !== null ? 'y' : 'n')
  const [amount, setAmount] = useState(pv.returnRefuelCost !== null ? String(pv.returnRefuelCost) : '')
  const [draft, setDraft] = useState<CheckDraft[]>(() => (
    draftForReturn(pv.preCheck, pv.returnCheck, pv.returnOdometer !== null)
  ))
  const [busy, setBusy] = useState(false)

  const odometerValue = Number(odometer)
  const distanceText = odometerValue
    ? (odometerValue >= preOdometer
      ? `ระยะทางที่ใช้ ${numberText(odometerValue - preOdometer)} กม.`
      : `เลขไมล์หลังต้องไม่น้อยกว่าก่อนเดินทาง (${numberText(preOdometer)})`)
    : ''

  const handleSubmit = async () => {
    if (busy) return
    if (!Number.isInteger(odometerValue) || odometerValue < preOdometer) {
      showToast('เลขไมล์หลังต้องไม่น้อยกว่าก่อนเดินทาง', 'error')
      return
    }
    const cost = Number(amount)
    if (refuel === 'y' && (!Number.isFinite(cost) || cost <= 0)) {
      showToast('กรอกจำนวนเงินที่เติมน้ำมัน', 'error')
      return
    }
    setBusy(true)
    try {
      await saveReturnTrip(project.id, pv.id, {
        odometer: odometerValue,
        fuel,
        refuelCost: refuel === 'y' ? Math.round(cost * 100) / 100 : null,
        checks: checksFromDraft(draft),
      })
      showToast('ส่งข้อมูลคืนรถให้ HR ตรวจรับรถและรับกุญแจแล้ว', 'success')
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'บันทึกข้อมูลไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CbModal title={editing ? 'แก้ไขข้อมูลคืนรถ' : 'บันทึกข้อมูลคืนรถ'} onClose={onClose}>
      <div className="cb-box">
        <h4>{project.name}{project.soNumber ? ` · ${project.soNumber}` : ''} · รถ {pv.licensePlate}</h4>
        <p>รถ: <b>{pv.licensePlate}</b> · ใช้รถ <b>{shortDate(project.startDate)}–{shortDate(project.endDate)}</b></p>
        <p>ผู้รับผิดชอบ: <b>{project.responsibleName}</b> · เพิ่มโครงการโดย: <b>{project.openerName}</b> (ผู้เปิดโครงการ)</p>
        <h4 className="cb-mt">ข้อมูลตอนรับรถ</h4>
        <p>รถ {pv.licensePlate} · ใช้ {shortDate(project.startDate)}–{shortDate(project.endDate)} · ปลายทาง {pv.destination ?? '-'}</p>
        <p>
          กรอกก่อนเดินทางโดย {pv.preFilledByName ?? '-'} · เลขไมล์ก่อน {numberText(pv.preOdometer)} · น้ำมัน {fuelText(pv.preFuel)} ·
          เช็คก่อนเดินทาง: {checksSummary(pv.preCheck)}
        </p>
        {pv.preCheckedAt ? (
          <p className="cb-hint">HR ตรวจก่อนเดินทาง: {pv.preCheckedByName} {shortDate(pv.preCheckedAt)}</p>
        ) : null}
      </div>
      <div className="cb-grid">
        <div className="cb-full">
          <label>เช็ครถหลังเดินทาง (เทียบกับตอนรับรถ)</label>
          <ChecklistFields namePrefix="cb-return-check" values={draft} onChange={setDraft} comparePre={pv.preCheck} />
        </div>
        <div>
          <label>
            เลขไมล์หลังเดินทาง <em>*</em>{' '}
            <small className="cb-label-hint">(ก่อนเดินทาง {numberText(pv.preOdometer)} กม.)</small>
          </label>
          <input
            type="number"
            min={preOdometer}
            value={odometer}
            placeholder="กม."
            onChange={(event) => setOdometer(event.target.value)}
          />
          <small className={odometerValue && odometerValue < preOdometer ? 'cb-badt' : 'cb-hint'}>{distanceText}</small>
        </div>
        <div>
          <label>
            ระดับน้ำมันตอนคืน (%) <small className="cb-label-hint">(ตอนรับรถ {fuelText(pv.preFuel)})</small>
          </label>
          <div className="cb-fuel">
            {FUEL_BANDS.map((band, index) => (
              <label key={band}>
                <input
                  type="radio"
                  name="cb-return-fuel"
                  checked={fuel === index}
                  onChange={() => setFuel(index)}
                />
                {band}
              </label>
            ))}
          </div>
        </div>
        <div className="cb-full">
          <label>เติมน้ำมันระหว่างเดินทาง</label>
          <div className="cb-fuel cb-fuel--refuel">
            <label>
              <input type="radio" name="cb-return-refuel" checked={refuel === 'n'} onChange={() => setRefuel('n')} />
              ไม่ได้เติม
            </label>
            <label>
              <input type="radio" name="cb-return-refuel" checked={refuel === 'y'} onChange={() => setRefuel('y')} />
              เติม
            </label>
          </div>
        </div>
        {refuel === 'y' ? (
          <div className="cb-full">
            <label>จำนวนเงินที่เติม (บาท) <em>*</em></label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              placeholder="เช่น 800"
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
        ) : null}
      </div>
      <div className="cb-bar">
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={busy}>ปิด</button>
        <button type="button" className="cb-btn" onClick={() => { void handleSubmit() }} disabled={busy}>
          {busy ? 'กำลังบันทึก...' : editing ? 'บันทึกการแก้ไข ส่งให้ HR ตรวจสอบ' : 'ยืนยัน ส่งให้ HR ตรวจรับรถ + รับกุญแจ'}
        </button>
      </div>
    </CbModal>
  )
}
