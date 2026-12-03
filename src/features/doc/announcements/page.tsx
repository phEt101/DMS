import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  FaBullhorn, FaCalendarDays, FaCheck, FaClock, FaDownload,
  FaEye, FaFileArrowUp, FaFileLines, FaMagnifyingGlass, FaPaperclip,
  FaBoxArchive, FaPlus, FaRegBell, FaShieldHalved, FaTrashCan, FaXmark,
} from 'react-icons/fa6'
import ConfirmDialog from '../../../components/confirm-dialog'
import { useToast } from '../../../components/toast-provider'
import { useAuth } from '../../auth/hooks/use-auth'
import { hasPermission } from '../../auth/permissions'
import type { Language, Translations } from '../../../locales'
import {
  announcementFileUrl, archiveAnnouncement, createAnnouncement, listAnnouncements,
  markAnnouncementRead, permanentlyDeleteAnnouncement, publishAnnouncement, type Announcement, type AnnouncementCategory,
  republishAnnouncement, type AnnouncementAttachment,
} from './services/announcements.service'
import './announcements.css'

type Props = { translations: Translations; language: Language }
type Filter = 'all' | AnnouncementCategory | 'drafts' | 'archived'
type ConfirmationRequest = {
  description: string
  confirmLabel: string
  variant: 'default' | 'danger'
  onConfirm: () => Promise<void>
}

const CATEGORY_KEYS: AnnouncementCategory[] = ['general', 'policy', 'annual', 'monthly']
const MAX_FILES = 8
const MAX_FILE_BYTES = 10 * 1024 * 1024
const OPEN_ANNOUNCEMENT_KEY = 'dms-open-announcement'

const formatSize = (bytes: number) => bytes < 1024 * 1024
  ? `${Math.max(1, Math.round(bytes / 1024))} KB`
  : `${(bytes / 1024 / 1024).toFixed(1)} MB`

function isPreviewable(file: AnnouncementAttachment) {
  return file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf'
}

