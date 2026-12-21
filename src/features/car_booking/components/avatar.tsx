import { useEffect, useState } from 'react'
import { apiUrl } from '../../../services/api'

// รูปโปรไฟล์จริงจาก /avatars/user/<id> — ถ้าไม่มีรูป (โหลดไม่สำเร็จ/ไม่เคยตั้ง) แสดงตัวอักษรแรกของชื่อแทน
export default function CbAvatar({
  userId,
  name,
  small = false,
}: {
  userId: number
  name: string
  small?: boolean
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [userId])
  const fallback = name.trim().charAt(0) || '?'
  if (failed) {
    return (
      <span className={`cb-av cb-av--text${small ? ' cb-av--sm' : ''}`} aria-hidden="true">
        {fallback}
      </span>
    )
  }
  return (
    <img
      className={`cb-av cb-av--img${small ? ' cb-av--sm' : ''}`}
      src={apiUrl(`/avatars/user/${userId}`)}
      alt={name}
      onError={() => setFailed(true)}
    />
  )
}
