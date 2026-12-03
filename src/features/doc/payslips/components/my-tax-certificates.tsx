import { useCallback, useEffect, useMemo, useState } from 'react'
import { FaDownload, FaEye, FaFileLines } from 'react-icons/fa6'
import { useToast } from '../../../../components/toast-provider'
import {
  listMyTaxCertificates, requestTaxCertificate, taxCertificateFileUrl, taxCertificatePreviewUrl,
  type TaxCertificate,
} from '../services/payslips.service'
import PayslipFilePreviewDialog from './payslip-file-preview-dialog'
import { canPreviewPayslip, formatFileSize, type PayslipsSharedProps } from './payslips.utils'

export default function MyTaxCertificates({ copy, locale, errorText, open, onClose }: PayslipsSharedProps & { open: boolean; onClose: () => void }) {
  const { showToast } = useToast()
  const [items, setItems] = useState<TaxCertificate[]>([])
  const [year, setYear] = useState(new Date().getFullYear() - 1)
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [requesting, setRequesting] = useState(false)
  const [previewItem, setPreviewItem] = useState<TaxCertificate | null>(null)

  const load = useCallback(async () => {
    try { setItems(await listMyTaxCertificates()) }
    catch (error) { showToast(errorText(error), 'error') }
    finally { setLoading(false) }
  }, [errorText, showToast])
  useEffect(() => { void load() }, [load])

  const years = useMemo(() => Array.from(
    { length: 11 },
    (_, index) => new Date().getFullYear() - index,
  ), [])
  const requestedYear = items.find((item) => item.taxYear === year)
  const yearLabel = (value: number) => new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(new Date(value, 0, 1))

  const onRequest = async () => {
    setRequesting(true)
    try {
      await requestTaxCertificate(year, reason.trim())
      showToast(copy.taxRequestSent, 'success')
      setReason('')
      onClose()
      await load()
      window.dispatchEvent(new Event('dms:doc-data-changed'))
    } catch (error) { showToast(errorText(error), 'error') }
    finally { setRequesting(false) }
  }

  return (
    <section className="tax-certificates-page">
      <header className="tax-certificates-heading">
        <div>
          <h2>{copy.taxTitle}</h2>
          <p>{copy.taxSubtitle}</p>
        </div>
      </header>
      {items.length > 0 && (
        <div className="tax-certificates-list">
          {items.map((item) => (
            <article key={item.id} className="payslip-card">
              <div className="payslip-card-icon"><FaFileLines aria-hidden="true" /></div>
              <div className="payslip-card-body">
                <strong>{copy.taxYear} {yearLabel(item.taxYear)}</strong>
                <small>{item.fileName ? `${item.fileName} · ${formatFileSize(item.fileSize ?? 0)}` : copy.taxRequested}</small>
                {item.requestReason && <p>{copy.taxReason}: {item.requestReason}</p>}
              </div>
              {item.fileName && (
                <div className="payslip-card-actions">
                  {canPreviewPayslip(item.fileName) && (
                    <button type="button" className="payslip-action" onClick={() => setPreviewItem(item)}>
                      <FaEye /> {copy.preview}
                    </button>
                  )}
                  <a className="payslip-action" href={taxCertificateFileUrl(item.id, true)}><FaDownload /> {copy.download}</a>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {previewItem && <PayslipFilePreviewDialog
        url={taxCertificatePreviewUrl(previewItem.id)}
        fileName={previewItem.fileName ?? ''}
        closeLabel={copy.close}
        onClose={() => setPreviewItem(null)}
      />}
      {open && <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !requesting) onClose()
      }}>
        <form
          className="dms-modal dms-create-doc-modal documents-submission-modal tax-certificate-request-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tax-certificate-request-title"
          onSubmit={(event) => { event.preventDefault(); void onRequest() }}
        >
          <h2 className="dms-modal-title" id="tax-certificate-request-title">{copy.taxTitle}</h2>
          <p className="dms-modal-subtitle">{copy.taxSubtitle}</p>
          <button type="button" className="modal-close" aria-label={copy.close} disabled={requesting} onClick={onClose}>×</button>
          <div className="dms-create-doc-body documents-submission-body tax-certificate-request-body">
            <label className="dms-submission-field">
              <span className="dms-form-label">{copy.taxYear}</span>
              <select className="dms-form-input" value={year} onChange={(event) => { setYear(Number(event.target.value)); setReason('') }} aria-label={copy.taxYear}>
                {years.map((value) => <option key={value} value={value}>{yearLabel(value)}</option>)}
              </select>
            </label>
            <label className="dms-submission-field">
              <span className="dms-form-label">{copy.taxReason}</span>
              <textarea
                className="dms-form-input"
                value={requestedYear?.requestReason ?? reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={copy.taxReasonPlaceholder}
                maxLength={500}
                minLength={3}
                rows={4}
                required
                disabled={Boolean(requestedYear)}
              />
              <small>{copy.taxReasonHelp} · {(requestedYear?.requestReason ?? reason).length}/500</small>
            </label>
            {requestedYear && <p className="documents-policy-note">{requestedYear.fileName ? copy.taxAvailable : copy.taxRequested}</p>}
            <div className="documents-modal-actions documents-submission-actions">
              <button type="button" className="dms-back-btn" disabled={requesting} onClick={onClose}>{copy.cancel}</button>
              <button type="submit" className="dms-create-btn" disabled={loading || requesting || Boolean(requestedYear) || reason.trim().length < 3}>
                {requesting ? copy.taxRequesting : copy.taxRequest}
              </button>
            </div>
          </div>
        </form>
      </div>}
    </section>
  )
}