export default function AnnouncementsPage({ translations, language }: Props) {
  const copy = translations.features.announcements
  const { user } = useAuth()
  const { showToast } = useToast()
  const isAdmin = user?.role.name.trim().toLowerCase() === 'admin'
  const canManage = Boolean(isAdmin || (user && hasPermission(user, 'จัดการประกาศ')))
  const locale = language === 'th' ? 'th-TH' : 'en-US'
  const [items, setItems] = useState<Announcement[]>([])
  const [archivedItems, setArchivedItems] = useState<Announcement[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingArchived, setLoadingArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<Announcement | null>(null)
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [composing, setComposing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null)
  const [confirming, setConfirming] = useState(false)

  const load = async (includeArchived = false) => {
    if (includeArchived) setLoadingArchived(true)
    else setLoading(true)
    try {
      const result = await listAnnouncements(includeArchived)
      if (includeArchived) setArchivedItems(result.data)
      else setItems(result.data)
      setUnreadCount(result.unreadCount)
    } catch (error) {
      showToast(error instanceof Error ? error.message : copy.errors.load, 'error')
    } finally {
      if (includeArchived) setLoadingArchived(false)
      else setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    if (canManage) void load(true)
  }, [canManage])
  useEffect(() => {
    const openRequested = () => {
      const announcementId = Number(sessionStorage.getItem(OPEN_ANNOUNCEMENT_KEY))
      if (!Number.isSafeInteger(announcementId) || announcementId < 1) return
      const item = items.find((entry) => entry.id === announcementId)
      if (!item) return
      sessionStorage.removeItem(OPEN_ANNOUNCEMENT_KEY)
      setSelected({ ...item, isRead: true })
      if (!item.isRead) {
        setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, isRead: true } : entry))
        setUnreadCount((count) => Math.max(0, count - 1))
      }
    }
    window.addEventListener('dms:open-announcement', openRequested)
    openRequested()
    return () => window.removeEventListener('dms:open-announcement', openRequested)
  }, [items])

  const sourceItems = filter === 'archived' ? archivedItems : items
  const visibleItems = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase()
    return sourceItems.filter((item) => {
      if (filter === 'drafts' && item.status !== 'draft') return false
      if (filter === 'archived' && item.status !== 'archived') return false
      if (filter !== 'all' && filter !== 'drafts' && filter !== 'archived' && item.category !== filter) return false
      return !keyword || [item.title, item.summary ?? '', item.content].some((value) => value.toLocaleLowerCase().includes(keyword))
    })
  }, [sourceItems, search, filter])

  const publishedItems = items.filter((item) => item.status === 'published')
  const draftCount = items.filter((item) => item.status === 'draft').length
  const dateLabel = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value))
    : ''

  const openAnnouncement = async (item: Announcement) => {
    setSelected(item)
    if (item.status !== 'published' || item.isRead) return
    try {
      await markAnnouncementRead(item.id)
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, isRead: true } : entry))
      setSelected((current) => current?.id === item.id ? { ...current, isRead: true } : current)
      setUnreadCount((count) => Math.max(0, count - 1))
      window.dispatchEvent(new Event('dms:announcement-data-changed'))
    } catch (error) {
      showToast(error instanceof Error ? error.message : copy.errors.read, 'error')
    }
  }

  const onCreate = async (event: FormEvent<HTMLFormElement>, files: File[]) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (files.length > MAX_FILES) {
      showToast(copy.errors.fileCount, 'error')
      return
    }
    if (files.some((file) => file.size > MAX_FILE_BYTES)) {
      showToast(copy.errors.fileSize, 'error')
      return
    }
    const publishImmediately = data.get('publishImmediately') === 'on'
    const title = String(data.get('title') ?? '').trim()
    const save = async () => {
      setSaving(true)
      try {
        await createAnnouncement({
          title,
          summary: String(data.get('summary') ?? '').trim(),
          content: String(data.get('content') ?? '').trim(),
          category: String(data.get('category') ?? 'general') as AnnouncementCategory,
          expiresAt: String(data.get('expiresAt') ?? ''),
          publishImmediately,
          files,
        })
        showToast(publishImmediately ? copy.messages.published : copy.messages.draftSaved, 'success')
        setComposing(false)
        await load()
        window.dispatchEvent(new Event('dms:announcement-data-changed'))
      } catch (error) {
        showToast(error instanceof Error ? error.message : copy.errors.save, 'error')
      } finally {
        setSaving(false)
      }
    }
    if (publishImmediately) {
      setConfirmation({
        description: copy.createPublishConfirm.replace('{title}', title),
        confirmLabel: copy.publish,
        variant: 'default',
        onConfirm: save,
      })
      return
    }
    await save()
  }

  const onRepublish = async (item: Announcement, fields: {
    title: string; summary: string; content: string; category: AnnouncementCategory; expiresAt: string; files: File[]; removeFileIds: number[]
  }) => {
    try {
      await republishAnnouncement(item.id, fields)
      showToast(copy.messages.republished, 'success')
      setEditing(null)
      setSelected(null)
      setFilter('all')
      await Promise.all([load(), load(true)])
      window.dispatchEvent(new Event('dms:announcement-data-changed'))
    } catch (error) {
      showToast(error instanceof Error ? error.message : copy.errors.republish, 'error')
      throw error
    }
  }

  const onPublish = (item: Announcement) => {
    setConfirmation({
      description: copy.publishConfirm.replace('{title}', item.title),
      confirmLabel: copy.publish,
      variant: 'default',
      onConfirm: async () => {
        try {
          await publishAnnouncement(item.id)
          showToast(copy.messages.published, 'success')
          await load()
          setSelected((current) => current?.id === item.id ? { ...current, status: 'published', publishedAt: new Date().toISOString() } : current)
          window.dispatchEvent(new Event('dms:announcement-data-changed'))
        } catch (error) {
          showToast(error instanceof Error ? error.message : copy.errors.publish, 'error')
        }
      },
    })
  }

  const onArchive = (item: Announcement) => {
    setConfirmation({
      description: copy.archiveConfirm,
      confirmLabel: copy.archive,
      variant: 'danger',
      onConfirm: async () => {
        try {
          await archiveAnnouncement(item.id)
          setItems((current) => current.filter((entry) => entry.id !== item.id))
          await load(true)
          if (item.status === 'published' && !item.isRead) setUnreadCount((count) => Math.max(0, count - 1))
          if (selected?.id === item.id) setSelected(null)
          showToast(copy.messages.archived, 'success')
          window.dispatchEvent(new Event('dms:announcement-data-changed'))
        } catch (error) {
          showToast(error instanceof Error ? error.message : copy.errors.archive, 'error')
        }
      },
    })
  }

  const onPermanentlyDelete = (item: Announcement) => {
    setConfirmation({
      description: copy.permanentDeleteConfirm,
      confirmLabel: copy.permanentlyDelete,
      variant: 'danger',
      onConfirm: async () => {
        try {
          const result = await permanentlyDeleteAnnouncement(item.id)
          setArchivedItems((current) => current.filter((entry) => entry.id !== item.id))
          if (selected?.id === item.id) setSelected(null)
          if (result.data.cleanupFailures > 0) {
            showToast(copy.messages.permanentlyDeletedWithCleanupError, 'error')
          } else {
            showToast(copy.messages.permanentlyDeleted, 'success')
          }
        } catch (error) {
          showToast(error instanceof Error ? error.message : copy.errors.permanentlyDelete, 'error')
        }
      },
    })
  }

  const runConfirmation = async () => {
    if (!confirmation || confirming) return
    setConfirming(true)
    try {
      await confirmation.onConfirm()
    } finally {
      setConfirming(false)
      setConfirmation(null)
    }
  }

  const openArchive = () => {
    setFilter('archived')
    void load(true)
  }

  const feature = visibleItems.find((item) => item.status === 'published')

  return <div className="dms-page-root announcements-page-root">
    <section className="dms-col-main announcements-page">
      <div className="announcement-heading">
        <div>
          <p className="dms-kicker">{copy.kicker}</p>
          <div className="dms-title-row">
            <div className="dms-title-block">
              <h1>{copy.title}</h1>
              <div className="dms-subtitle">{copy.subtitle}</div>
            </div>
          </div>
        </div>
        {canManage && <div className="announcement-heading-actions">
          <button
            className={`announcement-archive-link${filter === 'archived' ? ' is-active' : ''}`}
            type="button"
            aria-pressed={filter === 'archived'}
            onClick={openArchive}
          ><FaBoxArchive aria-hidden="true" /> {copy.filters.archived}</button>
          <button className="announcement-primary-button" type="button" onClick={() => setComposing(true)}>
            <FaPlus aria-hidden="true" /> {copy.create}
          </button>
        </div>}
      </div>

      <section className="announcement-hero">
        <div className="announcement-hero-art" aria-hidden="true">
          <span className="announcement-hero-orbit announcement-hero-orbit-one" />
          <span className="announcement-hero-orbit announcement-hero-orbit-two" />
          <span className="announcement-hero-bell"><FaBullhorn /></span>
          <span className="announcement-hero-dot announcement-hero-dot-one" />
          <span className="announcement-hero-dot announcement-hero-dot-two" />
        </div>
        <div className="announcement-hero-copy">
          <span className="announcement-eyebrow"><FaRegBell /> {copy.heroEyebrow}</span>
          <h2>{copy.heroTitle}</h2>
          <p>{copy.heroDescription}</p>
        </div>
        <div className="announcement-stats">
          <div><span>{copy.stats.published}</span><strong>{publishedItems.length}</strong></div>
          <div className="is-unread"><span>{copy.stats.unread}</span><strong>{unreadCount}</strong></div>
          {canManage && <div className="is-draft"><span>{copy.stats.drafts}</span><strong>{draftCount}</strong></div>}
        </div>
      </section>

      <div className="announcement-toolbar">
        <div className="announcement-filters" role="tablist" aria-label={copy.filters.label}>
          <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>{copy.filters.all}</button>
          {CATEGORY_KEYS.map((category) => <button
            type="button"
            role="tab"
            aria-selected={filter === category}
            className={filter === category ? 'is-selected' : ''}
            key={category}
            onClick={() => setFilter(category)}
          >{copy.categories[category]}</button>)}
          {canManage && <button type="button" role="tab" aria-selected={filter === 'drafts'} onClick={() => setFilter('drafts')}>
            {copy.filters.drafts}{draftCount > 0 && <span className="announcement-filter-count">{draftCount}</span>}
          </button>}
          {canManage && <button type="button" role="tab" aria-selected={filter === 'archived'} onClick={openArchive}>
            {copy.filters.archived}{archivedItems.length > 0 && <span className="announcement-filter-count">{archivedItems.length}</span>}
          </button>}
        </div>
        <label className="announcement-search">
          <FaMagnifyingGlass aria-hidden="true" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={copy.search} />
        </label>
      </div>

      {(filter === 'archived' ? loadingArchived : loading)
        ? <div className="announcement-state"><span className="announcement-spinner" />{copy.loading}</div>
        : visibleItems.length === 0
          ? <div className="announcement-empty">
              <span className="announcement-empty-icon"><FaBullhorn /></span>
              <h2>{search ? copy.empty.searchTitle : filter === 'drafts' ? copy.empty.draftsTitle : filter === 'archived' ? copy.empty.archivedTitle : copy.empty.title}</h2>
              <p>{search ? copy.empty.searchDescription : filter === 'drafts' ? copy.empty.draftsDescription : filter === 'archived' ? copy.empty.archivedDescription : copy.empty.description}</p>
              {canManage && !search && filter !== 'drafts' && filter !== 'archived' && <button type="button" className="announcement-empty-action" onClick={() => setComposing(true)}>
                <FaPlus /> {copy.createFirst}
              </button>}
            </div>
          : <div className={`announcement-list${feature ? ' has-feature' : ''}`}>
              {visibleItems.map((item, index) => <AnnouncementCard
                key={item.id}
                item={item}
                copy={copy}
                dateLabel={dateLabel}
                isFeatured={item.id === feature?.id && filter === 'all' && !search}
                canManage={canManage}
                onOpen={() => void openAnnouncement(item)}
                onPublish={() => void onPublish(item)}
                onArchive={() => void onArchive(item)}
                onDelete={() => void onPermanentlyDelete(item)}
                styleDelay={Math.min(index, 8) * 45}
              />)}
            </div>}
    </section>

    {composing && <ComposeDialog copy={copy} saving={saving} onClose={() => !saving && setComposing(false)} onSubmit={onCreate} />}
    {editing && <EditAnnouncementDialog item={editing} copy={copy} onClose={() => setEditing(null)} onSubmit={(fields) => onRepublish(editing, fields)} />}
    {selected && <AnnouncementDialog
      item={selected}
      copy={copy}
      canManage={canManage}
      dateLabel={dateLabel}
      onClose={() => setSelected(null)}
      onPublish={() => void onPublish(selected)}
      onArchive={() => void onArchive(selected)}
      onDelete={() => void onPermanentlyDelete(selected)}
      onEdit={() => { setEditing(selected); setSelected(null) }}
    />}
    <ConfirmDialog
      open={confirmation !== null}
      title={copy.confirmationTitle}
      description={confirmation?.description}
      confirmLabel={confirmation?.confirmLabel ?? copy.confirm}
      cancelLabel={copy.cancel}
      loading={confirming}
      variant={confirmation?.variant}
      onOpenChange={(open) => { if (!open && !confirming) setConfirmation(null) }}
      onConfirm={() => void runConfirmation()}
    />
  </div>
}

