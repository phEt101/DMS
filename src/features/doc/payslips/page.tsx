import { useCallback, useEffect, useState } from 'react'
import type { Language, Translations } from '../../../locales'
import { isCompanyModuleDisabledError, translateServerErrorMessage } from '../../../services/api'
import { useAuth } from '../../auth/hooks/use-auth'
import { hasPermission } from '../../auth/permissions'
import { FaFileLines } from 'react-icons/fa6'
import ManagePayslips from './components/manage-payslips'
import MyPayslips from './components/my-payslips'
import MyTaxCertificates from './components/my-tax-certificates'
import { OPEN_TAX_CERTIFICATES_KEY } from './services/payslips.service'
import './payslips.css'

type Tab = 'mine' | 'manage'
type MyDocumentTab = 'payslips' | 'tax'

export default function PayslipsPage({ translations, language }: { translations: Translations; language: Language }) {
  const copy = (translations.features as any).payslips as Record<string, string>
  const filters = (translations.features as any).documentManagement.filters
  const paginationLabels = {
    previous: filters.previous,
    next: filters.next,
    page: filters.page,
    perPage: filters.perPage,
  }
  const { user } = useAuth()
  const locale = language === 'th' ? 'th-TH' : 'en-US'
  const canManage = Boolean(user && (
    user.isSystemAdmin
    || (String(user.department ?? '').trim().toLowerCase() === 'hr div.' && hasPermission(user, 'จัดการสลิปเงินเดือน'))
  ))
  const [tab, setTab] = useState<Tab>('mine')
  const [myDocumentTab, setMyDocumentTab] = useState<MyDocumentTab>('payslips')
  const [openTaxRequests, setOpenTaxRequests] = useState(false)
  const [taxRequestOpen, setTaxRequestOpen] = useState(false)
  useEffect(() => {
    const openTaxManagement = () => {
      setTab('manage')
      setOpenTaxRequests(true)
    }
    window.addEventListener('dms:open-tax-certificates', openTaxManagement)
    if (sessionStorage.getItem(OPEN_TAX_CERTIFICATES_KEY) === '1') {
      sessionStorage.removeItem(OPEN_TAX_CERTIFICATES_KEY)
      openTaxManagement()
    }
    return () => window.removeEventListener('dms:open-tax-certificates', openTaxManagement)
  }, [])

  const periodLabel = useCallback(
    (year: number, month: number) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1)),
    [locale],
  )
  const errorText = (error: unknown) => isCompanyModuleDisabledError(error) ? '' : translateServerErrorMessage(error, language) || copy.loadError
  const sharedProps = { copy, paginationLabels, locale, periodLabel, errorText }

  return (
    <section className="feature-page feature-page--wide documents-page payslips-page">
      <p className="feature-kicker">{translations.sidebar.items.documents}</p>
      <div className="documents-heading">
        <div>
          <h1>{copy.title}</h1>
          <span>{copy.subtitle}</span>
        </div>
        {tab === 'mine' && myDocumentTab === 'tax' && <button type="button" className="documents-primary" onClick={() => setTaxRequestOpen(true)}>
          <FaFileLines aria-hidden="true" /> {copy.taxRequest}
        </button>}
      </div>

      {canManage && (
        <div className="documents-notification-tabs payslips-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'mine'} aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>{copy.tabMine}</button>
          <button type="button" role="tab" aria-selected={tab === 'manage'} aria-pressed={tab === 'manage'} onClick={() => setTab('manage')}>{copy.tabManage}</button>
        </div>
      )}

      {(tab === 'mine' || !canManage) && <>
        <div className="documents-notification-tabs payslips-tabs" role="tablist" aria-label={copy.myDocumentsTabs}>
          <button type="button" role="tab" aria-selected={myDocumentTab === 'payslips'} aria-pressed={myDocumentTab === 'payslips'} onClick={() => setMyDocumentTab('payslips')}>{copy.tabMyPayslips}</button>
          <button type="button" role="tab" aria-selected={myDocumentTab === 'tax'} aria-pressed={myDocumentTab === 'tax'} onClick={() => setMyDocumentTab('tax')}>{copy.tabMyTax}</button>
        </div>
        {myDocumentTab === 'payslips'
          ? <MyPayslips {...sharedProps} />
          : <MyTaxCertificates {...sharedProps} open={taxRequestOpen} onClose={() => setTaxRequestOpen(false)} />}
      </>}

      {tab === 'manage' && canManage && <ManagePayslips
          key={openTaxRequests ? 'tax-certificates' : 'payslips'}
          {...sharedProps}
          initialView={openTaxRequests ? 'tax' : 'payslips'}
        />}
    </section>
  )
}
