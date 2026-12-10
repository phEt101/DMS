import type { ReactNode } from "react";

type Item = {
  id: number; employee_name: string; status: string; activity_date: string;
  activity_type: "outside" | "internal";
  start_time: string; end_time: string; customer_company: string; address: string;
  project: string; customer_name: string; position: string; phone: string;
  details: string; notes: string;
  info_request_note?: string | null;
};
type Row = Item & { items?: Item[] };

type Props = { row: Row; ui: Record<string, string>; dateText?: (value: string) => string; onClose: () => void; onCancel: () => void; onEdit: () => void; onApprove?: () => void; onReject?: () => void; canApprove?: boolean; allowCancel?: boolean; allowEdit?: boolean };

const value = (text: string) => text || "—";
const Field = ({ label, children, full = false }: { label: string; children: ReactNode; full?: boolean }) => (
  <div className={`dms-form-field documents-readonly-field${full ? " dms-form-field--full" : ""}`}>
    <span className="dms-form-label">{label}</span>
    <div className="documents-readonly-value">{children}</div>
  </div>
);

export default function SaleActivityDetailModal({ row, ui, dateText, onClose, onCancel, onEdit, onApprove, onReject, canApprove = false, allowCancel = false, allowEdit = false }: Props) {
  const canCancel = allowCancel && !["approved", "cancelled", "rejected"].includes(row.status);
  const canEdit = allowEdit && !["approved", "cancelled", "rejected"].includes(row.status);
  const statusText = ({ draft: ui.statusDraft, pending_manager: ui.statusPendingManager, pending_hr: ui.statusPendingHr, pending_executive: ui.statusPendingExecutive, approved: ui.statusApproved, rejected: ui.statusRejected, cancelled: ui.statusCancelled } as Record<string, string | undefined>)[row.status] ?? row.status;
  const displayDate = dateText ? dateText(row.activity_date) : row.activity_date;
  const items = row.items?.length ? row.items : [row];
  return <div className="documents-modal-backdrop" role="presentation" onClick={onClose}>
    <section className="dms-modal dms-create-doc-modal documents-detail-modal sele-detail-modal-v2" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
      <h2 className="dms-modal-title">{ui.detail}</h2>
      <p className="dms-modal-subtitle">{displayDate}{items.length > 1 ? ` · ${items.length} ${ui.item}` : ""}</p>
      <button type="button" className="modal-close documents-detail-close" onClick={onClose}>×</button>
      <div className="dms-create-doc-body documents-detail-body">
        <section className="dms-pm-create-section documents-detail-section">
          <div className="documents-detail-header"><div><span className={`dms-card-status ${row.status === "approved" ? "is-done" : row.status === "cancelled" || row.status === "rejected" ? "is-cancelled" : "is-submitted"}`}>{statusText}</span><span className={`sele-detail-type is-${row.activity_type}`}>{row.activity_type === "internal" ? ui.internal : ui.outside}</span><h2>{value(row.project || row.customer_company)}</h2></div></div>
          <h3>{ui.submitter}</h3>
          <div className="documents-detail-submitter"><span className="documents-detail-avatar documents-detail-avatar--fallback">{row.employee_name.slice(0, 2).toUpperCase()}</span><div className="documents-detail-submitter-copy"><strong>{row.employee_name}</strong></div></div>
          <div className="dms-pm-create-grid"><Field label={ui.employee}>{row.employee_name}</Field><Field label={ui.status}>{statusText}</Field><Field label={ui.from}>{displayDate}</Field></div>
        </section>
        {row.status === "rejected" && row.info_request_note && <section className="sele-info-request-panel" aria-label={ui.infoRequestTitle}>
          <h3>{ui.infoRequestTitle}</h3>
          <p><span className="sele-info-request-label">{ui.infoRequestNoteLabel}:</span> <span className="sele-info-request-text">{row.info_request_note}</span></p>
        </section>}
        {items.map((item, index) => (
          <fieldset className="sele-work-item sele-detail-item" key={item.id ?? index}>
            <legend>{ui.item} {index + 1}</legend>
            <div className="documents-form-fields sele-item-grid sele-detail-readonly-grid">
              <Field label={ui.start}>{value(item.start_time)}</Field><Field label={ui.end}>{value(item.end_time)}</Field>
              <Field label={ui.company}>{value(item.customer_company)}</Field><Field label={ui.address}>{value(item.address)}</Field>
              <Field label={ui.project}>{value(item.project)}</Field><Field label={ui.customerName}>{value(item.customer_name)}</Field>
              <Field label={ui.position}>{value(item.position)}</Field><Field label={ui.phone}>{value(item.phone)}</Field>
              <Field label={ui.details} full>{value(item.details)}</Field><Field label={ui.notes} full>{value(item.notes)}</Field>
            </div>
          </fieldset>
        ))}
      </div>
      <div className="documents-modal-actions documents-detail-actions sele-detail-footer">
        {canApprove && onReject && <button type="button" className="dms-create-btn sele-detail-reject-btn" onClick={onReject}>{ui.reject}</button>}
        {canApprove && onApprove && <button type="button" className="dms-create-btn sele-detail-approve-btn" onClick={onApprove}>{ui.approve}</button>}
        {canCancel && <button type="button" className="dms-create-btn sele-detail-cancel-btn" onClick={onCancel}>{ui.cancelRequest}</button>}
        {canEdit && <button type="button" className="dms-create-btn sele-detail-edit-btn" onClick={onEdit}>{ui.edit}</button>}
      </div>
    </section>
  </div>;
}