function AnnouncementCard({
  item, copy, dateLabel, isFeatured, canManage, onOpen, onPublish, onArchive, onDelete, styleDelay,
}: {
  item: Announcement
  copy: any
  dateLabel: (value: string | null) => string
  isFeatured: boolean
  canManage: boolean
  onOpen: () => void
  onPublish: () => void
  onArchive: () => void
  onDelete: () => void
  styleDelay: number
}) {
  const categoryLabel = copy.categories[item.category]
  const imageFiles = item.files.filter((file) => file.mimeType.startsWith('image/'))
  return <article className={`announcement-card category-${item.category}${isFeatured ? ' is-featured' : ''}${!item.isRead && item.status === 'published' ? ' is-unread' : ''}`} style={{ animationDelay: `${styleDelay}ms` }}>
    {imageFiles.length > 0 && <div className={`announcement-card-gallery image-count-${Math.min(imageFiles.length, 3)}`}>
      {imageFiles.slice(0, 3).map((file, index) => <div className={`announcement-card-image image-index-${index}`} key={file.id}>
        <img src={announcementFileUrl(item.id, file.id, true)} alt={`${item.title} ${copy.imageNumber.replace('{number}', String(index + 1))}`} loading="lazy" />
      </div>)}
    </div>}
    <div className="announcement-card-topline">
      <span className={`announcement-category category-${item.category}`}>
        {item.category === 'policy' ? <FaShieldHalved /> : item.category === 'annual' || item.category === 'monthly' ? <FaCalendarDays /> : <FaBullhorn />}
        {categoryLabel}
      </span>
      {item.status === 'archived'
        ? <span className="announcement-status is-draft">{copy.archived}</span>
        : item.status === 'draft'
        ? <span className="announcement-status is-draft"><FaClock /> {copy.draft}</span>
        : !item.isRead && <span className="announcement-status is-new"><span /> {copy.new}</span>}
    </div>
    <button className="announcement-card-main" type="button" onClick={onOpen}>
      <span className="announcement-card-date">{dateLabel(item.publishedAt ?? item.createdAt)}</span>
      <h2>{item.title}</h2>
      {item.summary && <p className="announcement-summary">{item.summary}</p>}
      <p className="announcement-card-content">{item.content}</p>
      <span className="announcement-card-meta">
        <span><FaFileLines /> {item.files.length ? copy.fileCount.replace('{count}', String(item.files.length)) : copy.noFiles}</span>
        {item.status === 'published' && <span><FaEye /> {copy.readCount.replace('{count}', String(item.readCount))}</span>}
        {item.expiresAt && <span><FaCalendarDays /> {copy.validUntil.replace('{date}', dateLabel(item.expiresAt))}</span>}
      </span>
    </button>
    <div className="announcement-card-footer">
      <span className="announcement-author-avatar">{item.author.slice(0, 1)}</span>
      <span className="announcement-author">{item.author}<small>{copy.postedBy}</small></span>
      {item.files.length > 0 && <span className="announcement-attachment-count"><FaPaperclip /> {item.files.length}</span>}
      {canManage && <div className="announcement-card-actions">
        {item.status === 'draft' && <button type="button" className="announcement-publish-button" onClick={onPublish}><FaCheck /> {copy.publish}</button>}
        {item.status === 'archived'
          ? <button type="button" className="announcement-permanent-delete-button" onClick={onDelete}><FaTrashCan /> {copy.permanentlyDelete}</button>
          : <button type="button" className="announcement-archive-button" onClick={onArchive}>{copy.archive}</button>}
      </div>}
    </div>
  </article>
}

