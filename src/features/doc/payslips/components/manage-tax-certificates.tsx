import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { FaDownload, FaEye, FaMagnifyingGlass, FaUpload } from 'react-icons/fa6'
import { PaginationFooter } from '../../../../components/pagination-footer'
import { useToast } from '../../../../components/toast-provider'
import {
  listManagedTaxCertificates, taxCertificateFileUrl, taxCertificatePreviewUrl, uploadTaxCertificate,
  type ManagedTaxCertificateRow,
} from '../services/payslips.service'
import PayslipFilePreviewDialog from './payslip-file-preview-dialog'
import { canPreviewPayslip, formatFileSize, MAX_PAYSLIP_BYTES, type PayslipsSharedProps } from './payslips.utils'

export default function ManageTaxCertificates({ copy, paginationLabels, locale, errorText }: PayslipsSharedProps) {
  const { showToast } = useToast()
  const [year, setYear] = useState(new Date().getFullYear() - 1)
  const [rows, setRows] = useState<ManagedTaxCertificateRow[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'requested' | 'available' | 'not-requested'>('all')
  const [loading, setLoading] = useState(true)
  const [busyUser, setBusyUser] = useState<number | null>(null)
  const [previewItem, setPreviewItem] = useState<ManagedTaxCertificateRow | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingUserRef = useRef<number | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setRows(await listManagedTaxCertificates(year)) }
    catch (error) { setRows([]); showToast(errorText(error), 'error') }
    finally { setLoading(false) }
  }, [year, errorText, showToast])
  useEffect(() => { void load() }, [load])

  const years = Array.from({ length: 11 }, (_, index) => new Date().getFullYear() - index)
  const yearLabel = (value: number) => new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(new Date(value, 0, 1))
  const filteredRows = rows.filter((row) => {
    const matchesSearch = [row.name, row.email, row.department, row.requestReason]
      .some((value) => value?.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)))
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'available' && Boolean(row.fileName))
      || (statusFilter === 'requested' && Boolean(row.requestedAt) && !row.fileName)
      || (statusFilter === 'not-requested' && !row.requestedAt && !row.fileName)
    return matchesSearch && matchesStatus
  })
  const totalPages = Math.max(Math.ceil(filteredRows.length / pageSize), 1)
  const pageSafe = Math.max(1, Math.min(page, totalPages))
  const pagedRows = filteredRows.slice((pageSafe - 1) * pageSize, pageSafe * pageSize)
  const requestedCount = rows.filter((row) => row.requestedAt && !row.fileName).length
  const uploadFor = (row: ManagedTaxCertificateRow) => {
    pendingUserRef.current = row.userId
    inputRef.current?.click()
  }

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    const userId = pendingUserRef.current
    event.target.value = ''
    if (!file || userId === null) return
    if (file.size === 0 || file.size > MAX_PAYSLIP_BYTES || !/\.(pdf|jpe?g|png)$/i.test(file.name)) {
      showToast(copy.taxFileLimit, 'error')
      return
    }
    setBusyUser(userId)
    try {
      await uploadTaxCertificate(userId, year, file)
      showToast(copy.taxUploaded, 'success')
      await load()
    } catch (error) { showToast(errorText(error), 'error') }
    finally { setBusyUser(null) }
  }

  return (
    <>
      <div className="payslips-stats tax-certificates-stats">
        <div><span>{copy.statTotal}</span><b>{rows.length}</b></div>
        <div className="is-pending"><span>{copy.taxRequestedCount}</span><b>{requestedCount}</b></div>
        <div className="is-sent"><span>{copy.taxAvailable}</span><b>{rows.filter((row) => row.fileName).length}</b></div>
      </div>
      <div className="documents-tools tax-certificates-toolbar">
        <label>
          <span>{copy.taxYear}</span>
          <select value={year} onChange={(event) => { setYear(Number(event.target.value)); setPage(1) }} aria-label={copy.taxYear}>
            {years.map((value) => <option key={value} value={value}>{yearLabel(value)}</option>)}
          </select>
        </label>
        <label className="payslips-search">
          <FaMagnifyingGlass aria-hidden="true" />
          <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder={copy.taxSearch} aria-label={copy.taxSearch} />
        </label>
        <label className="tax-certificates-status-filter">
          <span>{copy.taxStatusFilter}</span>
          <select value={statusFilter} onChange={(event) => {
            const value = event.target.value
            if (value === 'all' || value === 'requested' || value === 'available' || value === 'not-requested') {
              setStatusFilter(value)
              setPage(1)
            }
          }} aria-label={copy.taxStatusFilter}>
            <option value="all">{copy.taxFilterAll}</option>
            <option value="requested">{copy.taxFilterRequested}</option>
            <option value="available">{copy.taxFilterAvailable}</option>
            <option value="not-requested">{copy.taxFilterNotRequested}</option>
          </select>
        </label>
        <span className="payslips-hint">{copy.taxFileLimit}</span>
      </div>
      <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={(event) => void onFile(event)} />
      <div className="payslips-table-wrap">
        <table className="payslips-table">
          <thead><tr>
            <th>{copy.colEmployee}</th><th>{copy.colDepartment}</th><th>{copy.colStatus}</th><th>{copy.taxReason}</th><th>{copy.colFile}</th><th>{copy.colActions}</th>
          </tr></thead>
          <tbody>
            {pagedRows.map((row) => {
              const status = row.fileName ? copy.taxAvailable : row.requestedAt ? copy.taxRequested : copy.taxNotRequested
              return <tr key={row.userId}>
                <td data-label={copy.colEmployee}><div className="payslips-employee"><span><strong>{row.name}</strong><small>{row.email}</small></span></div></td>
                <td data-label={copy.colDepartment}>{row.department ?? '-'}</td>
                <td data-label={copy.colStatus}><span className={`documents-pill ${row.fileName ? 'is-approved' : row.requestedAt ? 'is-pending' : ''}`}>{status}</span>
                  {row.requestedAt && !row.fileName && <small>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(row.requestedAt))}</small>}
                </td>
                <td data-label={copy.taxReason}>{row.requestReason ?? '-'}</td>
                <td data-label={copy.colFile}>{row.fileName ? <>{row.fileName}<small>{formatFileSize(row.fileSize ?? 0)}</small></> : '-'}</td>
                <td data-label={copy.colActions} className="payslips-actions">
                  <button type="button" className="payslip-action" disabled={busyUser === row.userId} onClick={() => uploadFor(row)}>
                    <FaUpload /> {row.fileName ? copy.replace : copy.upload}
                  </button>
                  {row.fileName && row.id !== null && <>
                    {canPreviewPayslip(row.fileName) && <button type="button" className="payslip-action" onClick={() => setPreviewItem(row)}><FaEye /> {copy.preview}</button>}
                    <a className="payslip-action" href={taxCertificateFileUrl(row.id, true)}><FaDownload /> {copy.download}</a>
                  </>}
                </td>
              </tr>
            })}
            {!loading && filteredRows.length === 0 && <tr><td colSpan={6} className="payslips-table-empty">{rows.length === 0 ? copy.noEmployees : copy.taxNoResults}</td></tr>}
          </tbody>
        </table>
      </div>
      {!loading && filteredRows.length > 0 && <PaginationFooter
        page={pageSafe}
        pageSize={pageSize}
        total={filteredRows.length}
        labels={paginationLabels}
        onPageChange={(nextPage) => setPage(Math.max(1, Math.min(nextPage, totalPages)))}
        onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
      />}
      {previewItem && previewItem.id !== null && <PayslipFilePreviewDialog
        url={taxCertificatePreviewUrl(previewItem.id)}
        fileName={previewItem.fileName ?? ''}
        closeLabel={copy.close}
        onClose={() => setPreviewItem(null)}
      />}
    </>
  )
}
