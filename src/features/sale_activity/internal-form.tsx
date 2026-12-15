import { useState, type FormEvent } from "react";
import TimeSelect from './components/time-select';
import { getBangkokDateDaysBefore, getDefaultWorkTimeRange, getTodayBangkok } from './time-defaults';
type Item = {
  start_time: string;
  end_time: string;
  customer_company: string;
  address: string;
  project: string;
  customer_name: string;
  position: string;
  phone: string;
  details: string;
  notes: string;
};
const empty = (): Item => {
  const times = getDefaultWorkTimeRange();
  return {
  start_time: times.start,
  end_time: times.end,
  customer_company: "",
  address: "",
  project: "",
  customer_name: "",
  position: "",
  phone: "",
  details: "",
  notes: "",
  };
};
export default function InternalForm({
  t,
  saving,
  onClose,
  onBack,
  onSubmit,
  initialRow,
  fixDays = 7,
}: any) {
  const normalizeItem = (row: Partial<Item> = {}) => {
    const defaults = empty();
    return {
      ...defaults,
      ...row,
      start_time: String(row.start_time ?? defaults.start_time).slice(0, 5),
      end_time: String(row.end_time ?? defaults.end_time).slice(0, 5),
      phone: String(row.phone ?? '').trim() === '-'
        ? '-'
        : String(row.phone ?? '').replace(/\D/g, '').slice(0, 10),
    };
  };
  const initialItems = initialRow?.items?.length
    ? initialRow.items.map((row: Partial<Item>) => normalizeItem(row))
    : [normalizeItem(initialRow ?? {})];
  const [date, setDate] = useState(initialRow?.activity_date ?? getTodayBangkok()),
    [items, setItems] = useState<Item[]>(initialItems),
    [open, setOpen] = useState(new Set([0]));
  const minDate = getBangkokDateDaysBefore(fixDays);
  t = {
    ...t,
    address: t.address ?? "ที่อยู่",
    customerName: t.customerName ?? "ชื่อลูกค้า",
    position: t.position ?? "ตำแหน่ง",
    phone: t.phone ?? "เบอร์โทรลูกค้า",
    item: t.item ?? "รายการงาน",
    addItem: t.addItem ?? "เพิ่มรายการงาน",
  };
  const update = (i: number, k: keyof Item, v: string) =>
    setItems((a) => a.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (e.currentTarget.reportValidity())
      onSubmit(e, { activity_type: "internal", activity_date: date, items });
  };
  return (
    <div className="documents-modal-backdrop">
      <form
        className="dms-modal dms-create-doc-modal documents-submission-modal sele-internal-modal"
        onSubmit={submit}
      >
        <h2 className="dms-modal-title">{t.internal}</h2>
        <p className="dms-modal-subtitle">{t.internalHint}</p>
        <button type="button" className="modal-close" onClick={onClose}>
          ×
        </button>
        <div className="dms-create-doc-body documents-submission-body">
          <label className="dms-form-field">
            <span className="dms-form-label">
              {t.date} <em className="sele-required-mark">*</em>
            </span>
            <input
              className="dms-form-input"
              type="date"
              min={minDate}
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          {items.map((item, i) => {
            const expanded = open.has(i);
            const summary = [
              item.start_time && item.end_time
                ? `เวลา: ${item.start_time}–${item.end_time}`
                : "",
              item.customer_company
                ? `บริษัท/หน่วยงาน: ${item.customer_company}`
                : "",
              item.address ? `ที่อยู่: ${item.address}` : "",
              item.project ? `โครงการ/งาน: ${item.project}` : "",
            ]
              .filter(Boolean)
              .join("\n");
            return (
              <fieldset className="sele-work-item" key={i}>
                <legend>
                  <button
                    type="button"
                    className="sele-item-toggle"
                    onClick={() =>
                      setOpen((a) => {
                        const n = new Set(a);
                        n.has(i) ? n.delete(i) : n.add(i);
                        return n;
                      })
                    }
                  >
                    {t.item} {i + 1}
                    <span>{expanded ? "⌃" : "⌄"}</span>
                  </button>
                </legend>
                {!expanded && (
                  <div className="sele-item-summary">
                    {summary || "ยังไม่มีข้อมูลรายการ"}
                  </div>
                )}
                {expanded && (
                  <div className="documents-form-fields sele-item-grid">
                    {[
                      ["start_time", t.start, "time", true],
                      ["end_time", t.end, "time", true],
                      ["customer_company", t.company, "text", true],
                      ["address", t.address, "text", true],
                      ["project", t.project, "text", true],
                      ["customer_name", t.customerName, "text", true],
                      ["position", t.position, "text", false],
                      ["phone", t.phone, "tel", true],
                      ["details", t.details, "textarea", true],
                      ["notes", t.notes, "textarea", false],
                    ].map(([k, label, type, req]) => (
                      <label className="dms-form-field" key={k}>
                        <span className="dms-form-label">
                          {label}{" "}
                          {req && <em className="sele-required-mark">*</em>}
                        </span>
                        {type === "textarea" ? (
                          <textarea
                            className="dms-form-input"
                            required={Boolean(req)}
                            value={item[k as keyof Item]}
                            onChange={(e) =>
                              update(i, k as keyof Item, e.target.value)
                            }
                          />
                        ) : type === "time" ? (
                          <TimeSelect value={item[k as keyof Item]} onChange={(value) => update(i, k as keyof Item, value)} />
                        ) : (
                          <input
                            className="dms-form-input"
                            type={type}
                            step={type === "time" ? 1800 : undefined}
                            inputMode={k === "phone" ? "tel" : undefined}
                            pattern={k === "phone" ? "(?:[0-9]{1,10}|-)" : undefined}
                            maxLength={k === "phone" ? 10 : undefined}
                            required={Boolean(req)}
                            value={item[k as keyof Item]}
                            onChange={(e) => update(
                              i,
                              k as keyof Item,
                              k === "phone"
                                ? (e.target.value === "-" ? "-" : e.target.value.replace(/\D/g, "").slice(0, 10))
                                : e.target.value,
                            )}
                          />
                        )}
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            );
          })}
          <button
            type="button"
            className="dms-back-btn"
            onClick={() => {
              setItems((a) => [...a, empty()]);
              setOpen((a) => new Set(a).add(items.length));
            }}
          >
            + {t.addItem}
          </button>
        </div>
        <div className="documents-modal-actions documents-submission-actions">
          <button type="button" className="dms-back-btn" onClick={onBack}>
            {t.changeType}
          </button>
          <button type="submit" className="dms-create-btn" disabled={saving}>
            {saving ? t.saving : t.save}
          </button>
        </div>
      </form>
    </div>
  );
}
