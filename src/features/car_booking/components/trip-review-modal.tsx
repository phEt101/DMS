import { useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import {
  CHECKLIST,
  TRIP_STEPS,
  TRIP_STATUS_META,
  TRIP_STEP_INDEX,
  badChecks,
  fuelText,
  numberText,
  shortDate,
} from '../constants'
import {
  hrApprovePre,
  hrApproveReturn,
  hrSendBack,
  signatureUrl,
} from '../services/car-booking.service'
import type { CarBookingProject, CarBookingProjectVehicle } from '../types'
import CbModal from './modal'
import CbAvatar from './avatar'

function CheckComparison({ checks, compare }: { checks: readonly string[]; compare?: readonly string[] }) {
  return (
    <div className="cb-cg">
      {CHECKLIST.map((label, index) => (
        <div key={label} className={`cb-cg-item${checks[index] ? ' cb-cg-item--bad' : ''}`}>
          <b>{label}</b>{' '}
          {checks[index] ? (
            <>
              <span className="cb-badge cb-badge--e">ไม่ปกติ</span>
              <br />
              <small>{checks[index]}</small>
            </>
          ) : (
            <span className="cb-badge cb-badge--o">ปกติ</span>
          )}
          {compare && checks[index] ? (
            <>
              <br />
              <small className={compare[index] ? 'cb-hint' : 'cb-badt'}>
                {compare[index] ? 'มีอยู่แล้วตอนรับรถ' : '⚠ พบใหม่ระหว่างใช้รถ'}
              </small>
            </>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function SignatureBlock({
  signatureId,
  signerUserId,
  signerName,
  signedAt,
  label,
}: {
  signatureId: number | null
  signerUserId: number | null
  signerName: string | null
  signedAt: string
  label: string
}) {
  return (
    <div className="cb-signed">
      {signatureId ? (
        <img
          className="cb-signature-img"
          src={signatureUrl(signatureId)}
          alt={`ลายเซ็น ${signerName ?? ''}`}
        />
      ) : null}
      <p className="cb-signed-text">
        ✔ {label}:{' '}
        {signerUserId ? <CbAvatar userId={signerUserId} name={signerName ?? '-'} small /> : null}{' '}
        {signerName ?? '-'} · {shortDate(signedAt)}
      </p>
    </div>
  )
}

export default function TripReviewModal({
  project,
  pv,
  userId,
  isSystemAdmin,
  canHr,
  onClose,
  onBackToProject,
  onEdit,
  onFillReturn,
  refresh,
}: {
  project: CarBookingProject
  pv: CarBookingProjectVehicle
  userId: number
  isSystemAdmin: boolean
  canHr: boolean
  onClose: () => void
  onBackToProject?: () => void
  onEdit: () => void
  onFillReturn: () => void
  refresh: () => Promise<void>
}) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const isCrew = isSystemAdmin || pv.crew.some((member) => member.userId === userId)
  const hr = canHr
  const stepIndex = TRIP_STEP_INDEX[pv.status]
  const statusMeta = TRIP_STATUS_META[pv.status]

  const warnings: string[] = []
  if (pv.returnOdometer !== null) {
    CHECKLIST.forEach((label, index) => {
      if (pv.returnCheck[index] && !pv.preCheck[index]) {
        warnings.push(`พบสภาพไม่ปกติใหม่: ${label} – ${pv.returnCheck[index]}`)
      }
    })
    if (pv.returnRefuelCost) warnings.push(`มีการเติมน้ำมัน ฿${numberText(pv.returnRefuelCost)} ตรวจใบเสร็จ`)
  }
  const preBad = badChecks(pv.preCheck)
  if (preBad.length) warnings.push(`ตอนรับรถมีจุดไม่ปกติเดิม: ${preBad.join(' | ')}`)

  const runAction = async (action: () => Promise<unknown>, message: string) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      showToast(message, 'success')
      await refresh()
      onClose()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'ดำเนินการไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  const distance = pv.preOdometer !== null && pv.returnOdometer !== null
    ? Math.max(0, pv.returnOdometer - pv.preOdometer)
    : null

  return (
    <CbModal
      title={`รถ ${pv.licensePlate} · ${project.name}`}
      subtitle={<span className={`cb-badge cb-badge--${statusMeta.tone}`}>{statusMeta.label}</span>}
      wide
      onClose={onClose}
    >
      <div className="cb-stp">
        {TRIP_STEPS.map((label, index) => (
          <div key={label} className={index < stepIndex ? 'cb-on' : ''}>{label}</div>
        ))}
      </div>
      <div className="cb-dg">
        <div><small>ใช้รถ</small><b>{shortDate(project.startDate)}–{shortDate(project.endDate)}</b></div>
        <div><small>ปลายทาง</small><b>{pv.destination ?? '-'}</b></div>
        <div><small>ผู้เปิดโครงการ</small><b>{project.openerName}</b></div>
        <div><small>ผู้รับผิดชอบ</small><b>{project.responsibleName}</b></div>
      </div>
      <p className="cb-hint">ผู้ใช้รถคันนี้: {pv.crew.map((member) => member.name).join(', ') || '-'}</p>

      {hr && warnings.length ? (
        <div className="cb-box cb-box--warn">
          <b>ข้อควรตรวจ</b>
          {warnings.map((warning) => <p key={warning} style={{ margin: '4px 0' }}>• {warning}</p>)}
        </div>
      ) : null}

      {pv.preOdometer !== null ? (
        <div className="cb-box">
          <h4>① ก่อนเดินทาง <small className="cb-hint cb-normal">กรอกโดย {pv.preFilledByName ?? '-'}</small></h4>
          <div className="cb-dg">
            <div><small>เลขไมล์ก่อนเดินทาง</small><b>{numberText(pv.preOdometer)} กม.</b></div>
            <div><small>น้ำมัน</small><b>{fuelText(pv.preFuel)}</b></div>
          </div>
          <p className="cb-hint cb-mt-sm">เช็คสภาพรถภายนอก</p>
          <CheckComparison checks={pv.preCheck} />
          {pv.preCheckedAt ? (
            <SignatureBlock
              signatureId={pv.preCheckedSignatureId}
              signerUserId={pv.preCheckedBy}
              signerName={pv.preCheckedByName}
              signedAt={pv.preCheckedAt}
              label="HR ตรวจแล้ว"
            />
          ) : null}
        </div>
      ) : null}

      {pv.returnOdometer !== null ? (
        <div className="cb-box">
          <h4>② คืนรถ <small className="cb-hint cb-normal">กรอกโดย {pv.returnFilledByName ?? '-'}</small></h4>
          <div className="cb-dg">
            <div><small>เลขไมล์หลังเดินทาง</small><b>{numberText(pv.returnOdometer)} กม.</b></div>
            <div><small>ระยะทางที่ใช้</small><b>{numberText(distance ?? 0)} กม.</b></div>
            <div><small>น้ำมัน (ก่อน → หลัง)</small><b>{fuelText(pv.preFuel)} → {fuelText(pv.returnFuel)}</b></div>
            <div><small>เติมน้ำมัน</small><b>{pv.returnRefuelCost ? `฿${numberText(pv.returnRefuelCost)}` : 'ไม่ได้เติม'}</b></div>
          </div>
          <p className="cb-hint cb-mt-sm">เช็คสภาพรถภายนอก (เทียบกับตอนรับรถ)</p>
          <CheckComparison checks={pv.returnCheck} compare={pv.preCheck} />
          {pv.returnCheckedAt ? (
            <SignatureBlock
              signatureId={pv.returnCheckedSignatureId}
              signerUserId={pv.returnCheckedBy}
              signerName={pv.returnCheckedByName}
              signedAt={pv.returnCheckedAt}
              label="HR รับรถและกุญแจ อนุมัติคืนรถ"
            />
          ) : null}
        </div>
      ) : null}

      <div className="cb-bar">
        {onBackToProject ? (
          <button type="button" className="cb-btn cb-btn--ghost cb-btn--sm cb-bar-start" onClick={onBackToProject} disabled={busy}>
            ← รายละเอียดโครงการ
          </button>
        ) : null}
        <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose} disabled={busy}>ปิด</button>
        {isCrew && (pv.status === 'pre' || pv.status === 'rsub') ? (
          <button type="button" className="cb-btn cb-btn--ghost" onClick={onEdit} disabled={busy}>
            ✎ แก้ไขข้อมูล
          </button>
        ) : null}
        {isCrew && pv.status === 'using' ? (
          <button type="button" className="cb-btn" onClick={onFillReturn} disabled={busy}>
            กรอกข้อมูลคืนรถ
          </button>
        ) : null}
        {hr && (pv.status === 'pre' || pv.status === 'rsub') ? (
          <button
            type="button"
            className="cb-btn cb-btn--ghost cb-badt"
            onClick={() => { void runAction(() => hrSendBack(project.id, pv.id), 'ส่งกลับให้ผู้ใช้รถแก้ไขแล้ว') }}
            disabled={busy}
          >
            ส่งกลับให้แก้ไข
          </button>
        ) : null}
        {hr && pv.status === 'pre' ? (
          <button
            type="button"
            className="cb-btn"
            onClick={() => { void runAction(() => hrApprovePre(project.id, pv.id), 'HR ตรวจแล้ว ผู้ใช้รถเดินทางได้') }}
            disabled={busy}
          >
            ตรวจแล้ว ให้ใช้รถได้
          </button>
        ) : null}
        {hr && pv.status === 'rsub' ? (
          <button
            type="button"
            className="cb-btn"
            onClick={() => { void runAction(() => hrApproveReturn(project.id, pv.id), 'รับรถและกุญแจแล้ว บันทึกเข้ารายงาน รถว่างแล้ว') }}
            disabled={busy}
          >
            ตรวจรับรถ + รับกุญแจ + ลงลายมือชื่ออนุมัติ
          </button>
        ) : null}
      </div>
    </CbModal>
  )
}
