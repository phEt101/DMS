import { useEffect, useState } from 'react'

type Props = {
  open: boolean
  documentTitle: string
  documentNo: string
  documentKind: 'leave' | 'outing'
  initialFrom: string
  initialTo: string
  submitting: boolean
  onClose: () => void
  onConfirm: (data: { from: string; to: string; note: string }) => void
  copy: any
}

// โมดัลแก้ไขวันลา (เฉพาะ HR) — เช่น พนักงานยื่นพักร้อนไว้แล้วแต่มีธุระวันนั้น ให้ HR เลื่อนเป็นวันใหม่ได้
export default function DocLeaveDatesEditModal({ open, documentTitle, documentNo, documentKind, initialFrom, initialTo, submitting, onClose, onConfirm, copy: c }: Props) {
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [note, setNote] = useState('')
  useEffect(() => {
    if (open) { setFrom(initialFrom); setTo(initialTo); setNote('') }
  }, [open, initialFrom, initialTo])
  if (!open) return null
  const valid = Boolean(from && to && to >= from)
  const dateCopy = c.detail.editRequestDates ?? c.detail.editLeaveDates
  return <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose() }}>
    <section className="dms-modal dms-create-doc-modal documents-detail-modal documents-leave-edit-modal" role="dialog" aria-modal="true" aria-labelledby="leave-edit-title">
      <h2 className="dms-modal-title" id="leave-edit-title">{documentKind === 'outing' ? dateCopy.outingTitle : dateCopy.title}</h2>
      <p className="dms-modal-subtitle">{documentNo} · {documentTitle}</p>
      <button type="button" className="modal-close documents-detail-close" aria-label={c.detail.close} onClick={onClose} disabled={submitting}>×</button>
      <div className="dms-create-doc-body documents-detail-body documents-leave-edit-body">
        <div className="documents-leave-edit-date-grid">
          <label className="dms-form-field documents-leave-edit-field">
            <span className="dms-form-label">{c.fieldLabels.from}</span>
            <input className="dms-form-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="dms-form-field documents-leave-edit-field">
            <span className="dms-form-label">{c.fieldLabels.to}</span>
            <input className="dms-form-input" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>
        <label className="dms-form-field documents-leave-edit-note-field">
          <span className="dms-form-label">{dateCopy.note}</span>
          <input className="dms-form-input" value={note} maxLength={500} placeholder={dateCopy.notePlaceholder} onChange={(event) => setNote(event.target.value)} />
        </label>
        <p className="documents-edit-leave-help">{dateCopy.help}</p>
      </div>
      <div className="documents-leave-edit-footer">
        <button type="button" className="dms-back-btn documents-leave-edit-cancel" onClick={onClose} disabled={submitting}>{c.messages.cancel}</button>
        <button type="button" className="dms-create-btn documents-leave-edit-save" disabled={!valid || submitting} onClick={() => onConfirm({ from, to, note })}>
          {submitting ? dateCopy.saving : dateCopy.save}
        </button>
      </div>
    </section>
  </div>
}
