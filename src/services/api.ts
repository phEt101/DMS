// Derive API prefix. Default to path so Vite dev server proxy works.
const RAW_API_PREFIX = import.meta.env.VITE_API_URL ?? '/boswell-api/v1'
let API_PREFIX = RAW_API_PREFIX
const MANAGEMENT_COMPANY_KEY = 'dms-management-company-id'

// localStorage (not sessionStorage): the selected company must stay consistent across tabs.
export function getManagementCompanyId(): number | null {
  if (typeof window === 'undefined') return null
  const rawId = window.localStorage.getItem(MANAGEMENT_COMPANY_KEY)
  if (!rawId) return null
  const companyId = Number(rawId)
  return Number.isSafeInteger(companyId) && companyId > 0 ? companyId : null
}

export function setManagementCompanyId(companyId: number | null): void {
  if (typeof window === 'undefined') return
  if (companyId === null) window.localStorage.removeItem(MANAGEMENT_COMPANY_KEY)
  else window.localStorage.setItem(MANAGEMENT_COMPANY_KEY, String(companyId))
}

/** Headers for API calls that use fetch directly instead of request(). */
export function managementCompanyHeaders(companyIdOverride?: number): Record<string, string> {
  const companyId = companyIdOverride ?? getManagementCompanyId()
  return companyId === null ? {} : { 'X-Management-Company-Id': String(companyId) }
}

/** Browser navigations (download links, previews) cannot set request headers. */
export function apiUrlWithManagementCompany(path: string): string {
  const url = apiUrl(path)
  const companyId = getManagementCompanyId()
  if (companyId === null || typeof window === 'undefined') return url
  const contextualUrl = new URL(url, window.location.origin)
  contextualUrl.searchParams.set('__companyContext', String(companyId))
  return contextualUrl.toString()
}

// In dev, developers sometimes set VITE_API_URL to the dev server origin (e.g. http://127.0.0.1:5137/boswell-api/v1)
// If that happens and the origin matches the current page (same host/port), requests end up sent to Vite itself
// instead of the backend. Prefer using the backend port 3000 in that case while keeping production behavior.
if (import.meta.env.DEV) {
  try {
    // If RAW_API_PREFIX is an absolute URL and its origin matches window.location, rewrite to port 3000
    if (RAW_API_PREFIX.startsWith('http')) {
      const url = new URL(RAW_API_PREFIX)
      if (typeof window !== 'undefined' && url.hostname === window.location.hostname && String(url.port) === String(window.location.port)) {
        // replace port with backend default 3000, preserve protocol and pathname
        API_PREFIX = `${url.protocol}//${url.hostname}:3000${url.pathname.replace(/\/$/, '')}`
      }
    }
    // ensure no trailing slash for consistency
    if (API_PREFIX.endsWith('/')) API_PREFIX = API_PREFIX.replace(/\/$/, '')
  } catch (err) {
    // fallback: keep RAW_API_PREFIX
    API_PREFIX = RAW_API_PREFIX
  }
}

export function apiUrl(path: string) {
  return path.startsWith('http') ? path : `${API_PREFIX}${path}`
}

// แปลข้อความ error จาก server ให้เป็นภาษาไทย/อังกฤษ ตามภาษาที่ระบบใช้อยู่
const ERROR_TRANSLATIONS: Record<string, { th: string; en: string }> = {
  'Invalid or expired session': { th: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง', en: 'Invalid or expired session' },
}
const COMPANY_MODULE_DISABLED_ERROR = 'This module is disabled for the selected company'
export function isCompanyModuleDisabledError(error: unknown): boolean {
  const text = typeof error === 'string' ? error : error instanceof Error ? error.message : ''
  return text.trim().toLowerCase() === COMPANY_MODULE_DISABLED_ERROR.toLowerCase()
}

export function translateServerErrorMessage(message: unknown, language: 'th' | 'en' = 'th'): string {
  const text = typeof message === 'string' ? message : message instanceof Error ? message.message : ''
  const entry = text ? Object.entries(ERROR_TRANSLATIONS).find(([key]) => text.toLowerCase() === key.toLowerCase()) : undefined
  return entry ? entry[1][language] : text
}

export async function request(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  for (const [key, value] of Object.entries(managementCompanyHeaders())) {
    if (!headers.has(key)) headers.set(key, value)
  }
  let body: any = options.body

  // If body is present and is not FormData, treat it as JSON and stringify it.
  if (body && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
    if (typeof body !== 'string') {
      try {
        body = JSON.stringify(body)
      } catch (err) {
        // fallback: leave as-is so fetch can attempt to send it
      }
    }
  }

  const url = apiUrl(path)
  const response = await fetch(url, {
    ...options,
    headers,
    body,
    credentials: "include",
  });

  if (!response.ok) {
    // attempt to parse JSON, otherwise fallback to text for better debugging
    let parsed: any = null
    let text: string | null = null
    try {
      parsed = await response.json()
    } catch (err) {
      try { text = await response.text() } catch (e) { text = null }
    }
    // prefer common error fields from backend, fallback to text or status
    const errMsg = parsed?.error ?? parsed?.message ?? (typeof parsed === 'string' ? parsed : null) ?? text ?? `Request failed: ${response.status}`
    // `/auth/me` is the initial session probe. A first visit normally has no
    // cookie yet, so 401 is an expected anonymous state rather than an error.
    if (!(path === '/auth/me' && response.status === 401)) {
      console.error('API request failed', { url, status: response.status, body: parsed ?? text })
    }
    const err = new Error(errMsg)
    ;(err as any).status = response.status
    ;(err as any).body = parsed ?? text
    throw err
  }

  if (response.status === 204) return null
  return response.json()
}