function ComposeDialog({ copy, saving, onClose, onSubmit }: {
  copy: any
  saving: boolean
  onClose: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>, files: File[]) => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const previews = useMemo(() => files.map((file) => ({
    file,
    url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
  })), [files])
  useEffect(() => () => previews.forEach(({ url }) => url && URL.revokeObjectURL(url)), [previews])

  const addFiles = (selectedFiles: FileList | null) => {
    if (!selectedFiles?.length) return
    setFiles((current) => [...current, ...Array.from(selectedFiles)])
  }

  return createPortal(<div className="announcement-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="announcement-dialog announcement-compose-dialog" role="dialog" aria-modal="true" aria-labelledby="announcement-compose-title">
      <header className="announcement-dialog-header">
        <div><span className="announcement-dialog-icon"><FaBullhorn /></span><div><h2 id="announcement-compose-title">{copy.compose.title}</h2><p>{copy.compose.subtitle}</p></div></div>
        <button type="button" className="announcement-dialog-close" onClick={onClose} aria-label={copy.close}><FaXmark /></button>
      </header>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(event, files) }}>
        <div className="announcement-compose-body">
          <label className="announcement-form-field">
            <span>{copy.compose.headline}<b>*</b></span>
            <input name="title" required maxLength={200} placeholder={copy.compose.headlinePlaceholder} />
          </label>
          <div className="announcement-form-row">
            <label className="announcement-form-field">
              <span>{copy.compose.category}<b>*</b></span>
              <select name="category" defaultValue="general">
                {CATEGORY_KEYS.map((category) => <option value={category} key={category}>{copy.categories[category]}</option>)}
              </select>
            </label>
            <label className="announcement-form-field">
              <span>{copy.compose.expiresAt}</span>
              <input name="expiresAt" type="date" />
            </label>
          </div>
          <label className="announcement-form-field">
            <span>{copy.compose.summary}</span>
            <input name="summary" maxLength={500} placeholder={copy.compose.summaryPlaceholder} />
          </label>
          <label className="announcement-form-field">
            <span>{copy.compose.content}<b>*</b></span>
            <textarea name="content" required maxLength={60000} rows={7} placeholder={copy.compose.contentPlaceholder} />
          </label>
          <div className="announcement-form-field">
            <span>{copy.compose.attachments}</span>
            <input ref={fileInput} className="announcement-file-input" type="file" name="files" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx" onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = '' }} />
            <button type="button" className="announcement-file-dropzone" onClick={() => fileInput.current?.click()}>
              <span><FaFileArrowUp /></span><b>{copy.compose.dropTitle}</b><small>{copy.compose.dropDescription}</small>
            </button>
            {previews.length > 0 && <div className="announcement-selected-files">
              {previews.map(({ file, url }, index) => <div className="announcement-selected-file" key={`${file.name}-${index}`}>
                {url ? <img src={url} alt="" /> : <span className="announcement-selected-file-icon"><FaFileLines /></span>}
                <span><b>{file.name}</b><small>{formatSize(file.size)}</small></span>
                <button type="button" aria-label={copy.removeFile.replace('{name}', file.name)} onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}><FaXmark /></button>
              </div>)}
            </div>}
          </div>
          <label className="announcement-publish-toggle">
            <input type="checkbox" name="publishImmediately" defaultChecked />
            <span className="announcement-toggle-mark"><FaCheck /></span>
            <span><b>{copy.compose.publishNow}</b><small>{copy.compose.publishHint}</small></span>
          </label>
        </div>
        <footer className="announcement-dialog-footer">
          <button type="button" className="announcement-secondary-button" onClick={onClose} disabled={saving}>{copy.cancel}</button>
          <button type="submit" className="announcement-primary-button" disabled={saving}>
            {saving ? <><span className="announcement-button-spinner" /> {copy.saving}</> : <><FaPlus /> {copy.compose.save}</>}
          </button>
        </footer>
      </form>
    </section>
  </div>, document.body)
}

