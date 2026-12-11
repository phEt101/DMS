import type { ReactNode } from "react";

type Item = {
  id: number;
  employee_name: string;
  employee_department?: string | null;
  status: string;
  activity_date: string;
  activity_type: "outside" | "internal";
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

type ReviewEvent = {
  id?: number;
  round_no?: number | null;
  stage?: string | null;
  action?: string | null;
  note?: string | null;
  created_at?: string | null;
  actor_name?: string | null;
};

type Row = Item & {
  items?: Item[];
  revision_no?: number | null;
  record_version?: number | null;
  source_request_no?: string | null;
  source_rejection_note?: string | null;
  rejection_reason?: string | null;
  info_request_note?: string | null;
  created_at?: string | null;
  submitted_at?: string | null;
  review_history?: ReviewEvent[];
};

type Props = {
  row: Row;
  ui: Record<string, string>;
  dateText?: (value: string) => string;
  onClose: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onApprove?: () => void;
  onReject?: () => void;
  canApprove?: boolean;
  allowCancel?: boolean;
  allowEdit?: boolean;
  allowResubmit?: boolean;
};

const text = (value: unknown) => String(value ?? "").trim() || "—";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "?";
}

function dateTime(value: string | null | undefined) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

function Field({ label, children, full = false }: { label: string; children: ReactNode; full?: boolean }) {
  return <div className={`dms-form-field documents-readonly-field${full ? " dms-form-field--full" : ""}`}>
    <span className="dms-form-label">{label}</span>
    <div className="documents-readonly-value">{children}</div>
  </div>;
}

function stageLabel(stage: string | null | undefined, ui: Record<string, string>) {
  const key = String(stage ?? "").toLowerCase();
  if (key === "submitter" || key === "ผู้ยื่น") return ui.submitted;
  if (key === "manager" || key === "pending_manager" || key === "ผู้จัดการแผนก") return ui.manager;
  if (key === "hr" || key === "pending_hr") return ui.hr;
  if (key === "executive" || key === "pending_executive") return ui.executive;
  return stage || "—";
}

