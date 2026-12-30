import { useEffect, useState } from 'react'
import LoginPage from './features/auth/page'
import { setCurrentLanguage } from './components/toast-provider'
import { useAuth } from './features/auth/hooks/use-auth'
import Sidebar from './layout/sidebar'
import Topbar from './layout/topbar'
import { getLocale } from './locales'
import { buildPages } from './services/routes/appRoutes'
import type { AuthUser } from './features/auth/types/auth.types'
import type { PageKey } from './services/routes/pageTypes'
import { canViewDepartmentModule } from './features/auth/permissions'
import { SystemLoading } from './components/system-loading'
import EmailApprovalPage from './features/doc/email-approval-page'
import ForgotPasswordPage from './features/auth/forgot-password-page'
import ResetPasswordPage from './features/auth/reset-password-page'
import LineLinkPage from './features/line/link-page'

const pathByPage: Record<PageKey, string> = {
  dashboard: '/dashboard',
  projects: '/projects',
  'projects-cm': '/projects/cm',
  'projects-cm-create': '/projects/cm/create',
  survey: '/survey',
  'sele-activity': '/sele/activity',
  'sele-activity-create': '/sele/activity/create',
  'sele-activity-pending': '/sele/activity/pending',
  'car-booking-calendar': '/car-booking/calendar',
  'car-booking-projects': '/car-booking/projects',
  'car-booking-hr-check': '/car-booking/hr-check',
  'car-booking-report': '/car-booking/report',
  'car-booking-vehicles': '/car-booking/vehicles',
  report: '/documents/report',
  'settings-user': '/settings/users',
  'settings-user-access': '/settings/user-access',
  'settings-roles': '/settings/access/roles',
  'settings-departments': '/settings/access/departments',
  'settings-permissions': '/settings/access/permissions',
  'settings-modules': '/settings/access/modules',
  'settings-companies': '/settings/access/companies',
  'settings-activity': '/settings/activity',
  'settings-sessions': '/settings/sessions',
  'documents': '/documents',
  'documents-all': '/documents/all',
  'documents-pending': '/documents/pending',
  'documents-ledger': '/documents/ledger',
  'documents-calendar': '/documents/calendar',
  'documents-employees': '/documents/employees',
  'documents-policy': '/documents/policy',
  'documents-flow-rules': '/documents/flow-rules',
  'documents-notifications': '/documents/notifications',
  'documents-payslips': '/documents/payslips',
  announcements: '/documents/announcements'
}

const moduleByPage: Record<PageKey, string> = {
  dashboard: 'dashboard',
  projects: 'projects',
  'projects-cm': 'projects_cm',
  'projects-cm-create': 'projects_cm',
  survey: 'survey',
  'sele-activity': 'sale_activity_report',
  'sele-activity-create': 'sale_activity_create',
  'sele-activity-pending': 'sale_activity_pending',
  'car-booking-calendar': 'car_booking_calendar',
  'car-booking-projects': 'car_booking_projects',
  'car-booking-hr-check': 'car_booking_hr_check',
  'car-booking-report': 'car_booking_report',
  'car-booking-vehicles': 'car_booking_vehicles',
  report: 'report',
  'settings-user': 'users',
  'settings-user-access': 'users',
  'settings-roles': 'roles',
  'settings-departments': 'departments',
  'settings-permissions': 'permissions',
  'settings-modules': 'modules',
  'settings-companies': 'companies',
  'settings-activity': 'activity_logs',
  'settings-sessions': 'activity_logs',
  'documents': 'documents',
  'documents-all': 'documents',
  'documents-pending': 'documents_pending',
  'documents-ledger': 'documents_ledger',
  'documents-calendar': 'documents_calendar',
  'documents-employees': 'documents_employees',
  'documents-policy': 'documents_policy',
  'documents-flow-rules': 'documents_flow_rules',
  'documents-notifications': 'documents_notifications',
  'documents-payslips': 'documents_payslips',
  announcements: 'announcements'
}

const pageOrder = Object.keys(pathByPage) as PageKey[]

function canAccessPage(user: AuthUser, page: PageKey) {
  if (page === 'sele-activity-pending') {
    const role = user.role.name.trim().toLowerCase()
    const department = user.department?.trim()
    if (role !== 'admin' && !(role === 'manager' && department === 'Sales Div.') && department !== 'Deputy Managing Director') return false
  }
  return canViewDepartmentModule(user, moduleByPage[page])
}