function EditAnnouncementDialog({ item, copy, onClose, onSubmit }: {
  item: Announcement
  copy: any
  onClose: () => void
  onSubmit: (fields: { title: string; summary: string; content: string; category: AnnouncementCategory; expiresAt: string; files: File[]; removeFileIds: number[] }) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [removedFileIds, setRemovedFileIds] = useState<number[]>([])
  const [newFiles, setNewFiles] = useState<File[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const imageFiles = item.files.filter((file) => file.mimeType.startsWith('image/'))
  const retainedFileCount = item.files.length - removedFileIds.length
  const newFilePreviews = useMemo(() => newFiles.map((file) => ({ file, url: URL.createObjectURL(file) })), [newFiles])
  useEffect(() => () => newFilePreviews.forEach(({ url }) => URL.revokeObjectURL(url)), [newFilePreviews])
  const expiryDate = item.expiresAt?.slice(0, 10) ?? ''
  const todayInBangkok = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const defaultExpiryDate = expiryDate && expiryDate >= todayInBangkok ? expiryDate : ''
  return createPortal(<div className="announcement-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
    <section className="announcement-dialog announcement-compose-dialog" role="dialog" aria-modal="true" aria-labelledby="announcement-edit-title">
      <header className="announcement-dialog-header">
        <div><span className="announcement-dialog-icon"><FaBullhorn /></span><div><h2 id="announcement-edit-title">{copy.edit.title}</h2><p>{copy.edit.subtitle}</p></div></div>
        <button type="button" className="announcement-dialog-close" onClick={onClose} aria-label={copy.close}><FaXmark /></button>
      </header>
      <form onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        setSaving(true)
        try {
          await onSubmit({
          title: String(data.get('title') ?? '').trim(),
          summary: String(data.get('summary') ?? '').trim(),
          content: String(data.get('content') ?? '').trim(),
          category: String(data.get('category') ?? 'general') as AnnouncementCategory,
          expiresAt: String(data.get('expiresAt') ?? ''),
          files: newFiles,
          removeFileIds: removedFileIds,
          })
        } catch {
          setSaving(false)
        }
      }}>
        <div className="announcement-compose-body">
          <label className="announcement-form-field"><span>{copy.compose.headline}<b>*</b></span><input name="title" required maxLength={200} defaultValue={item.title} /></label>
          <div className="announcement-form-row">
            <label className="announcement-form-field"><span>{copy.compose.category}<b>*</b></span><select name="category" defaultValue={item.category}>{CATEGORY_KEYS.map((category) => <option value={category} key={category}>{copy.categories[category]}</option>)}</select></label>
            <label className="announcement-form-field"><span>{copy.compose.expiresAt}</span><input name="expiresAt" type="date" defaultValue={defaultExpiryDate} /></label>
          </div>
          <label className="announcement-form-field"><span>{copy.compose.summary}</span><input name="summary" maxLength={500} defaultValue={item.summary ?? ''} /></label>
          <label className="announcement-form-field"><span>{copy.compose.content}<b>*</b></span><textarea name="content" required maxLength={60000} rows={7} defaultValue={item.content} /></label>
          {imageFiles.length > 0 && <div className="announcement-form-field">
            <span>{copy.edit.currentImages}</span>
            <div className="announcement-edit-image-grid">
              {imageFiles.map((file) => <div className={`announcement-edit-image${removedFileIds.includes(file.id) ? ' is-removed' : ''}`} key={file.id}>
                <img src={announcementFileUrl(item.id, file.id, true)} alt="" />
                <button type="button" onClick={() => setRemovedFileIds((current) => current.includes(file.id) ? current.filter((id) => id !== file.id) : [...current, file.id])} disabled={saving}>
                  {removedFileIds.includes(file.id) ? copy.edit.restoreImage : copy.edit.removeImage}
                </button>
              </div>)}
            </div>
          </div>}
          <div className="announcement-form-field">
            <span>{copy.edit.addImages}</span>
            <input ref={fileInput} className="announcement-file-input" type="file" multiple accept=".jpg,.jpeg,.png,.webp" onChange={(event) => { setNewFiles((current) => [...current, ...Array.from(event.target.files ?? [])]); event.currentTarget.value = '' }} />
            <button type="button" className="announcement-file-dropzone announcement-edit-add-images" onClick={() => fileInput.current?.click()}><span><FaFileArrowUp /></span><b>{copy.edit.chooseImages}</b><small>{copy.edit.imagesLimit}</small></button>
            {newFilePreviews.length > 0 && <div className="announcement-selected-files">{newFilePreviews.map(({ file, url }, index) => <div className="announcement-selected-file" key={`${file.name}-${index}`}><img src={url} alt="" /><span><b>{file.name}</b><small>{formatSize(file.size)}</small></span><button type="button" aria-label={copy.removeFile.replace('{name}', file.name)} onClick={() => setNewFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}><FaXmark /></button></div>)}</div>}
          </div>
          {retainedFileCount > 0 && <p className="announcement-edit-files-note">{copy.edit.attachmentsKept.replace('{count}', String(retainedFileCount))}</p>}
        </div>
        <footer className="announcement-dialog-footer">
          <button type="button" className="announcement-secondary-button" onClick={onClose} disabled={saving}>{copy.cancel}</button>
          <button type="submit" className="announcement-primary-button" disabled={saving}>{saving ? <><span className="announcement-button-spinner" /> {copy.saving}</> : <><FaCheck /> {copy.edit.republish}</>}</button>
        </footer>
      </form>
    </section>
  </div>, document.body)
}

