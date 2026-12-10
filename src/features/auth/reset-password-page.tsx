import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { request } from '../../services/api'
import './password-reset.css'

function tokenFromFragment(): string {
  const match = /^#password-reset\/([A-Za-z0-9_-]{43})$/.exec(window.location.hash)
  return match?.[1] ?? ''
}

export default function ResetPasswordPage() {
  const [token] = useState(tokenFromFragment)
  const [validating, setValidating] = useState(true)
  const [valid, setValid] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [complete, setComplete] = useState(false)

  useEffect(() => {
    if (!token) {
      setValid(false)
      setValidating(false)
      return
    }
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`)
    let active = true
    request('/auth/password-reset/preview', {
      method: 'POST', body: JSON.stringify({ token }),
    }).then((result) => { if (active) setValid((result as { valid?: boolean }).valid === true) })
      .catch(() => { if (active) setValid(false) })
      .finally(() => { if (active) setValidating(false) })
    return () => { active = false }
  }, [token])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน')
      return
    }
    if (password.length < 8 || password.length > 255) {
      setError(password.length < 8 ? 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' : 'รหัสผ่านยาวเกินกำหนด')
      return
    }
    setSaving(true)
    try {
      await request('/auth/password-reset/confirm', {
        method: 'POST', body: JSON.stringify({ token, password, confirmation }),
      })
      setComplete(true)
    } catch (reason) {
      setValid(false)
      setError(reason instanceof Error ? reason.message : 'ลิงก์รีเซ็ตไม่ถูกต้องหรือหมดอายุ')
    } finally {
      setSaving(false)
    }
  }

  return <main className="signin-page">
    <section className="password-reset-card">
      <div className="password-reset-brand">Boswell DMS</div>
      {validating ? <p>กำลังตรวจสอบลิงก์…</p>
        : complete ? <>
          <h1>เปลี่ยนรหัสผ่านสำเร็จ</h1>
          <p>ระบบออกจากระบบอุปกรณ์เดิมทั้งหมดแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่</p>
          <a className="signin-submit password-reset-link" href="/login">ไปหน้าเข้าสู่ระบบ</a>
        </>
          : !valid ? <>
            <h1>ลิงก์ใช้ไม่ได้หรือหมดอายุ</h1>
            <p>ขอลิงก์รีเซ็ตใหม่จากหน้า Forgot Password</p>
            <a className="signin-submit password-reset-link" href="/forgot-password">ขอลิงก์ใหม่</a>
          </>
            : <>
              <h1>ตั้งรหัสผ่านใหม่</h1>
              <p>ลิงก์นี้ใช้ได้ครั้งเดียวและหมดอายุภายใน 15 นาที</p>
              {error && <p className="password-reset-error" role="alert">{error}</p>}
              <form className="password-reset-form" onSubmit={submit}>
                <label className="signin-field">รหัสผ่านใหม่
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={255} autoComplete="new-password" required />
                </label>
                <label className="signin-field">ยืนยันรหัสผ่านใหม่
                  <input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} maxLength={255} autoComplete="new-password" required />
                </label>
                <small>รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร</small>
                <button className="signin-submit" disabled={saving}>{saving ? 'กำลังบันทึก…' : 'เปลี่ยนรหัสผ่าน'}</button>
              </form>
            </>}
    </section>
  </main>
}
