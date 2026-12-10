import { useState } from 'react'
import type { FormEvent } from 'react'
import { request } from '../../services/api'
import './password-reset.css'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSending(true)
    try {
      await request('/auth/password-reset/request', {
        method: 'POST', body: JSON.stringify({ email: email.trim() }),
      })
      setSubmitted(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ส่งคำขอไม่ได้ กรุณาลองใหม่ภายหลัง')
    } finally {
      setSending(false)
    }
  }

  return <main className="signin-page">
    <section className="password-reset-card">
      <div className="password-reset-brand">Boswell DMS</div>
      {submitted ? <>
        <h1>ตรวจสอบอีเมลของคุณ</h1>
        <p>หากมีบัญชี Boswell DMS ที่ใช้งานได้ตรงกับอีเมลนี้ เราจะส่งลิงก์รีเซ็ตรหัสผ่านให้ ลิงก์มีอายุ 15 นาที</p>
      </> : <>
        <h1>ลืมรหัสผ่าน</h1>
        <p>กรอกอีเมลบริษัทของคุณ หากบัญชีใช้งานได้ เราจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่</p>
        {error && <p className="password-reset-error" role="alert">{error}</p>}
        <form className="password-reset-form" onSubmit={submit}>
          <label className="signin-field">อีเมลบริษัท
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" maxLength={255} required />
          </label>
          <button className="signin-submit" disabled={sending}>{sending ? 'กำลังส่ง…' : 'ส่งลิงก์รีเซ็ตรหัสผ่าน'}</button>
        </form>
      </>}
      <a className="password-reset-back" href="/login">กลับหน้าเข้าสู่ระบบ</a>
    </section>
  </main>
}