function AnnouncementDialog({ item, copy, canManage, dateLabel, onClose, onPublish, onArchive, onDelete, onEdit }: {
  item: Announcement
  copy: any
  canManage: boolean
  dateLabel: (value: string | null) => string
  onClose: () => void
  onPublish: () => void
  onArchive: () => void
  onDelete: () => void
  onEdit: () => void
}) {
  const [previewFile, setPreviewFile] = useState<AnnouncementAttachment | null>(null)
  return createPortal(<div className="announcement-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="announcement-dialog announcement-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="announcement-detail-title">
      <header className="announcement-detail-header">
        <button type="button" className="announcement-dialog-close" onClick={onClose} aria-label={copy.close}><FaXmark /></button>
        <span className={`announcement-category category-${item.category}`}>
          {item.category === 'policy' ? <FaShieldHalved /> : item.category === 'annual' || item.category === 'monthly' ? <FaCalendarDays /> : <FaBullhorn />}
          {copy.categories[item.category]}
        </span>
        <span className="announcement-detail-date">{dateLabel(item.publishedAt ?? item.createdAt)}</span>
        <h2 id="announcement-detail-title">{item.title}</h2>
        {item.summary && <p className="announcement-detail-summary">{item.summary}</p>}
        <div className="announcement-detail-author"><span className="announcement-author-avatar">{item.author.slice(0, 1)}</span><span>{item.author}<small>{copy.postedBy}</small></span></div>
      </header>
      <div className="announcement-detail-body">
        <p className="announcement-detail-content">{item.content}</p>
        {item.expiresAt && <div className="announcement-expiration-note"><FaCalendarDays /> {copy.validUntil.replace('{date}', dateLabel(item.expiresAt))}</div>}
        {item.files.length > 0 && <section className="announcement-detail-files">
          {item.files.some((file) => !file.mimeType.startsWith('image/')) && <h3><FaPaperclip /> {copy.attachmentsHeading}</h3>}
          <div className="announcement-detail-file-list">
            {item.files.map((file) => <AttachmentItem key={file.id} announcementId={item.id} file={file} copy={copy} onPreview={() => setPreviewFile(file)} />)}
          </div>
        </section>}
      </div>
      {canManage && <footer className="announcement-dialog-footer announcement-detail-footer">
        {item.status === 'archived'
          ? <><button type="button" className="announcement-primary-button" onClick={onEdit}><FaCheck /> {copy.edit.action}</button><button type="button" className="announcement-permanent-delete-button" onClick={onDelete}><FaTrashCan /> {copy.permanentlyDelete}</button></>
          : <button type="button" className="announcement-archive-button" onClick={onArchive}>{copy.archive}</button>}
        <span />
        {item.status === 'draft' && <button type="button" className="announcement-primary-button" onClick={onPublish}><FaCheck /> {copy.publish}</button>}
        <button type="button" className="announcement-secondary-button" onClick={onClose}>{copy.close}</button>
      </footer>}
    </section>
    {previewFile && <div className="announcement-image-viewer" role="dialog" aria-modal="true" aria-label={previewFile.fileName} onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewFile(null) }}>
      <header><span>{copy.openImage}</span><a href={announcementFileUrl(item.id, previewFile.id)} download={previewFile.fileName}><FaDownload /> {copy.download}</a><button type="button" aria-label={copy.close} onClick={() => setPreviewFile(null)}><FaXmark /></button></header>
      <img src={announcementFileUrl(item.id, previewFile.id, true)} alt={previewFile.fileName} />
    </div>}
  </div>, document.body)
}

