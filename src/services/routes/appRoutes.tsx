import DashboardPage from '../../features/dashboard/page'
import ProjectsPage from '../../features/projects/page'
import CmProjectsPage from '../../features/projects/cm/page'
import CmCreatePage from '../../features/projects/cm/create'
import SurveyPage from '../../features/projects/survey/page'
import SaleActivityPage from '../../features/sale_activity/page'
import CarBookingPage from '../../features/car_booking/page'
import ReportPage from '../../features/doc/report/page'
import SettingsAccessPage from '../../features/settings/access/page'
import SettingsUsersPage from '../../features/settings/users/page'
import SettingsUserAccessPage from '../../features/settings/users/user-access-page'
import SettingsActivityPage from '../../features/settings/activity/page'
import SettingsSessionsPage from '../../features/settings/sessions/page'
import type { Language, Translations } from '../../locales'
import DocumentPage from '../../features/doc/page'
import PayslipsPage from '../../features/doc/payslips/page'
import AnnouncementsPage from '../../features/doc/announcements/page'
import type { PageKey } from './pageTypes'

export function buildPages(translations: Translations, language: Language, onNavigate?: (page: PageKey) => void) {
  return {
    dashboard: <DashboardPage translations={translations} onNavigate={onNavigate} />,
    projects: <ProjectsPage translations={translations} language={language} />,
    'projects-cm': <CmProjectsPage translations={translations} language={language} />,
    'projects-cm-create': <CmCreatePage translations={translations} language={language} />,
    survey: <SurveyPage translations={translations} language={language} />,
    'sele-activity': <SaleActivityPage translations={translations} language={language} />,
    'sele-activity-create': <SaleActivityPage translations={translations} language={language} mode="create" />,
    'sele-activity-pending': <SaleActivityPage translations={translations} language={language} mode="pending" />,
    'car-booking-calendar': <CarBookingPage translations={translations} language={language} mode="calendar" onNavigate={onNavigate} />,
    'car-booking-projects': <CarBookingPage translations={translations} language={language} mode="projects" onNavigate={onNavigate} />,
    'car-booking-hr-check': <CarBookingPage translations={translations} language={language} mode="hr-check" onNavigate={onNavigate} />,
    'car-booking-report': <CarBookingPage translations={translations} language={language} mode="report" onNavigate={onNavigate} />,
    'car-booking-vehicles': <CarBookingPage translations={translations} language={language} mode="vehicles" onNavigate={onNavigate} />,
    report: <ReportPage translations={translations} language={language} />,
    'settings-user': <SettingsUsersPage translations={translations} />,
    'settings-user-access': <SettingsUserAccessPage translations={translations} />,
    'settings-roles': <SettingsAccessPage translations={translations} section="roles" />,
    'settings-departments': <SettingsAccessPage translations={translations} section="departments" />,
    'settings-permissions': <SettingsAccessPage translations={translations} section="permissions" />,
    'settings-modules': <SettingsAccessPage translations={translations} section="modules" />,
    'settings-companies': <SettingsAccessPage translations={translations} section="companies" />,
    'settings-activity': <SettingsActivityPage translations={translations} language={language} />,
    'settings-sessions': <SettingsSessionsPage translations={translations} language={language} />,
    documents: <DocumentPage translations={translations} language={language} view="all" />,
    'documents-all': <DocumentPage translations={translations} language={language} view="all" />,
    'documents-pending': <DocumentPage translations={translations} language={language} view="pending" />,
    'documents-ledger': <DocumentPage translations={translations} language={language} view="ledger" />,
    'documents-calendar': <DocumentPage translations={translations} language={language} view="calendar" />,
    'documents-employees': <DocumentPage translations={translations} language={language} view="employees" />,
    'documents-policy': <DocumentPage translations={translations} language={language} view="policy" />,
    'documents-flow-rules': <DocumentPage translations={translations} language={language} view="flowRules" />,
    'documents-notifications': <DocumentPage translations={translations} language={language} view="notifications" />,
    'documents-payslips': <PayslipsPage translations={translations} language={language} />,
    announcements: <AnnouncementsPage translations={translations} language={language} />
  }
}
