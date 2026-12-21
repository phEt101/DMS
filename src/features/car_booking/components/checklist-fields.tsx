import { CHECKLIST, type CheckDraft } from '../constants'

export default function ChecklistFields({
  namePrefix,
  values,
  onChange,
  comparePre,
  hints,
}: {
  namePrefix: string
  values: CheckDraft[]
  onChange: (next: CheckDraft[]) => void
  comparePre?: readonly string[]
  hints?: readonly string[]
}) {
  const update = (index: number, patch: Partial<CheckDraft>) => {
    onChange(values.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)))
  }

  return (
    <div className="cb-ckg">
      {CHECKLIST.map((label, index) => {
        const item = values[index] ?? { abnormal: false, note: '' }
        const previous = comparePre?.[index] ?? ''
        const normalLabel = comparePre && previous ? 'แก้แล้ว' : 'ปกติ'
        const abnormalLabel = comparePre && previous ? 'ยังไม่แก้' : 'ไม่ปกติ'
        const hint = hints?.[index] ?? ''
        return (
          <div className="cb-ck" key={label}>
            <div className="cb-ckr">
              <span>
                {label}
                <br />
                {comparePre ? (
                  <small className={previous ? 'cb-badt' : 'cb-hint'}>
                    ตอนรับรถ: {previous ? `ไม่ปกติ – ${previous}` : 'ปกติ'}
                  </small>
                ) : (
                  <small className="cb-hint">{hint}</small>
                )}
              </span>
              <span className="cb-seg">
                <label>
                  <input
                    type="radio"
                    name={`${namePrefix}-${index}`}
                    checked={!item.abnormal}
                    onChange={() => update(index, { abnormal: false })}
                  />
                  {normalLabel}
                </label>
                <label>
                  <input
                    type="radio"
                    name={`${namePrefix}-${index}`}
                    checked={item.abnormal}
                    onChange={() => update(index, { abnormal: true, note: item.note || previous || '' })}
                  />
                  {abnormalLabel}
                </label>
              </span>
            </div>
            {item.abnormal ? (
              <input
                className="cb-note-input"
                placeholder="หมายเหตุ (ระบุสิ่งที่พบ เช่น รอยขีดข่วน รอยบุบ)"
                value={item.note}
                onChange={(event) => update(index, { note: event.target.value })}
              />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