function AttachmentItem({ announcementId, file, copy, onPreview }: { announcementId: number; file: AnnouncementAttachment; copy: any; onPreview: () => void }) {
  const url = announcementFileUrl(announcementId, file.id, isPreviewable(file))
  const image = file.mimeType.startsWith('image/')
  if (image) return <div className="announcement-detail-file is-image">
    <button type="button" className="announcement-image-preview-button" onClick={onPreview} aria-label={copy.openImage}>
      <img className="announcement-file-thumbnail" src={url} alt="" />
    </button>
    <a className="announcement-file-download" href={announcementFileUrl(announcementId, file.id)} download={file.fileName} aria-label={copy.download} title={copy.download}><FaDownload /></a>
  </div>
  return <a className={`announcement-detail-file${image ? ' is-image' : ''}`} href={url} target="_blank" rel="noreferrer" download={image || file.mimeType === 'application/pdf' ? undefined : file.fileName}>
    <span className="announcement-file-icon"><FaFileLines /></span>
    <span className="announcement-file-info"><b>{file.fileName}</b><small>{formatSize(file.fileSize)} · {file.mimeType === 'application/pdf' ? copy.fileTypes.pdf : image ? copy.fileTypes.image : copy.fileTypes.document}</small></span>
    <span className="announcement-file-download"><FaDownload /><span>{copy.download}</span></span>
  </a>
}