function firstAccessiblePage(user: AuthUser): PageKey | null {
  return pageOrder.find((page) => canAccessPage(user, page)) ?? null
}

function pageFromPath(pathname: string): PageKey {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (normalized === '/announcements') return 'announcements'
  if (/^\/projects\/cm\/[A-Za-z0-9_-]+$/.test(normalized)) return 'projects-cm'
  if (/^\/projects\/[A-Za-z0-9_-]{43}$/.test(normalized)) return 'projects'
  return (Object.entries(pathByPage).find(([, path]) => path === normalized)?.[0] as PageKey | undefined) ?? 'dashboard'
}

function pathMatchesPage(pathname: string, page: PageKey) {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return normalized === pathByPage[page]
    || (page === 'projects' && /^\/projects\/[A-Za-z0-9_-]{43}$/.test(normalized))
    || (page === 'projects-cm' && /^\/projects\/cm\/[A-Za-z0-9_-]+$/.test(normalized))
}

function AuthenticatedApp() {
  const { user, isLoading, logout } = useAuth()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [language, setLanguage] = useState<'th' | 'en'>('th')
  // แจ้งภาษาปัจจุบันให้ toast provider แปลข้อความ error จาก server ให้ถูกภาษา
  setCurrentLanguage(language)
  const [activeItem, setActiveItem] = useState<PageKey>(() => pageFromPath(window.location.pathname))
  const translations = getLocale(language)
  const handleNavigate = (item: PageKey) => {
    if (user && canAccessPage(user, item)) {
      setActiveItem(item)
      if (window.location.pathname !== pathByPage[item]) window.history.pushState({}, '', pathByPage[item])
    }
    setMobileOpen(false)
  }
  const pages = buildPages(translations, language, handleNavigate)
  useEffect(() => {
    if (isLoading) return
    if (!user) {
      setActiveItem('dashboard')
      if (window.location.pathname !== '/login') window.history.replaceState({}, '', '/login')
      return
    }

    const syncFromUrl = () => {
      const requestedPage = pageFromPath(window.location.pathname)
      const nextPage = canAccessPage(user, requestedPage)
        ? requestedPage
        : firstAccessiblePage(user)

      if (!nextPage) return
      setActiveItem(nextPage)
      if (!pathMatchesPage(window.location.pathname, nextPage)) {
        window.history.replaceState({}, '', pathByPage[nextPage])
      }
    }
    window.addEventListener('popstate', syncFromUrl)
    syncFromUrl()
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [isLoading, user])

  if (isLoading) {
    return <SystemLoading language={language} logoUrl={user?.company?.logoUrl} />
  }

  if (!user) {
    return (
      <LoginPage
        translations={translations}
        language={language}
        onLanguageToggle={() => setLanguage((value) => (value === 'th' ? 'en' : 'th'))}
      />
    )
  }

  const canAccessActivePage = canAccessPage(user, activeItem)

  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <Sidebar translations={translations} collapsed={collapsed} mobileOpen={mobileOpen} activeItem={activeItem} onNavigate={handleNavigate} onClose={() => setMobileOpen(false)} onToggle={() => setCollapsed((value) => !value)} />
    <div className="app-main">
      <Topbar user={user} translations={translations} language={language} onLanguageToggle={() => setLanguage((value) => (value === 'th' ? 'en' : 'th'))} onMenuClick={() => setMobileOpen(true)} onNavigate={handleNavigate} onLogout={logout} />
      <main className="page-placeholder">{canAccessActivePage
        ? pages[activeItem]
        : <section className="feature-page"><h1>ไม่มีสิทธิ์เข้าถึงหน้านี้</h1></section>}
      </main>
    </div>
  </div>
}

export default function App() {
  if (window.location.hash.startsWith('#email-approval/')) return <EmailApprovalPage />
  if (window.location.hash.startsWith('#password-reset/')) return <ResetPasswordPage />
  if (window.location.pathname === '/forgot-password') return <ForgotPasswordPage />
  if (window.location.pathname === '/line/link') return <LineLinkPage />
  return <AuthenticatedApp />
}
