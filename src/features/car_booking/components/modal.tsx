import { useEffect, type ReactNode } from 'react'

export default function CbModal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  return (
    <div
      className="cb-ov"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <section className={`cb-md${wide ? ' cb-md--wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="cb-md-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <div className="cb-hint">{subtitle}</div> : null}
          </div>
          <button type="button" className="cb-icon-btn" onClick={onClose} aria-label="ปิด">✕</button>
        </div>
        {children}
      </section>
    </div>
  )
}