export default function SaleActivityDetailModal({
  row,
  ui,
  dateText,
  onClose,
  onCancel,
  onEdit,
  onApprove,
  onReject,
  canApprove = false,
  allowCancel = false,
  allowEdit = false,
  allowResubmit = false,
}: Props) {
  const statusLabels: Record<string, string | undefined> = {
    draft: ui.statusDraft,
    pending_manager: ui.statusPendingManager,
    pending_hr: ui.statusPendingHr,
    pending_executive: ui.statusPendingExecutive,
    approved: ui.statusApproved,
    rejected: ui.statusRejected,
    cancelled: ui.statusCancelled,
  };
  const statusText = statusLabels[row.status] ?? row.status;
  const displayDate = dateText ? dateText(row.activity_date) : row.activity_date;
  const submittedAt = dateTime(row.submitted_at || row.created_at) || displayDate;
  const items = row.items?.length ? row.items : [row];
  const history = row.review_history ?? [];
  const revisionNo = Number.isFinite(Number(row.revision_no))
    ? Number(row.revision_no)
    : Math.max(0, Number(row.record_version ?? 1) - 1);
  const rejection = row.rejection_reason || row.source_rejection_note || history.slice().reverse().find((entry) => entry.action === "rejected")?.note || "";
  const infoRequest = row.info_request_note || history.slice().reverse().find((entry) => entry.action === "requested_info")?.note || "";
  const isRejected = row.status === "rejected";
  const canCancel = allowCancel && !["approved", "cancelled", "rejected"].includes(row.status);
  const canEdit = allowEdit && !["approved", "cancelled", "rejected"].includes(row.status);
  const canResubmit = allowResubmit && isRejected;
  const activityLabel = row.activity_type === "internal" ? ui.internal : ui.outside;
  const recordNo = row.source_request_no || `SALE-${String(row.id).padStart(6, "0")}`;
  const pendingStage = row.status === "pending_manager" ? "manager" : row.status === "pending_hr" ? "hr" : row.status === "pending_executive" ? "executive" : "";
  const stages = row.activity_type === "outside" ? ["submitter", "manager", "hr"] : ["submitter", "manager"];
  const roundNumbers = Array.from(new Set(history.map((entry) => Number(entry.round_no)).filter((round) => Number.isFinite(round) && round > 0))).sort((a, b) => a - b);
  // SALE approval logs may predate round_no. Keep them visible in the same
  // review-history block used by the document detail modal instead of dropping
  // the history section altogether.
  if (history.length > 0 && roundNumbers.length === 0) roundNumbers.push(1);

  return <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="dms-modal dms-create-doc-modal documents-detail-modal" role="dialog" aria-modal="true" aria-labelledby="sale-activity-detail-title">
      <h2 className="dms-modal-title" id="sale-activity-detail-title">{ui.detail}</h2>
      <p className="dms-modal-subtitle">{recordNo} · {ui.submittedAt || "ยื่นเมื่อ"} {submittedAt}</p>
      <button type="button" className="modal-close documents-detail-close" aria-label={ui.close || "ปิด"} onClick={onClose}>×</button>
      <div className="dms-create-doc-body documents-detail-body">
        <div className="documents-detail-header">
          <div>
            <span className={`dms-card-status ${row.status === "approved" ? "is-done" : isRejected || row.status === "cancelled" ? "is-cancelled" : "is-submitted"}`}>{statusText}</span>
            <span className="documents-revision-badge">{activityLabel}</span>
            {revisionNo > 0 && <span className="documents-revision-badge">{ui.revisionNo.replace("{n}", String(revisionNo))}</span>}
            <h2>{text(row.project || row.customer_company || row.details)}</h2>
          </div>
          {canResubmit && <button type="button" className="documents-primary documents-detail-resubmit" onClick={onEdit}>{ui.resubmit}</button>}
        </div>

        {isRejected && rejection && <section className="documents-rejection-panel">
          <div className="documents-rejection-head"><span className="documents-rejection-mark">!</span><h3>{ui.rejectionReason}</h3><small>{displayDate}</small></div>
          <p className="documents-rejection-reason">{rejection}</p>
          {history.slice().reverse().find((entry) => entry.action === "rejected")?.actor_name && <div className="documents-rejection-by">{ui.rejectedBy || "โดย"} {history.slice().reverse().find((entry) => entry.action === "rejected")?.actor_name}</div>}
        </section>}
        {!isRejected && infoRequest && <section className="documents-rejection-panel is-info">
          <div className="documents-rejection-head"><span className="documents-rejection-mark">i</span><h3>{ui.infoRequestTitle || ui.reviewRequestedInfo}</h3></div>
          <p className="documents-rejection-reason">{infoRequest}</p>
        </section>}

        <section className="dms-pm-create-section documents-detail-section">
          <h3>{ui.submitterInfo || ui.submitter}</h3>
          <div className="documents-detail-submitter">
            <span className="documents-detail-avatar documents-detail-avatar--fallback">{initials(row.employee_name)}</span>
            <div className="documents-detail-submitter-copy"><strong>{row.employee_name}</strong><small>{text(row.employee_department)}</small></div>
          </div>
          <div className="dms-pm-create-grid">
            <Field label={ui.employee}>{text(row.employee_name)}</Field>
            <Field label={ui.department}>{text(row.employee_department)}</Field>
            <Field label={ui.kind || "ประเภทการบันทึก"}>{activityLabel}</Field>
            <Field label={ui.from}>{displayDate}</Field>
            <Field label={ui.number || "เลขที่รายการ"}>{recordNo}</Field>
            <Field label={ui.status}>{statusText}</Field>
          </div>
        </section>

        <section className="dms-pm-create-section documents-detail-section">
          <h3>{ui.request || "รายละเอียดคำขอ"}</h3>
          {items.map((item, index) => <section className="dms-pm-create-section documents-detail-section" key={item.id ?? index}>
            <h3>{ui.item || "รายการงาน"} {index + 1}</h3>
            <div className="dms-pm-create-grid">
              <Field label={ui.start}>{text(item.start_time)}</Field><Field label={ui.end}>{text(item.end_time)}</Field>
              <Field label={ui.company}>{text(item.customer_company)}</Field><Field label={ui.address}>{text(item.address)}</Field>
              <Field label={ui.project}>{text(item.project)}</Field><Field label={ui.customerName}>{text(item.customer_name)}</Field>
              <Field label={ui.position}>{text(item.position)}</Field><Field label={ui.phone}>{text(item.phone)}</Field>
              <Field label={ui.details} full>{text(item.details)}</Field><Field label={ui.notes} full>{text(item.notes)}</Field>
            </div>
          </section>)}
        </section>

        <section className="dms-pm-create-section documents-detail-section">
          <h3>{ui.workflow || "ขั้นตอนการพิจารณา"}</h3>
          <div className="documents-workflow-steps">
            {stages.map((stage) => {
              const event = history.slice().reverse().find((entry) => String(entry.stage ?? "").toLowerCase().includes(stage) || (stage === "manager" && String(entry.stage ?? "").toLowerCase().includes("mgr")));
              const rejected = event?.action === "rejected";
              const done = stage === "submitter" || Boolean(event?.action === "approved") || row.status === "approved";
              const current = pendingStage === stage;
              const label = stageLabel(stage, ui);
              const detail = event ? `${event.actor_name || ""}${event.created_at ? ` · ${dateTime(event.created_at)}` : ""}` : current ? (ui.waiting || "รอดำเนินการ") : stage === "submitter" ? `${ui.submittedAt || "ยื่นเมื่อ"} ${submittedAt}` : (ui.notStarted || "ยังไม่เริ่ม");
              return <div className={`documents-workflow-step ${rejected ? "is-rejected" : done ? "is-done" : current ? "is-current" : ""}`} key={stage}>
                <span>{rejected ? "!" : done ? "✓" : "•"}</span>
                <div className="documents-workflow-person"><div className="documents-workflow-copy"><b>{label}</b><small>{detail}</small></div></div>
              </div>;
            })}
          </div>
        </section>

        {roundNumbers.length > 0 && <section className="dms-pm-create-section documents-detail-section">
          <h3>{ui.reviewHistory}</h3>
          <div className="documents-review-rounds">
            {roundNumbers.map((round) => {
              const roundEvents = history.filter((event) => (Number(event.round_no) || 1) === round);
              const reasonEvent = roundEvents.slice().reverse().find((event) =>
                (event.action === "rejected" || event.action === "requested_info") && Boolean(event.note),
              );
              const roundDate = roundEvents.find((event) => event.created_at)?.created_at;
              const reasonLabel = reasonEvent?.action === "requested_info"
                ? (ui.infoRequestTitle || ui.reviewRequestedInfo)
                : ui.rejectionReason;

              return <article className="documents-review-round" key={round}>
                <div className="documents-review-round-head">
                  <b>{ui.reviewRound} {round}</b>
                  <small>{roundDate ? dateTime(roundDate) : ""}</small>
                </div>
                {reasonEvent?.note && <p className="documents-review-round-note">
                  <b>{reasonLabel}:</b> {reasonEvent.note}
                </p>}
              </article>;
            })}
          </div>
        </section>}

        <section className="dms-pm-create-section documents-detail-section"><h3>{ui.portraits || "รูปผู้เกี่ยวข้อง"}</h3><div className="documents-portrait-list">{stages.map((stage) => <div className="documents-portrait-card documents-portrait-card--pending" key={stage}><div className="documents-portrait-empty">{stage === "submitter" ? initials(row.employee_name) : "•"}</div><b>{stageLabel(stage, ui)}</b><small>{stage === "submitter" ? row.employee_name : pendingStage === stage ? (ui.waiting || "รอดำเนินการ") : (ui.notStarted || "ยังไม่เริ่ม")}</small></div>)}</div></section>

        <section className="dms-pm-create-section documents-detail-section">
          <h3>{ui.signature || "ลายเซ็น"}</h3>
          <div className="documents-signature-list">
            {stages.map((stage) => {
              const event = history.slice().reverse().find((entry) => entry.action === "approved" && (String(entry.stage ?? "").toLowerCase().includes(stage) || (stage === "manager" && String(entry.stage ?? "").toLowerCase().includes("mgr"))));
              return <div className="documents-signature-card" key={stage}>
                <div className="documents-signature-image documents-signature-image--empty">{event ? (ui.confirmedNoSign || "ยืนยันแล้ว") : (ui.notStarted || "ยังไม่เริ่ม")}</div>
                <b>{stageLabel(stage, ui)}</b>
                <small>{event?.actor_name || (stage === "submitter" ? row.employee_name : ui.waiting || "รอดำเนินการ")}{event?.created_at ? ` · ${dateTime(event.created_at)}` : ""}</small>
              </div>;
            })}
          </div>
        </section>
      </div>
      {(canApprove || canCancel || canEdit || canResubmit) && <div className="documents-modal-actions documents-detail-actions documents-detail-footer">
        {canCancel && <button type="button" className="dms-back-btn documents-detail-cancel" onClick={onCancel}>{ui.cancelRequest}</button>}
        {canEdit && <button type="button" className="dms-back-btn documents-detail-edit" onClick={onEdit}>{ui.edit}</button>}
        {canApprove && onReject && <button type="button" className="documents-reject documents-detail-reject" onClick={onReject}>{ui.reject}</button>}
        {canApprove && onApprove && <button type="button" className="dms-create-btn documents-detail-approve" onClick={onApprove}>{ui.approve}</button>}
      </div>}
    </section>
  </div>;
}
