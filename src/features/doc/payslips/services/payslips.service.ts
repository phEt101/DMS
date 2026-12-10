import { apiUrlWithManagementCompany, managementCompanyHeaders, request } from '../../../../services/api'

export const OPEN_TAX_CERTIFICATES_KEY = 'dms-open-tax-certificates'

export type MyPayslip = {
  id: number
  year: number
  month: number
  note: string | null
  fileName: string
  fileSize: number
  viewedAt: string | null
  updatedAt: string
}

export type ManagedPayslipRow = {
  userId: number
  name: string
  email: string
  avatarUrl: string | null
  department: string | null
  payslipId: number | null
  fileName: string | null
  fileSize: number | null
  note: string | null
  viewedAt: string | null
  updatedAt: string | null
}

export type BulkResult = {
  saved: Array<{ file: string; employee: string }>
  failed: Array<{ file: string; reason: string }>
}

export type TaxCertificate = {
  id: number
  taxYear: number
  requestedAt: string | null
  requestReason: string | null
  fileName: string | null
  fileSize: number | null
  updatedAt: string | null
}

export type TaxCertificateNotification = {
  notificationId: number
  taxCertificateId: number
  taxYear: number
  requestReason: string | null
  employeeName: string
  createdAt: string
  isRead: boolean
}

export type ManagedTaxCertificateRow = Omit<TaxCertificate, 'id'> & {
  id: number | null
  userId: number
  name: string
  email: string
  department: string | null
}

export const payslipFileUrl = (id: number, download = false) =>
  apiUrlWithManagementCompany(`/payslips/${id}/file${download ? '?download=1' : ''}`)

export const payslipPreviewUrl = (id: number) => apiUrlWithManagementCompany(`/payslips/${id}/file?preview=1`)

export const taxCertificateFileUrl = (id: number, download = false) =>
  apiUrlWithManagementCompany(`/payslips/tax-certificates/${id}/file${download ? '?download=1' : ''}`)

export const taxCertificatePreviewUrl = (id: number) => apiUrlWithManagementCompany(`/payslips/tax-certificates/${id}/file?preview=1`)

export async function listMyPayslips(): Promise<MyPayslip[]> {
  return ((await request('/payslips/me')) as { data: MyPayslip[] }).data
}

export async function listMyTaxCertificates(): Promise<TaxCertificate[]> {
  return ((await request('/payslips/tax-certificates/me')) as { data: TaxCertificate[] }).data
}

export async function requestTaxCertificate(year: number, reason: string): Promise<void> {
  await request('/payslips/tax-certificates/request', { method: 'POST', body: JSON.stringify({ year, reason }) })
}

export async function listManagedTaxCertificates(year: number): Promise<ManagedTaxCertificateRow[]> {
  return ((await request(`/payslips/tax-certificates/manage?year=${year}`)) as { data: ManagedTaxCertificateRow[] }).data
}

export async function listTaxCertificateNotifications(companyId?: number): Promise<TaxCertificateNotification[]> {
  return ((await request('/payslips/tax-certificates/notifications', { headers: managementCompanyHeaders(companyId) })) as { data: TaxCertificateNotification[] }).data
}

export async function markTaxCertificateNotificationsRead(id?: number, companyId?: number): Promise<void> {
  await request('/payslips/tax-certificates/notifications/read', { method: 'POST', body: JSON.stringify(id === undefined ? {} : { id }), headers: managementCompanyHeaders(companyId) })
}

export async function uploadTaxCertificate(userId: number, year: number, file: File): Promise<void> {
  const body = new FormData()
  body.append('file', file)
  await request(`/payslips/tax-certificates/manage/${userId}?year=${year}`, { method: 'PUT', body })
}

export async function listManagedPayslips(year: number, month: number): Promise<ManagedPayslipRow[]> {
  return ((await request(`/payslips/manage?year=${year}&month=${month}`)) as { data: ManagedPayslipRow[] }).data
}

export async function uploadPayslip(userId: number, year: number, month: number, file: File, note: string): Promise<void> {
  const body = new FormData()
  body.append('note', note)
  body.append('file', file)
  await request(`/payslips/manage/${userId}?year=${year}&month=${month}`, { method: 'PUT', body })
}

export async function bulkUploadPayslips(year: number, month: number, files: File[]): Promise<BulkResult> {
  const body = new FormData()
  body.append('year', String(year))
  body.append('month', String(month))
  files.forEach((file) => body.append('files', file))
  return ((await request('/payslips/manage/bulk', { method: 'POST', body })) as { data: BulkResult }).data
}

export async function deletePayslip(id: number): Promise<void> {
  await request(`/payslips/manage/${id}`, { method: 'DELETE' })
}
