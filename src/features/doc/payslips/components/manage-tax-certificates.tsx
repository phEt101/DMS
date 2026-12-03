import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { FaDownload, FaEye, FaFilter, FaMagnifyingGlass, FaUpload } from 'react-icons/fa6'
import { PaginationFooter } from '../../../../components/pagination-footer'
import { useToast } from '../../../../components/toast-provider'
import {
  listManagedTaxCertificates, taxCertificateFileUrl, taxCertificatePreviewUrl, uploadTaxCertificate,
  type BulkResult, type ManagedTaxCertificateRow,
} from '../services/payslips.service'
import PayslipFilePreviewDialog from './payslip-file-preview-dialog'
import { canPreviewPayslip, fill, formatFileSize, MAX_PAYSLIP_BYTES, type PayslipsSharedProps } from './payslips.utils'

type TaxCertificateStatusFilter = 'all' | 'requested' | 'available' | 'not-requested'

const normalizeEmployeeKey = (value: string) => value.normalize('NFC').trim().toLowerCase().replace(/[_\s]+/g, ' ')

export default function ManageTaxCertificates({ copy, paginationLabels, locale, errorText }: PayslipsSharedProps) {
  const { showToast } = useToast()
  const [year, setYear] = useState(new Date().getFullYear() - 1)
  const [rows, setRows] = useState<ManagedTaxCertificateRow[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<TaxCertificateStatusFilter>('all')
  const [department, setDepartment] = useState('all')
  const [employee, setEmployee] = useState('all')
  const [draftStatusFilter, setDraftStatusFilter] = useState<TaxCertificateStatusFilter>('all')
  const [draftDepartment, setDraftDepartment] = useState('all')
  const [draftEmployee, setDraftEmployee] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busyUser, setBusyUser] = useState<number | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null)
  const [previewItem, setPreviewItem] = useState<ManagedTaxCertificateRow | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const bulkInputRef = useRef<HTMLInputElement>(null)
  const pendingUserRef = useRef<number | null>(null)
  const filterWrapRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setRows(await listManagedTaxCertificates(year)) }
    catch (error) { setRows([]); showToast(errorText(error), 'error') }
    finally { setLoading(false) }
  }, [year, errorText, showToast])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!filterOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!filterWrapRef.current?.contains(event.target as Node)) setFilterOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [filterOpen])

  const years = Array.from({ length: 11 }, (_, index) => new Date().getFullYear() - index)
  const yearLabel = (value: number) => new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(new Date(value, 0, 1))
  const departmentOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.department).filter((value): value is string => Boolean(value))).values()).sort((a, b) => a.localeCompare(b)),
    [rows],
  )
  const searchTerm = search.trim().toLocaleLowerCase(locale)
  const filteredRows = rows.filter((row) => {
    const matchesSearch = !searchTerm || [row.name, row.email, row.department, row.requestReason]
      .some((value) => value?.toLocaleLowerCase(locale).includes(searchTerm))
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'available' && Boolean(row.fileName))
      || (statusFilter === 'requested' && Boolean(row.requestedAt) && !row.fileName)
      || (statusFilter === 'not-requested' && !row.requestedAt && !row.fileName)
    const matchesDepartment = department === 'all' || row.department === department
    const matchesEmployee = employee === 'all' || String(row.userId) === employee
    return matchesSearch && matchesStatus && matchesDepartment && matchesEmployee
  })
  const totalPages = Math.max(Math.ceil(filteredRows.length / pageSize), 1)
  const pageSafe = Math.max(1, Math.min(page, totalPages))
  const pagedRows = filteredRows.slice((pageSafe - 1) * pageSize, pageSafe * pageSize)
  const requestedCount = rows.filter((row) => row.requestedAt && !row.fileName).length
  const activeFilterCount = Number(statusFilter !== 'all') + Number(department !== 'all') + Number(employee !== 'all')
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

  const onBulkFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    setBulkBusy(true)
    const result: BulkResult = { saved: [], failed: [] }
    const employeeByKey = new Map<string, ManagedTaxCertificateRow[]>()
    const addKey = (key: string, row: ManagedTaxCertificateRow) => {
      const matches = employeeByKey.get(key) ?? []
      if (!matches.some((match) => match.userId === row.userId)) matches.push(row)
      employeeByKey.set(key, matches)
    }
    for (const row of rows) {
      const email = normalizeEmployeeKey(row.email)
      addKey(email, row)
      addKey(email.split('@')[0] ?? email, row)
      addKey(normalizeEmployeeKey(row.name), row)
    }
    const usedUserIds = new Set<number>()

    try {
      for (const file of files) {
        if (file.size === 0 || file.size > MAX_PAYSLIP_BYTES || !/\.(pdf|jpe?g|png)$/i.test(file.name)) {
          result.failed.push({ file: file.name, reason: copy.taxBulkInvalid })
          continue
        }
        const baseName = file.name.replace(/\.[^.]+$/, '')
        const matches = employeeByKey.get(normalizeEmployeeKey(baseName)) ?? []
        const match = matches[0]
        if (matches.length !== 1 || !match) {
          result.failed.push({ file: file.name, reason: matches.length === 0 ? copy.taxBulkNoMatch : copy.taxBulkAmbiguous })
          continue
        }
        if (usedUserIds.has(match.userId)) {
          result.failed.push({ file: file.name, reason: copy.taxBulkDuplicate })
          continue
        }
        usedUserIds.add(match.userId)
        try {
          await uploadTaxCertificate(match.userId, year, file)
          result.saved.push({ file: file.name, employee: match.name })
        } catch (error) {
          result.failed.push({ file: file.name, reason: errorText(error) })
        }
      }

      setBulkResult(result.failed.length > 0 ? result : null)
      showToast(
        fill(copy.bulkDone, { saved: result.saved.length, failed: result.failed.length }),
        result.failed.length ? 'info' : 'success',
      )
      if (result.saved.length > 0) await load()
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  return (
    <>
      <div className="payslips-stats tax-certificates-stats">
        <div><span>{copy.statTotal}</span><b>{rows.length}</b></div>
        <div className="is-pending"><span>{copy.taxRequestedCount}</span><b>{requestedCount}</b></div>
        <div className="is-sent"><span>{copy.taxAvailable}</span><b>{rows.filter((row) => row.fileName).length}</b></div>
      </div>
      <div className="documents-filter-wrap" ref={filterWrapRef}>
        <div className="documents-tools payslips-toolbar tax-certificates-toolbar">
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
          <button type="button" className={`documents-filter-trigger ${activeFilterCount ? 'is-active' : ''}`} aria-expanded={filterOpen} onClick={() => {
            setDraftStatusFilter(statusFilter)
            setDraftDepartment(department)
            setDraftEmployee(employee)
            setFilterOpen((open) => !open)
          }}>
            <FaFilter /> {copy.filter}{activeFilterCount > 0 && ` (${activeFilterCount})`}
          </button>
          <button type="button" className="documents-primary" disabled={bulkBusy || loading} onClick={() => bulkInputRef.current?.click()} title={copy.taxBulkHint}>
            <FaUpload /> {bulkBusy ? copy.taxBulkUploading : copy.bulkUpload}
          </button>
        </div>
        {filterOpen && <form className="documents-filter-panel" onSubmit={(event) => {
          event.preventDefault()
          setStatusFilter(draftStatusFilter)
          setDepartment(draftDepartment)
          setEmployee(draftEmployee)
          setPage(1)
          setFilterOpen(false)
        }}>
          <label className="documents-filter-field"><span>{copy.colStatus}</span>
            <select value={draftStatusFilter} onChange={(event) => {
              const value = event.target.value
              if (value === 'all' || value === 'requested' || value === 'available' || value === 'not-requested') setDraftStatusFilter(value)
            }}>
              <option value="all">{copy.filterAll}</option>
              <option value="requested">{copy.taxFilterRequested}</option>
              <option value="available">{copy.taxFilterAvailable}</option>
              <option value="not-requested">{copy.taxFilterNotRequested}</option>
            </select>
          </label>
          <label className="documents-filter-field"><span>{copy.colDepartment}</span>
            <select value={draftDepartment} onChange={(event) => setDraftDepartment(event.target.value)}>
              <option value="all">{copy.filterAllDepartments}</option>
              {departmentOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="documents-filter-field"><span>{copy.colEmployee}</span>
            <select value={draftEmployee} onChange={(event) => setDraftEmployee(event.target.value)}>
              <option value="all">{copy.filterAllEmployees}</option>
              {rows.map((row) => <option key={row.userId} value={row.userId}>{row.name}</option>)}
            </select>
          </label>
          <div className="documents-filter-actions">
            <button type="button" className="documents-filter-reset" onClick={() => {
              setStatusFilter('all')
              setDepartment('all')
              setEmployee('all')
              setDraftStatusFilter('all')
              setDraftDepartment('all')
              setDraftEmployee('all')
              setPage(1)
              setFilterOpen(false)
            }}>{copy.clearFilter}</button>
            <button type="submit" className="documents-filter-apply">{copy.applyFilter}</button>
          </div>
        </form>}
      </div>
      <p className="payslips-hint">{copy.taxBulkHint} · {copy.taxFileLimit}</p>
      <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={(event) => void onFile(event)} />
      <input ref={bulkInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" multiple hidden onChange={(event) => void onBulkFiles(event)} />
      {bulkResult && <div className="payslips-bulk-result" role="status">
        <header>
          <strong>{copy.bulkFailedTitle} ({bulkResult.failed.length})</strong>
          <button type="button" onClick={() => setBulkResult(null)} aria-label={copy.close}>×</button>
        </header>
        <ul>{bulkResult.failed.map((item, index) => <li key={`${item.file}-${index}`}><b>{item.file}</b> — {item.reason}</li>)}</ul>
      </div>}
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
                  <button type="button" className="payslip-action" disabled={busyUser === row.userId || bulkBusy} onClick={() => uploadFor(row)}>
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
