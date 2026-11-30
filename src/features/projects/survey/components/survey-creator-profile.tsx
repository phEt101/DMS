import { useState } from 'react'
import * as RadixDialog from '@radix-ui/react-dialog'
import { avatarSrc } from '../../../../services/avatar'
import type { Survey } from '../types'

function initials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
}

function ProfileValue({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null
  return <div className="survey-profile-value"><small>{label}</small><b>{value}</b></div>
}

export default function SurveyCreatorProfile({ survey, compact = false }: { survey: Survey; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const name = survey.creatorName?.trim()
  const avatarUrl = survey.creatorAvatarUrl ?? (survey.surveyedBy ? `/boswell-api/v1/avatars/user/${survey.surveyedBy}` : null)
  const image = avatarFailed ? null : avatarSrc(avatarUrl)
  if (!name) return null

  return <>
    <button
      type="button"
      className={`survey-creator-profile${compact ? ' is-compact' : ''}`}
      aria-label={`ดูโปรไฟล์ ${name}`}
      onClick={(event) => { event.stopPropagation(); setOpen(true) }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span className="survey-creator-avatar">{image ? <img src={image} alt="" onError={() => setAvatarFailed(true)} /> : initials(name)}</span>
      <span className="survey-creator-copy"><b>{name}</b><small>{survey.creatorDepartment || 'ผู้เพิ่มแบบสำรวจ'} · ดูโปรไฟล์</small></span>
    </button>
    <RadixDialog.Root open={open} onOpenChange={setOpen}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="documents-modal-backdrop" />
        <RadixDialog.Content className="dms-modal dms-create-doc-modal documents-detail-modal survey-creator-modal" onClick={(event) => event.stopPropagation()}>
          <RadixDialog.Title className="dms-modal-title">โปรไฟล์ผู้เพิ่มแบบสำรวจ</RadixDialog.Title>
          <RadixDialog.Description className="dms-modal-subtitle">ข้อมูลผู้สร้างแบบสำรวจนี้</RadixDialog.Description>
          <RadixDialog.Close asChild><button type="button" className="modal-close" aria-label="ปิด">×</button></RadixDialog.Close>
          <div className="survey-profile-card">
            <span className="survey-profile-avatar">{image ? <img src={image} alt={name} onError={() => setAvatarFailed(true)} /> : initials(name)}</span>
            <h2>{name}</h2>
            {survey.creatorRole && <span className="survey-profile-role">{survey.creatorRole}</span>}
          </div>
          <div className="survey-profile-grid">
            <ProfileValue label="แผนก" value={survey.creatorDepartment} />
            <ProfileValue label="อีเมล" value={survey.creatorEmail} />
            <ProfileValue label="เบอร์โทรศัพท์" value={survey.creatorPhone} />
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  </>
}
