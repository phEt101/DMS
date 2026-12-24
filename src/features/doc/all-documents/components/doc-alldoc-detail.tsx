import type { MockDocument, FormValues, MockPolicy, SignatureStage } from '../../document-types'
import { displayStatusOf } from '../../document-types'
import { medicalCertificateUrl, supportingDocumentUrl } from '../../services/employee-requests.service'
import { FaPenNib } from 'react-icons/fa6'
import { useState } from 'react'
import { avatarSrc } from '../../../../services/avatar'
import { formatLeaveDayHour } from '../../leave-duration'

type Props = {
  document: MockDocument
  policy: MockPolicy
  detailValues: FormValues
  kindTitle: string
  statusLabel: string
  dateText: (value: string) => string
  canApprove: boolean
  canCancel: boolean
  canEdit: boolean
  canResubmit: boolean
  canViewMedicalCertificate: boolean
  canEditRequestDates: boolean
  editLogs: Array<{ oldStartDate: string | null; oldEndDate: string | null; oldDays: number | null; newStartDate: string | null; newEndDate: string | null; newDays: number | null; note: string | null; editedAt: string; editorName: string | null }>
  onClose: () => void
  onSign: () => void
  onReject: () => void
  onCancel: () => void
  onEdit: () => void
  onResubmit: () => void
  onEditLeaveDates: () => void
  copy: any
}
function DetailField({ label, value, full = false }: { label: string; value?: string | number; full?: boolean }) {
  if (value === undefined || value === '') return null
  return <div className={`dms-form-field documents-readonly-field${full ? ' dms-form-field--full' : ''}`}><span className="dms-form-label">{label}</span><div className="documents-readonly-value">{value}</div></div>
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function DetailAvatar({ src, name, onZoom }: { src?: string | null; name: string; onZoom?: (src: string, name: string) => void }) {
  const resolved = avatarSrc(src)
  const [broken, setBroken] = useState(false)
  if (!resolved || broken) return <span className="documents-detail-avatar documents-detail-avatar--fallback">{initials(name) || '?'}</span>;
  return (
    <button
      type="button"
      className="documents-detail-avatar documents-detail-avatar--image"
      title={name}
      onClick={onZoom ? () => onZoom(resolved, name) : undefined}
    >
      <img src={resolved} alt={name} onError={() => setBroken(true)} />
    </button>
  );
}

// flow ที่เก็บไว้กับเอกสารตอนยื่น (snapshot) — ไม่มี = เอกสารเก่าก่อนมีระบบกฎ flow
type FlowKey = 'manager' | 'executive' | 'hr'
type FlowSnap = { stages: FlowKey[]; recordAfterStage: string | null } | null
const STAGE_OF: Record<FlowKey, SignatureStage> = { manager: 'ผู้จัดการแผนก', executive: 'ผู้ประกอบการ', hr: 'HR' }
const ALL_STAGES = ['ผู้ยื่น', 'ผู้จัดการแผนก', 'ผู้ประกอบการ', 'HR'] as SignatureStage[]

export default function DocAllDocumentsDetail({ document: doc, policy, detailValues, kindTitle, statusLabel, dateText, canApprove, canCancel, canEdit, canResubmit, canViewMedicalCertificate, canEditRequestDates, editLogs, onClose, onSign, onReject, onCancel, onEdit, onResubmit, onEditLeaveDates, copy: c }: Props) {
  const leaveNames: Record<string, string> = c.leaveTypes
  const displayStatus = displayStatusOf(doc)
  // การขอข้อมูลเพิ่มเติมปิดรอบเป็น rejected เช่นเดียวกับการไม่อนุมัติ
  // ผู้ยื่นจึงสร้างคำขอใหม่จากใบเดิมได้
  const infoRequested = false
  const statusStyle = displayStatus === 'approved' ? 'is-done'
    : displayStatus === 'resubmitted' || infoRequested ? 'is-revised'
      : displayStatus === 'rejected' || displayStatus === 'cancelled' ? 'is-cancelled'
        : 'is-submitted'
  // ขั้นปัจจุบัน/ผู้ที่ไม่อนุมัติ — ใช้ป้ายขั้นแยกจากชื่อสถานะ
  const stageNameOf = (stage: string) => stage === 'submitter' ? c.detail.submitted
    : stage === 'manager' ? c.detail.manager
      : stage === 'executive' ? c.detail.executive
        : stage === 'hr' ? c.detail.hr : stage
  const currentStageLabel = doc.status === 'pending_mgr' ? c.detail.manager
    : doc.status === 'pending_exec' ? c.detail.executive
      : doc.status === 'pending_hr' ? c.detail.hr : ''
  const rejectedStageKey: SignatureStage | undefined = doc.rejectedBy === 'manager' ? 'ผู้จัดการแผนก'
    : doc.rejectedBy === 'executive' ? 'ผู้ประกอบการ'
      : doc.rejectedBy === 'hr' ? 'HR' : undefined
  const rejectionLabel = infoRequested
    ? c.detail.requestInfoReason
    : displayStatus === 'resubmitted' ? c.detail.rejectionReasonPrevious : c.detail.rejectionReason
  const rejectionBy = rejectedStageKey
    ? [doc.signatures?.[rejectedStageKey]?.name, stageNameOf(doc.rejectedBy ?? '')].filter(Boolean).join(' · ')
    : ''
  const lastRound = doc.reviewHistory && doc.reviewHistory.length > 0 ? doc.reviewHistory[doc.reviewHistory.length - 1] : null
  const rejectionAt = doc.lastRejectedAt
    ? dateText(String(doc.lastRejectedAt).slice(0, 10))
    : lastRound?.rejectedAt
      ? dateText(String(lastRound.rejectedAt).slice(0, 10))
      : rejectedStageKey ? doc.signatures?.[rejectedStageKey]?.date ?? '' : ''
  const submittedDateTime = doc.submittedAt
    ? new Intl.DateTimeFormat(c.dateLocale, {
        day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', timeZone: 'Asia/Bangkok',
      }).format(new Date(doc.submittedAt))
    : dateText(doc.date)
  const leaveDuration = doc.days !== null && doc.days !== undefined
    ? formatLeaveDayHour(doc.days, policy.hoursPerDay, c.ledger.day, c.ledger.hour, c.ledger.minute, policy.hourStep)
    : ''
  const hoursDuration = Number(detailValues.hours) > 0
    ? formatLeaveDayHour(Number(detailValues.hours) / policy.hoursPerDay, policy.hoursPerDay, c.ledger.day, c.ledger.hour, c.ledger.minute, policy.hourStep)
    : ''
  const outingAddress = [detailValues.address, detailValues.subdistrict, detailValues.district, detailValues.province, detailValues.postalCode, detailValues.country].map((value) => String(value ?? '').trim()).filter(Boolean).join(' ')
  const [zoomAvatar, setZoomAvatar] = useState<{ src: string; name: string } | null>(null)
  const zoom = (src: string, name: string) => setZoomAvatar({ src, name })

  // ขั้นตอนที่แสดง:
  //  - เอกสารใหม่ (มี flow snapshot): แสดงตาม flow ที่ใช้ตอนยื่น เช่น ผู้ยื่น → HR (ตัดขั้นหลังจุดบันทึกออก เพราะไม่ถูกใช้)
  //  - เอกสารเก่า (ไม่มี snapshot): แสดงแบบเดิมทุกประการ
  const flow = (doc as MockDocument & { flow?: FlowSnap }).flow ?? null
  const rejectedStage: SignatureStage | undefined = doc.rejectedBy === 'manager'
    ? 'ผู้จัดการแผนก'
    : doc.rejectedBy === 'executive'
      ? 'ผู้ประกอบการ'
      : doc.rejectedBy === 'hr'
        ? 'HR'
        : undefined
  const workflowStages: SignatureStage[] = (() => {
    if (flow && Array.isArray(flow.stages) && flow.stages.length > 0) {
      const cut = flow.recordAfterStage ? flow.stages.indexOf(flow.recordAfterStage as FlowKey) : -1
      const used = cut >= 0 ? flow.stages.slice(0, cut + 1) : flow.stages
      return ['ผู้ยื่น', ...used.map((key) => STAGE_OF[key])] as SignatureStage[]
    }
    const isManagerFlow = Boolean(doc.signatures?.['ผู้จัดการแผนก']) || doc.status === 'pending_mgr' || doc.rejectedBy === 'manager'
    return ALL_STAGES.filter((stage) => {
      const hasSig = Boolean(doc.signatures?.[stage])
      if (stage === 'ผู้จัดการแผนก') return isManagerFlow || hasSig
      if (stage === 'ผู้ประกอบการ') return !isManagerFlow || hasSig
      return true
    })
  })()

  return <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="dms-modal dms-create-doc-modal documents-detail-modal" role="dialog" aria-modal="true" aria-labelledby="document-detail-title">
    <h2 className="dms-modal-title">{c.detail.title}</h2><p className="dms-modal-subtitle">{doc.no} · {c.detail.submittedAt} {submittedDateTime}</p><button type="button" className="modal-close documents-detail-close" aria-label={c.detail.close} onClick={(event) => { event.stopPropagation(); onClose() }}>×</button>
    <div className="dms-create-doc-body documents-detail-body">
      <div className="documents-detail-header"><div><span className={`dms-card-status ${statusStyle}`}>{statusLabel}</span>{doc.revisionNo ? <span className="documents-revision-badge">{String(c.detail.revisionNo).replace('{n}', String(doc.revisionNo))}</span> : null}{doc.resubmittedFromRequestNo && <small className="documents-resubmission-label">{String(c.detail.resubmittedFrom).replace('{no}', doc.resubmittedFromRequestNo)}</small>}{displayStatus === 'resubmitted' && currentStageLabel && <small className="documents-detail-stage">{c.detail.waiting} · {currentStageLabel}</small>}<h2 id="document-detail-title">{doc.title}</h2>{doc.resubmittedAt && <small className="documents-detail-revised-at">{String(c.detail.resubmittedOn).replace('{date}', dateText(String(doc.resubmittedAt).slice(0, 10)))}</small>}</div>{canResubmit && <button type="button" className="documents-primary documents-detail-resubmit" onClick={onResubmit}>{c.detail.resubmit}</button>}</div>
      {(displayStatus === 'rejected' || displayStatus === 'resubmitted' || infoRequested) && doc.note && <section className={`documents-rejection-panel${infoRequested ? ' is-info' : ''}`}>
        <div className="documents-rejection-head"><span className="documents-rejection-mark">!</span><h3>{rejectionLabel}</h3>{rejectionAt && <small>{rejectionAt}</small>}</div>
        <p className="documents-rejection-reason">{doc.note}</p>
        {rejectionBy && <div className="documents-rejection-by">{c.detail.rejectedBy} {rejectionBy}</div>}
      </section>}
      <section className="dms-pm-create-section documents-detail-section"><h3>{c.detail.submitterInfo}</h3>
        <div className="documents-detail-submitter">
          <DetailAvatar src={doc.employeeAvatarUrl} name={doc.employee} onZoom={zoom} />
          <div className="documents-detail-submitter-copy">
            <strong>{doc.employee}</strong>
            <small>{doc.department}</small>
          </div>
        </div>
        <div className="dms-pm-create-grid"><DetailField label={c.detail.fullName} value={doc.employee} /><DetailField label={c.detail.department} value={doc.department} /><DetailField label={c.detail.kind} value={kindTitle} /><DetailField label={c.detail.date} value={dateText(doc.date)} /><DetailField label={c.detail.number} value={doc.no} /><DetailField label={c.detail.status} value={statusLabel} /></div></section>
      <section className="dms-pm-create-section documents-detail-section">
        <div className="documents-detail-section-head">
          <h3>{c.detail.request}</h3>
          {canEditRequestDates && <div className="documents-leave-edit-actions">
            <button type="button" className="dms-back-btn" onClick={onEditLeaveDates}><FaPenNib /> {c.detail.editRequestDates?.open ?? c.detail.editLeaveDates.open}</button>
          </div>}
        </div>
        <div className="dms-pm-create-grid">
        {doc.kind === 'leave' && <>
          <DetailField label={c.fieldLabels.leaveType} value={leaveNames[String(detailValues.leaveType ?? doc.leaveType ?? '')] ?? String(detailValues.leaveType ?? doc.leaveType ?? '')} />
          {['compassionate_employee_family', 'compassionate_spouse_parent'].includes(String(detailValues.leaveType ?? doc.leaveType ?? '')) && <DetailField label={c.fieldLabels.compassionateRelation} value={c.fieldOptions[String(detailValues.compassionateRelation)] ?? ''} />}
          <DetailField label={c.fieldLabels.from} value={doc.from ? dateText(doc.from) : ''} />
          <DetailField label={c.fieldLabels.to} value={doc.to ? dateText(doc.to) : ''} />
          <DetailField label={c.fieldLabels.childBirthDate} value={detailValues.childBirthDate ? dateText(String(detailValues.childBirthDate)) : ''} />
          <DetailField label={c.fieldLabels.days} value={leaveDuration} />
          {['compassionate_employee_family', 'compassionate_spouse_parent', 'maternity', 'spouse_childbirth'].includes(String(detailValues.leaveType ?? doc.leaveType ?? '')) && doc.days !== null && doc.days !== undefined && (() => {
            const leaveType = String(detailValues.leaveType ?? doc.leaveType ?? '')
            const paidLimit = leaveType === 'compassionate_spouse_parent' || detailValues.compassionateRelation === 'spouse_parent' ? policy.compassionateSpouseParentPaidDays
              : leaveType === 'maternity' ? policy.maternityMaxDays
                : leaveType === 'spouse_childbirth' ? policy.spouseChildbirthMaxDays
                  : policy.compassionateEmployeePaidDays
            const paid = Math.min(Math.max(0, doc.days), paidLimit)
            const unpaid = Math.max(0, doc.days - paid)
            const breakdown = String(c.fieldLabels.paidDayBreakdown)
              .replace('{paid}', String(paid))
              .replace('{unpaid}', String(unpaid))
            return <DetailField label={c.fieldLabels.paidDays} value={breakdown} />
          })()}
          {detailValues.leaveType === 'childcare_after_maternity' && <DetailField label={c.fieldLabels.payRate} value={`${policy.childcarePayPercent}%`} />}
          <DetailField label={c.fieldLabels.start} value={String(detailValues.start ?? '')} />
          <DetailField label={c.fieldLabels.end} value={String(detailValues.end ?? '')} />
          <DetailField label={c.fieldLabels.hours} value={hoursDuration} />
          <DetailField label={c.fieldLabels.reason} value={doc.reason ?? ''} full />
          {detailValues.leaveType === 'sick' && canViewMedicalCertificate && <>
            <DetailField
              label={c.fieldLabels.cert}
              value={doc.medicalCertificateAvailable ? c.ledger.certificateAttached : c.ledger.certificateMissing}
            />
            {doc.medicalCertificateAvailable && canViewMedicalCertificate && (
              <div className="dms-form-field">
                <span className="dms-form-label">{c.fieldLabels.cert}</span>
                <a className="dms-back-btn" href={medicalCertificateUrl(doc.id, true)} target="_blank" rel="noreferrer">
                  {c.messages.downloadCertificate}
                </a>
              </div>
            )}
          </>}
          {doc.supportingDocuments && doc.supportingDocuments.length > 0 && <div className="dms-form-field documents-supporting-documents">
            <span className="dms-form-label">{c.fieldLabels.supportingDocuments}</span>
            {doc.supportingDocuments.map((attachment) => <a
              key={attachment.id}
              className="dms-back-btn"
              download
              href={supportingDocumentUrl(doc.id, attachment.id)}
            >{c.fieldLabels.downloadSupportingDocument} · {attachment.originalName}</a>)}
          </div>}
          <DetailField label={c.fieldLabels.byHour} value={detailValues.byHour === true ? (c.leaveTypes.sick === 'Sick leave' ? 'Yes' : 'ใช่') : ''} />
        </>}
        {doc.kind === 'ot' && <><DetailField label={c.fieldLabels.dayType} value={c.fieldOptions[String(detailValues.dayType)] ?? ''} /><DetailField label={c.fieldLabels.date} value={detailValues.date ? dateText(String(detailValues.date)) : doc.from ? dateText(doc.from) : ''} /><DetailField label={c.fieldLabels.start} value={String(detailValues.start ?? '')} /><DetailField label={c.fieldLabels.end} value={String(detailValues.end ?? '')} /><DetailField label={c.fieldLabels.hours} value={detailValues.hours ? `${detailValues.hours} ${c.ledger.hour}` : ''} /><DetailField label={c.fieldLabels.task} value={String(detailValues.task ?? '')} full /><DetailField label={c.fieldLabels.reason} value={String(detailValues.reason ?? doc.reason ?? '')} full /></>}
        {doc.kind === 'timefix' && <><DetailField label={c.fieldLabels.date} value={detailValues.date ? dateText(String(detailValues.date)) : doc.from ? dateText(doc.from) : ''} /><DetailField label={c.fieldLabels.cause} value={c.fieldOptions[String(detailValues.cause)] ?? ''} /><DetailField label={c.fieldLabels.inTime} value={String(detailValues.inTime ?? '')} /><DetailField label={c.fieldLabels.outTime} value={String(detailValues.outTime ?? '')} /><DetailField label={c.fieldLabels.reason} value={String(detailValues.reason ?? doc.reason ?? '')} full /></>}
        {doc.kind === 'outing' && <><DetailField label={c.fieldLabels.from} value={doc.from ? dateText(doc.from) : ''} /><DetailField label={c.fieldLabels.to} value={doc.to ? dateText(doc.to) : ''} /><DetailField label={c.fieldLabels.outTime} value={String(detailValues.outTime ?? '')} /><DetailField label={c.fieldLabels.backTime} value={String(detailValues.backTime ?? '')} /><DetailField label={c.fieldLabels.company} value={String(detailValues.company ?? '')} /><DetailField label={c.fieldLabels.address} value={outingAddress || String(detailValues.place ?? '')} full /><DetailField label={c.fieldLabels.project} value={String(detailValues.project ?? '')} /><DetailField label={c.fieldLabels.customerName} value={String(detailValues.customerName ?? '')} /><DetailField label={c.fieldLabels.customerPosition} value={String(detailValues.customerPosition ?? '')} /><DetailField label={c.fieldLabels.phone} value={String(detailValues.phone ?? '')} /><DetailField label={c.fieldLabels.workDetails} value={String(detailValues.workDetails || detailValues.reason || doc.reason || '')} full /><DetailField label={c.fieldLabels.remark} value={String(detailValues.remark ?? '')} full /></>}
      </div></section>
      {(doc.kind === 'leave' || doc.kind === 'outing') && editLogs.length > 0 && <section className="dms-pm-create-section documents-detail-section"><h3>{c.detail.editRequestDates?.history ?? c.detail.editLeaveDates.history}</h3><div className="documents-edit-log-list">
        {editLogs.map((log, index) => <div className="documents-edit-log-item" key={index}>
          <b>{dateText(String(log.newStartDate ?? ''))}{log.newEndDate && log.newEndDate !== log.newStartDate ? ` – ${dateText(String(log.newEndDate))}` : ''}</b>
          <small>{c.detail.editRequestDates?.editedBy ?? c.detail.editLeaveDates.editedBy} {log.editorName ?? '-'} · {new Intl.DateTimeFormat(c.dateLocale, { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(log.editedAt))}{log.note ? ` · ${log.note}` : ''}</small>
        </div>)}
      </div></section>}
      <section className="dms-pm-create-section documents-detail-section"><h3>{c.detail.workflow}</h3><div className="documents-workflow-steps">{workflowStages.map((stage) => {
        const sig = doc.signatures?.[stage]
        const rejected = doc.status === 'rejected' && stage === rejectedStage
        const current = doc.status === 'pending_mgr' && stage === 'ผู้จัดการแผนก' || doc.status === 'pending_exec' && stage === 'ผู้ประกอบการ' || doc.status === 'pending_hr' && stage === 'HR'
        const done = stage === 'ผู้ยื่น' || Boolean(sig) || doc.status === 'approved'
        const stageLabel = stage === 'ผู้ยื่น' ? c.detail.submitted : stage === 'ผู้ประกอบการ' ? c.detail.executive : stage === 'HR' ? c.detail.hr : c.detail.manager
        const rejectedAvatar = rejected && sig ? avatarSrc(sig.avatarUrl) : null
        const workflowText = rejected
          ? sig ? `${sig.name} · ${c.detail.rejected} · ${dateText(sig.date)}` : c.detail.rejected
          : sig ? `${sig.name} · ${dateText(sig.date)}`
            : current ? c.detail.waiting
              : stage === 'ผู้ยื่น' ? `${c.detail.submittedAt} ${submittedDateTime}`
                : c.detail.notStarted
        return <div className={`documents-workflow-step ${rejected ? 'is-rejected' : done ? 'is-done' : current ? 'is-current' : ''}`} key={stage}>
          <span>{rejected ? '!' : done ? '✓' : '•'}</span>
          <div className="documents-workflow-person">
            {rejected && <span className="documents-workflow-avatar">
              {rejectedAvatar
                ? <img src={rejectedAvatar} alt={sig?.name ?? stageLabel} onClick={() => sig && zoom(rejectedAvatar, sig.name)} />
                : initials(sig?.name ?? '')}
            </span>}
            <div className="documents-workflow-copy"><b>{stageLabel}</b><small>{workflowText}</small></div>
          </div>
        </div>
      })}</div>{doc.note && displayStatus !== 'rejected' && displayStatus !== 'resubmitted' && !infoRequested && <p className="documents-review-note">{c.detail.rejectionNote}: {doc.note}</p>}</section>
      {doc.reviewHistory && doc.reviewHistory.length > 0 && <section className="dms-pm-create-section documents-detail-section">
        <h3>{c.detail.reviewHistory}</h3>
        <div className="documents-review-rounds">{doc.reviewHistory.map((round) => <article className="documents-review-round" key={round.roundNo}>
          <div className="documents-review-round-head"><b>{String(c.detail.roundNo).replace('{n}', String(round.roundNo))}</b><small>{[round.submittedAt ? `${c.detail.submittedAt} ${dateText(String(round.submittedAt).slice(0, 10))}` : '', round.resubmittedAt ? String(c.detail.resubmittedOn).replace('{date}', dateText(String(round.resubmittedAt).slice(0, 10))) : ''].filter(Boolean).join(' · ')}</small></div>
          {(round.closeAction === 'requested_info' ? round.requestInfoNote : round.rejectionNote) && <p className="documents-review-round-note"><b>{round.closeAction === 'requested_info' ? c.detail.requestInfoReasonPrevious : c.detail.rejectionReason}:</b> {round.closeAction === 'requested_info' ? round.requestInfoNote : round.rejectionNote}</p>}
          {round.decisions.length > 0 && <ul className="documents-review-decisions">{round.decisions.map((decision, index) => <li key={`${decision.stage}-${index}`}>
            <span>{stageNameOf(decision.stage)}</span>
            <small>{[decision.signerName, decision.signedAt ? dateText(String(decision.signedAt).slice(0, 10)) : '', decision.action === 'rejected' ? c.detail.rejected : decision.action === 'requested_info' ? c.detail.requestInfoReason : decision.action === 'submitted' ? c.detail.submitted : c.statuses?.approved].filter(Boolean).join(' · ')}</small>
            {decision.note && <em>{decision.note}</em>}
          </li>)}</ul>}
        </article>)}</div>
      </section>}
      {/* รูป+ชื่อขนาดใหญ่ (แบบลายเซ็น) ต่อจากขั้นตอนการพิจารณา ก่อนลายเซ็น — ขั้นที่ยังไม่ถึงคิวแสดงเฉพาะชื่อขั้นตอน (ไม่โชว์ชื่อ/รูปผู้ยื่นซ้ำ) */}
      <section className="dms-pm-create-section documents-detail-section"><h3>{c.detail.portraits}</h3><div className="documents-portrait-list">{workflowStages.map((stage) => {
        const sig = doc.signatures?.[stage]
        const stageLabel = stage === 'ผู้ยื่น' ? c.detail.submitted : stage === 'ผู้ประกอบการ' ? c.detail.executive : stage === 'HR' ? c.detail.hr : c.detail.manager
        const pending = !sig && stage !== 'ผู้ยื่น'
        const shown = pending ? null : avatarSrc(stage === 'ผู้ยื่น' ? doc.employeeAvatarUrl : sig?.avatarUrl)
        return <div className="documents-portrait-card documents-portrait-card--pending" key={stage}>{shown ? <img src={shown} alt={stageLabel} onClick={() => zoom(shown, sig?.name ?? doc.employee)} /> : <div className="documents-portrait-empty">•</div>}<b>{stageLabel}</b><small>{sig ? `${sig.name} · ${dateText(sig.date)}` : stage === 'ผู้ยื่น' ? `${doc.employee} · ${dateText(doc.date)}` : c.detail.waiting}</small></div>
      })}</div></section>
      <section className="dms-pm-create-section documents-detail-section"><h3>{c.detail.signature}</h3><div className="documents-signature-list">{(['ผู้ยื่น','ผู้จัดการแผนก','ผู้ประกอบการ','HR'] as SignatureStage[]).filter((stage) => doc.signatures?.[stage] && !(doc.status === 'rejected' && stage === rejectedStage)).map((stage) => {const sig=doc.signatures?.[stage];const stageLabel=stage==='ผู้ยื่น'?c.detail.submitted:stage==='ผู้ประกอบการ'?c.detail.executive:stage==='HR'?c.detail.hr:c.detail.manager;return <div className="documents-signature-card" key={stage}>{sig!.image?<div className="documents-signature-image"><img src={sig!.image} alt={`${c.detail.signature}: ${stageLabel}`}/></div>:<div className="documents-signature-image documents-signature-image--empty">{c.detail.confirmedNoSign ?? 'ยืนยันโดยไม่เซ็น'}</div>}<b>{stageLabel}</b><small>{sig!.name} · {dateText(sig!.date)}</small></div>})}</div></section>
    </div>
      {(canApprove || canCancel || canEdit) && <div className="documents-modal-actions documents-detail-actions documents-detail-footer">
        {canCancel && <button type="button" className="dms-back-btn documents-detail-cancel" onClick={onCancel}>{c.detail.cancel}</button>}
        {canEdit && <button type="button" className="dms-back-btn documents-detail-edit" onClick={onEdit}>{c.detail.edit ?? 'แก้ไขคำขอ'}</button>}
        {canApprove && <><button type="button" className="documents-reject documents-detail-reject" onClick={onReject}>{c.detail.reject}</button><button type="button" className="dms-create-btn documents-detail-approve" onClick={onSign}><FaPenNib /> {c.detail.signApproval}</button></>}
      </div>}
      {zoomAvatar && <div className="documents-avatar-lightbox" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setZoomAvatar(null) }}>
        <button type="button" className="modal-close documents-avatar-lightbox-close" aria-label={c.detail.close} onClick={() => setZoomAvatar(null)}>×</button>
        <img src={zoomAvatar.src} alt={zoomAvatar.name} />
        <strong>{zoomAvatar.name}</strong>
      </div>}
  </section></div>
}
