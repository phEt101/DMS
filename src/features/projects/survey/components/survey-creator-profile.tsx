import { useState } from 'react'
import { createPortal } from 'react-dom'
import { avatarSrc } from '../../../../services/avatar'
import type { Survey } from '../types'

export default function SurveyCreatorProfile({ survey, compact = false }: { survey: Survey; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const avatarUrl = survey.creatorAvatarUrl ?? (survey.surveyedBy ? `/boswell-api/v1/avatars/user/${survey.surveyedBy}` : null)
  const image = avatarFailed ? null : avatarSrc(avatarUrl)
  const name = survey.creatorName?.trim()
  if (!image && !name) return null

  return <>
    <span className={`survey-creator-profile${compact ? ' is-compact' : ''}`}>
      {image && <button
        type="button"
        className="survey-creator-avatar-button"
        aria-label={`ดูรูปโปรไฟล์${name ? ` ${name}` : ''}`}
        title="ดูรูปโปรไฟล์"
        onClick={(event) => { event.stopPropagation(); setOpen(true) }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <img className="survey-creator-avatar" src={image} alt={name ? `รูปโปรไฟล์ ${name}` : 'รูปโปรไฟล์ผู้เพิ่มแบบสำรวจ'} onError={() => setAvatarFailed(true)} />
      </button>}
      {name && <span className="survey-creator-name">{name}</span>}
    </span>
    {open && image && createPortal(<div className="documents-avatar-lightbox survey-avatar-lightbox" role="dialog" aria-modal="true" aria-label="รูปโปรไฟล์ผู้เพิ่มแบบสำรวจ" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false) }}>
      <button type="button" className="modal-close documents-avatar-lightbox-close" aria-label="ปิด" onClick={() => setOpen(false)}>×</button>
      <img src={image} alt="รูปโปรไฟล์ผู้เพิ่มแบบสำรวจ" />
    </div>, document.body)}
  </>
}
