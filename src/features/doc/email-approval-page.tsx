import { useEffect, useState } from 'react'
import { request } from '../../services/api'
import './email-approval-page.css'

type Action = 'approve' | 'reject'
type Preview = {
  requestNo: string
  kind: string
  status: string
  submittedAt: string
  submitterName: string
  reason: string | null
  stage: string
}

function emailAction(): { token: string; action: Action } | null {
  const match = /^#email-approval\/([A-Za-z0-9_-]{43})\?action=(approve|reject)$/.exec(window.location.hash)
  return match ? { token: match[1]!, action: match[2] as Action } : null
}

const kindNames: Record<string, string> = {
  leave: 'คำขอลา', ot: 'คำขอทำงานล่วงเวลา', timefix: 'คำขอแก้ไขเวลา', outing: 'คำขอออกนอกสถานที่',
}

export default function EmailApprovalPage() {
  const [credentials] = useState(emailAction)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)

  useEffect(() => {
    if (!credentials) {
      setError('ลิงก์อนุมัติไม่ถูกต้อง')
      setLoading(false)
      return
    }
    // The token stays in memory and is removed from browser history after loading.
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`)
    let active = true
    request('/email-approval/preview', {
      method: 'POST', body: JSON.stringify({ token: credentials.token, action: credentials.action }),
    }).then((data) => { if (active) setPreview(data as Preview) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'ไม่สามารถตรวจสอบลิงก์ได้') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [credentials])

  const confirm = async () => {
    if (!credentials) return
    if (credentials.action === 'reject' && !note.trim()) {
      setError('กรุณาระบุเหตุผลที่ไม่อนุมัติ')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await request('/email-approval/confirm', {
        method: 'POST', body: JSON.stringify({ token: credentials.token, action: credentials.action, note: note.trim() }),
      })
      setComplete(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ไม่สามารถบันทึกผลได้')
    } finally {
      setSubmitting(false)
    }
  }

  return <main className="email-approval-shell">
    <section className="email-approval-card">
      <div className="email-approval-brand">Boswell DMS</div>
      <h1>{complete ? 'บันทึกผลเรียบร้อยแล้ว' : credentials?.action === 'approve' ? 'ยืนยันการอนุมัติ' : 'ยืนยันการปฏิเสธ'}</h1>
      {loading && <p>กำลังตรวจสอบลิงก์และสิทธิ์ผู้อนุมัติ…</p>}
      {!loading && error && <div className="email-approval-error" role="alert">{error}</div>}
      {!loading && preview && !complete && <>
        <p>ตรวจสอบข้อมูลเอกสารก่อนยืนยัน ระบบจะบันทึกผลเมื่อกดปุ่มยืนยันด้านล่าง</p>
        <dl className="email-approval-details">
          <div><dt>เลขที่เอกสาร</dt><dd>{preview.requestNo}</dd></div>
          <div><dt>ประเภทเอกสาร</dt><dd>{kindNames[preview.kind] ?? preview.kind}</dd></div>
          <div><dt>ผู้ยื่น</dt><dd>{preview.submitterName}</dd></div>
          <div><dt>วันที่ยื่น</dt><dd>{preview.submittedAt}</dd></div>
          <div><dt>สถานะปัจจุบัน</dt><dd>{preview.status}</dd></div>
          {preview.reason && <div><dt>รายละเอียด</dt><dd>{preview.reason}</dd></div>}
        </dl>
        {credentials?.action === 'reject' && <label className="email-approval-note">
          เหตุผลที่ปฏิเสธ
          <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={5000} rows={4} />
        </label>}
        <button className={credentials?.action === 'approve' ? 'approve' : 'reject'} onClick={confirm} disabled={submitting}>
          {submitting ? 'กำลังบันทึก…' : credentials?.action === 'approve' ? 'ยืนยันอนุมัติเอกสาร' : 'ยืนยันปฏิเสธเอกสาร'}
        </button>
      </>}
      {complete && <p>เอกสาร: {preview?.requestNo} · {credentials?.action === 'approve' ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว'}</p>}
    </section>
  </main>
}
