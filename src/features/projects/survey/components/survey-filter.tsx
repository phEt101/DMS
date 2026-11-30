import { useEffect, useRef, useState } from 'react'
import * as RadixSelect from '@radix-ui/react-select'
import { FaFileLines, FaFilter, FaList, FaTableCellsLarge, FaMagnifyingGlass } from 'react-icons/fa6'

export type SurveyStatusFilter = '' | 'draft' | 'submitted'

export default function SurveyFilter({
  search,
  statusFilter,
  total,
  onSearchChange,
  onStatusChange,
  viewMode,
  onViewModeChange,
  translations,
  language,
}: {
  search: string
  statusFilter: SurveyStatusFilter
  total: number
  onSearchChange: (value: string) => void
  onStatusChange: (value: SurveyStatusFilter) => void
  viewMode: 'grid' | 'list'
  onViewModeChange: (mode: 'grid' | 'list') => void
  translations?: any
  language?: string
}) {
  const [open, setOpen] = useState(false)
  const [draftStatus, setDraftStatus] = useState<SurveyStatusFilter>(statusFilter)

  // ปิดแผ่นกรองเมื่อคลิกด้านนอก
  const wrapRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  const activeCount = draftStatus ? 1 : 0
  const t = translations?.features?.survey ?? {}

  return (
    <div className="documents-filter-wrap" ref={wrapRef}>
      <div className="documents-tools documents-filter-row">
        <label className="documents-search">
          <FaMagnifyingGlass />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t.searchPlaceholder ?? 'Search project name'}
          />
        </label>

        <div className="documents-filter-tools">
          <div className="documents-view-toggle">
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => onViewModeChange('grid')}
              aria-label="Grid view"
            >
              <FaTableCellsLarge />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => onViewModeChange('list')}
              aria-label="List view"
            >
              <FaList />
            </button>
          </div>

          <button
            type="button"
            className={`documents-filter-trigger ${draftStatus ? 'is-active' : ''}`}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="survey-filter-panel"
          >
            <FaFilter /> {t.filter?.label ?? 'Filter'}{draftStatus ? ` (${activeCount})` : ''}
          </button>

          <div className="documents-stat"><FaFileLines /> {(t.records ?? '{count} records').replace('{count}', String(total))}</div>
        </div>
      </div>

      {open && (
        <form
          id="survey-filter-panel"
          className="documents-filter-panel"
          onSubmit={(e) => { e.preventDefault(); onStatusChange(draftStatus); setOpen(false) }}
        >
          <label className="documents-filter-field">
            <span>{t.filter?.statusLabel ?? 'Status'}</span>
            <RadixSelect.Root value={draftStatus || 'all'} onValueChange={(v) => setDraftStatus(v === 'all' ? '' : (v as SurveyStatusFilter))}>
              <RadixSelect.Trigger className="radix-pagination-trigger dms-filter-select-trigger" aria-label={t.filter?.statusLabel ?? 'Status'}>
                <RadixSelect.Value />
                <RadixSelect.Icon className="radix-pagination-icon" aria-hidden>⌄</RadixSelect.Icon>
              </RadixSelect.Trigger>
              <RadixSelect.Portal>
                <RadixSelect.Content className="radix-pagination-content dms-filter-select-content" position="popper" sideOffset={6} align="start">
                  <RadixSelect.Viewport className="radix-pagination-viewport">
                    {[
                      { value: 'all', label: t.filter?.status?.all ?? 'All statuses' },
                      { value: 'draft', label: t.status?.draft ?? 'Draft' },
                      { value: 'submitted', label: t.status?.submitted ?? 'Submitted' },
                    ].map((opt) => (
                      <RadixSelect.Item key={opt.value} value={opt.value} className="radix-pagination-item">
                        <RadixSelect.ItemIndicator className="radix-pagination-item-indicator">✓</RadixSelect.ItemIndicator>
                        <RadixSelect.ItemText className="radix-pagination-item-text">{opt.label}</RadixSelect.ItemText>
                      </RadixSelect.Item>
                    ))}
                  </RadixSelect.Viewport>
                </RadixSelect.Content>
              </RadixSelect.Portal>
            </RadixSelect.Root>
          </label>

          <div className="documents-filter-actions">
            <button
              type="button"
              className="documents-filter-reset"
              onClick={() => { setDraftStatus(''); onStatusChange(''); setOpen(false) }}
            >
              {t.filter?.clear ?? 'Clear'}
            </button>
            <button type="submit" className="documents-filter-apply">{t.filter?.apply ?? 'Apply'}</button>
          </div>
        </form>
      )}
    </div>
  )
}
