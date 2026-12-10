export default function TimeSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [hour = '', minute = '00'] = value.split(':')
  return <div className="sele-time-select"><select className="dms-form-input" value={hour} required onChange={e => onChange(`${e.target.value}:${minute || '00'}`)}><option value="">HH</option>{Array.from({ length: 24 }, (_, i) => <option key={i} value={String(i).padStart(2, '0')}>{String(i).padStart(2, '0')}</option>)}</select><span>:</span><select className="dms-form-input" value={minute || '00'} required onChange={e => onChange(`${hour || '00'}:${e.target.value}`)}><option value="00">00</option><option value="30">30</option></select></div>
}
