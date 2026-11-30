import { useEffect, useMemo, useState } from 'react'
import { FaArrowLeft, FaArrowRight, FaBullhorn, FaCalendarDay, FaPaperclip, FaUmbrellaBeach, FaXmark } from 'react-icons/fa6'
import type { MockDocument } from '../document-types'
import { announcementFileUrl, listAnnouncements, type Announcement } from '../announcements/services/announcements.service'

type Props = {
  documents: MockDocument[]
  language: 'th' | 'en'
  leaveTypes: Record<string, string>
  onOpenLeave: (id: number) => void
}
type CalendarEvent = { id: string; day: string; end: string; kind: 'leave' | 'announcement'; title: string; detail: string; documentId?: number; announcement?: Announcement }

function dateKey(value?: string | null) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}
function addDays(value: string, amount: number) {
  const date = new Date(`${value}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}
function mondayFirstOffset(value: string) {
  const day = new Date(`${value}T12:00:00Z`).getUTCDay()
  return (day + 6) % 7
}

export default function DocCalendar({ documents, language, leaveTypes, onOpenLeave }: Props) {
  const today = dateKey(new Date().toISOString())
  const [month, setMonth] = useState(() => `${today.slice(0, 7)}-01`)
  const [selectedDay, setSelectedDay] = useState(today)
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [openedAnnouncement, setOpenedAnnouncement] = useState<Announcement | null>(null)
  const [announcementError, setAnnouncementError] = useState('')
  const [announcementLoading, setAnnouncementLoading] = useState(true)

  useEffect(() => {
    let active = true
    listAnnouncements().then(({ data }) => {
      if (active) setAnnouncements(data.filter((item) => item.status === 'published'))
    }).catch(() => {
      if (active) setAnnouncementError(language === 'th' ? 'โหลดประกาศไม่สำเร็จ' : 'Could not load announcements')
    }).finally(() => { if (active) setAnnouncementLoading(false) })
    return () => { active = false }
  }, [language])

  const events = useMemo<CalendarEvent[]>(() => [
    ...documents.filter((doc) => doc.kind === 'leave' && !['rejected', 'cancelled'].includes(doc.status) && doc.from).map((doc) => ({
      id: `leave-${doc.id}`, day: dateKey(doc.from), end: dateKey(doc.to || doc.from), kind: 'leave' as const,
      title: leaveTypes[doc.leaveType ?? ''] ?? doc.title, detail: `${doc.employee} · ${doc.status === 'approved' ? (language === 'th' ? 'อนุมัติแล้ว' : 'Approved') : (language === 'th' ? 'รอพิจารณา' : 'Pending')}`,
      documentId: doc.id,
    })),
    ...announcements.map((item) => {
      const start = dateKey(item.publishedAt) || dateKey(item.createdAt)
      return { id: `announcement-${item.id}`, day: start, end: dateKey(item.expiresAt) || start, kind: 'announcement' as const, title: item.title, detail: item.summary || (language === 'th' ? 'ประกาศ' : 'Announcement'), announcement: item }
    }).filter((event) => event.day),
  ].filter((event) => event.day), [documents, leaveTypes, language, announcements])

  const monthStart = month
  const firstCell = addDays(monthStart, -mondayFirstOffset(monthStart))
  const days = Array.from({ length: 42 }, (_, index) => addDays(firstCell, index))
  const monthLabel = new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}T12:00:00Z`))
  const weekdays = language === 'th' ? ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const selectedEvents = events.filter((event) => event.day <= selectedDay && event.end >= selectedDay).sort((a, b) => a.kind.localeCompare(b.kind))
  const monthStep = (amount: number) => {
    const date = new Date(`${month}T12:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + amount)
    const next = date.toISOString().slice(0, 7) + '-01'
    setMonth(next)
    setSelectedDay(next)
  }
  useEffect(() => {
    if (!openedAnnouncement) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenedAnnouncement(null) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [openedAnnouncement])

  return <section className="doc-calendar" aria-label={language === 'th' ? 'ปฏิทินเอกสาร' : 'Document calendar'}>
    <div className="doc-calendar-toolbar">
      <div><p>{language === 'th' ? 'กำหนดการของคุณ' : 'Your schedule'}</p><h2>{monthLabel}</h2></div>
      <div className="doc-calendar-nav">
        <button type="button" onClick={() => monthStep(-1)} aria-label={language === 'th' ? 'เดือนก่อนหน้า' : 'Previous month'}><FaArrowLeft /></button>
        <button type="button" className="doc-calendar-today" onClick={() => { setMonth(`${today.slice(0, 7)}-01`); setSelectedDay(today) }}>{language === 'th' ? 'วันนี้' : 'Today'}</button>
        <button type="button" onClick={() => monthStep(1)} aria-label={language === 'th' ? 'เดือนถัดไป' : 'Next month'}><FaArrowRight /></button>
      </div>
    </div>
    <div className="doc-calendar-legend"><span><i className="leave" />{language === 'th' ? 'วันลา' : 'Leave'}</span><span><i className="announcement" />{language === 'th' ? 'ประกาศ / วันพิเศษ' : 'Announcements / special days'}</span></div>
    <div className="doc-calendar-grid" role="grid">
      {weekdays.map((day) => <div key={day} className="doc-calendar-weekday" role="columnheader">{day}</div>)}
      {days.map((day) => {
        const dayEvents = events.filter((event) => event.day <= day && event.end >= day)
        const inMonth = day.slice(0, 7) === month.slice(0, 7)
        return <button key={day} type="button" role="gridcell" aria-selected={selectedDay === day} onClick={() => setSelectedDay(day)} className={`doc-calendar-cell${inMonth ? '' : ' is-outside'}${today === day ? ' is-today' : ''}${selectedDay === day ? ' is-selected' : ''}`}>
          <span className="doc-calendar-number">{new Intl.NumberFormat(language === 'th' ? 'th-TH' : 'en-GB').format(new Date(`${day}T12:00:00Z`).getUTCDate())}</span>
          <span className="doc-calendar-dots">{dayEvents.slice(0, 4).map((event) => <i key={event.id} className={event.kind} title={event.title} />)}</span>
          {dayEvents.slice(0, 2).map((event) => <span key={event.id} className={`doc-calendar-chip ${event.kind}`}>{event.title}</span>)}
          {dayEvents.length > 2 && <small>+{dayEvents.length - 2}</small>}
        </button>
      })}
    </div>
    <div className="doc-calendar-agenda">
      <div className="doc-calendar-agenda-heading"><div><span>{language === 'th' ? 'รายการประจำวัน' : 'Day agenda'}</span><h3>{new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${selectedDay}T12:00:00Z`))}</h3></div><span>{selectedEvents.length} {language === 'th' ? 'รายการ' : 'items'}</span></div>
      {announcementLoading && <p className="doc-calendar-message">{language === 'th' ? 'กำลังโหลดประกาศ…' : 'Loading announcements…'}</p>}
      {announcementError && <p className="doc-calendar-message is-error">{announcementError}</p>}
      {!selectedEvents.length && !announcementLoading ? <p className="doc-calendar-empty"><FaCalendarDay />{language === 'th' ? 'วันนี้ยังไม่มีกิจกรรม' : 'No events for this day'}</p> : selectedEvents.map((event) => {
        const content = <><span className="doc-calendar-event-icon">{event.kind === 'leave' ? <FaUmbrellaBeach /> : <FaBullhorn />}</span><span className="doc-calendar-event-copy"><strong>{event.title}</strong><small>{event.detail}</small></span><span className="doc-calendar-event-range">{event.day === event.end ? event.day : `${event.day} – ${event.end}`}</span></>
        return event.documentId
          ? <button type="button" key={event.id} className={`doc-calendar-event ${event.kind}`} onClick={() => onOpenLeave(event.documentId!)}>{content}</button>
          : <button type="button" key={event.id} className={`doc-calendar-event ${event.kind}`} onClick={() => event.announcement && setOpenedAnnouncement(event.announcement)}>{content}</button>
      })}
    </div>
    {openedAnnouncement && <div className="doc-calendar-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpenedAnnouncement(null) }}>
      <section className="doc-calendar-announcement-dialog" role="dialog" aria-modal="true" aria-labelledby="doc-calendar-announcement-title">
        <button type="button" className="doc-calendar-modal-close" onClick={() => setOpenedAnnouncement(null)} aria-label={language === 'th' ? 'ปิด' : 'Close'}><FaXmark /></button>
        <span className="doc-calendar-modal-category"><FaBullhorn /> {language === 'th' ? 'ประกาศ' : 'Announcement'}</span>
        <time>{new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(new Date(openedAnnouncement.publishedAt ?? openedAnnouncement.createdAt))}</time>
        <h2 id="doc-calendar-announcement-title">{openedAnnouncement.title}</h2>
        {openedAnnouncement.summary && <p className="doc-calendar-modal-summary">{openedAnnouncement.summary}</p>}
        <p className="doc-calendar-modal-author">{language === 'th' ? 'ประกาศโดย' : 'Posted by'} {openedAnnouncement.author}</p>
        <div className="doc-calendar-modal-content">{openedAnnouncement.content}</div>
        {openedAnnouncement.expiresAt && <p className="doc-calendar-modal-expiry">{language === 'th' ? 'แสดงถึงวันที่' : 'Valid through'} {new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${openedAnnouncement.expiresAt.slice(0, 10)}T12:00:00Z`))}</p>}
        {!!openedAnnouncement.files.length && <div className="doc-calendar-modal-files">{openedAnnouncement.files.map((file) => {
          const url = announcementFileUrl(openedAnnouncement.id, file.id, file.mimeType.startsWith('image/'))
          return file.mimeType.startsWith('image/')
            ? <a key={file.id} className="doc-calendar-modal-image" href={url} target="_blank" rel="noreferrer"><img src={url} alt="" loading="lazy" /></a>
            : <a key={file.id} className="doc-calendar-modal-file" href={url} target="_blank" rel="noreferrer"><FaPaperclip /> <span>{file.fileName}</span><small>{language === 'th' ? 'เปิดไฟล์' : 'Open file'}</small></a>
        })}</div>}
      </section>
    </div>}
  </section>
}
