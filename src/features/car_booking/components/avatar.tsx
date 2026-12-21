const AVATAR_COLORS = ['#4f3be0', '#0e8a6c', '#b45309', '#be185d', '#1d4ed8', '#7c3aed', '#0e7490', '#b42318']

function colorFor(name: string): string {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length] ?? AVATAR_COLORS[0]
}

export default function CbAvatar({ name, small = false }: { name: string; small?: boolean }) {
  const color = colorFor(name)
  return (
    <span
      className={`cb-av${small ? ' cb-av--sm' : ''}`}
      style={{ backgroundColor: `${color}26`, borderColor: color, color }}
      aria-hidden="true"
    >
      {name.trim().charAt(0) || '?'}
    </span>
  )
}
