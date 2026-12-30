import { useEffect, useState } from 'react'
import { getLocale } from '../../locales'
import LoginPage from '../auth/page'
import { useAuth } from '../auth/hooks/use-auth'
import { request } from '../../services/api'

export default function LineLinkPage() {
  const { user } = useAuth()
  const [language, setLanguage] = useState<'th' | 'en'>('th')
  const [error, setError] = useState('')
  const [completing, setCompleting] = useState(false)
  const [completed, setCompleted] = useState(false)
  const translations = getLocale(language)

  useEffect(() => {
    if (!user || completing || completed || error) return
    let active = true
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 15_000)
    setCompleting(true)
    void request('/line/login/complete', {
      method: 'POST',
      signal: controller.signal,
    }).then(() => {
      if (!active) return
      setCompleted(true)
      window.setTimeout(() => window.location.assign('/dashboard'), 500)
    }).catch((reason: unknown) => {
      if (!active) return
      setError(reason instanceof DOMException && reason.name === 'AbortError'
        ? 'การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง'
        : reason instanceof Error ? reason.message : 'ไม่สามารถแนบ LINE UID เข้าบัญชี DMS ได้')
      setCompleting(false)
    })
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [completed, error, user])

  if (completing || completed) {
    return (
      <main className="signin-page">
        <section className="signin-card" style={{ margin: 'auto', maxWidth: 520 }}>
          <h2>{completed ? 'เชื่อมต่อบัญชีสำเร็จ' : 'กำลังเชื่อมต่อบัญชี DMS'}</h2>
          <p>{completed
            ? 'กำลังเปิดระบบ DMS ให้คุณอัตโนมัติ'
            : 'กรุณารอสักครู่ ระบบกำลังแนบ LINE UID กับบัญชีของคุณ'}</p>
        </section>
      </main>
    )
  }

  if (!user) {
    return (
      <LoginPage
        translations={translations}
        language={language}
        onLanguageToggle={() => setLanguage((value) => value === 'th' ? 'en' : 'th')}
      />
    )
  }

  return (
    <main className="signin-page">
      <section className="signin-card" style={{ margin: 'auto', maxWidth: 520 }}>
        <h2>เข้าสู่ระบบ DMS</h2>
        <p>{error || 'กรุณาเข้าสู่ระบบ DMS เพื่อเชื่อมบัญชี LINE ของคุณ'}</p>
        {error && (
          <button type="button" className="primary-button" onClick={() => window.location.reload()}>
            ลองใหม่
          </button>
        )}
      </section>
    </main>
  )
}
