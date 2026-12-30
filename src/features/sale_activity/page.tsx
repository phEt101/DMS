import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Translations } from "../../locales";
import { request } from "../../services/api";
import { useAuth } from "../auth/hooks/use-auth";
import "../doc/report/outing-report.css";
import "../doc/documents.css";
import "./style.css";
import { FaList, FaMagnifyingGlass, FaTableCellsLarge, FaUser, FaUsers } from "react-icons/fa6";
import { PaginationFooter } from "../../components/pagination-footer";
import SaleEntryModal from "./entry-modal";
import SaleActivityDetailModal from "./detail-modal";
import { useConfirmDialog } from "../../components/confirm-dialog-provider";
import { useToast } from "../../components/toast-provider";
import DocRejectModal from "../doc/all-documents/components/doc-reject-modal";
import { getMySignature, getPolicy } from "../doc/services/employee-requests.service";
import SaleApprovalSignatureModal from "./approval-signature-modal";
import { exportSaleDocx, exportSalePdf, exportSaleXlsx } from "./report-export";

const dateInputValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const fields = [
  ["activity_date", "วันที่", "date", 10],
  ["start_time", "เวลาเริ่ม", "time", 5],
  ["end_time", "เวลาสิ้นสุด", "time", 5],
  ["customer_company", "บริษัท", "text", 255],
  ["address", "ที่อยู่", "text", 4000],
  ["project", "โครงการ", "text", 255],
  ["customer_name", "ชื่อลูกค้า", "text", 255],
  ["position", "ตำแหน่ง", "text", 255],
  ["phone", "เบอร์โทร", "tel", 50],
  ["details", "รายละเอียดงาน", "textarea", 10000],
  ["notes", "หมายเหตุ", "textarea", 4000],
] as const;
type ActivityRow = Record<(typeof fields)[number][0], string> & {
  id: number;
  employee_name: string;
  user_id: number;
  batch_id: number | null;
  item_no: number | null;
  record_version: number;
  status: string;
  source_type: "sale" | "document";
  activity_type: "outside" | "internal";
  current_approver_id?: number | null;
  employee_department?: string | null;
  revision_no?: number | null;
  source_revision_no?: number | null;
  source_request_no?: string | null;
  source_rejected_stage?: string | null;
  source_rejection_note?: string | null;
  rejection_reason?: string | null;
  submitter_signature?: string | null;
  review_history?: ReviewEvent[];
};
type ReviewEvent = {
  id?: number;
  round_no?: number | null;
  stage?: string | null;
  action?: string | null;
  note?: string | null;
  created_at?: string | null;
  actor_name?: string | null;
  signature_image?: string | null;
};
type SaleExportKind = "excel" | "word" | "pdf";
type Row = ActivityRow & { items?: ActivityRow[] };
const statusClass = (status: string) =>
  status === "approved"
    ? "is-done"
    : status === "resubmitted"
      ? "is-revised"
    : status === "rejected" || status === "cancelled"
      ? "is-cancelled"
      : "is-submitted";
export default function SaleActivityPage({
  translations: _translations,
  language = "th",
  mode = "report",
}: {
  translations: Translations;
  language?: "th" | "en";
  mode?: "create" | "pending" | "report";
}) {
  const { user } = useAuth();
  const confirm = useConfirmDialog();
  const { showToast } = useToast();
  // Reports open on the current month, like the documents report. The date
  // fields can still be cleared when the user needs an all-dates view.
  const [from, setFrom] = useState(() => {
    const now = new Date();
    return dateInputValue(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [to, setTo] = useState(() => {
    const now = new Date();
    return dateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Array<[string, string]>>([]);
  const [employee, setEmployee] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fixDays, setFixDays] = useState(7);
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);
  const [revision, setRevision] = useState(0);
  // Start record-list pages in the table/list view. Users can still switch to cards.
  const [viewMode, setViewMode] = useState<"card" | "list">("list");
  const [scope, setScope] = useState<"mine" | "related">("mine");
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedRow, setSelectedRow] = useState<Row | null>(null);
  const [reviewAction, setReviewAction] = useState<"reject" | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [approvalSignatureOpen, setApprovalSignatureOpen] = useState(false);
  const [savedSignature, setSavedSignature] = useState("");
  const [editingRow, setEditingRow] = useState<Row | null>(null);
  const [exporting, setExporting] = useState<SaleExportKind | null>(null);
  const [printing, setPrinting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const canCreate =
    user?.department === "Sales Div." ||
    user?.role.name.toLowerCase() === "admin";
  useEffect(() => {
    let cancelled = false;
    getPolicy().then((policy) => {
      if (!cancelled) setFixDays(Math.max(0, Number(policy.fixDays) || 0));
    }).catch(() => {
      // ใช้ค่าเริ่มต้น 7 วันเมื่อโหลดนโยบายไม่ได้ ให้ตรงกับค่า fallback ของเอกสาร
    });
    return () => { cancelled = true; };
  }, [user?.company?.id]);
  const ui = ((_translations as any).features?.seleActivity ?? {}) as Record<string, string>;
  const reportSubtitle = language === "th" ? "รายงานผลการทำงาน SALE" : "SALE Work Report";
  const statusLabel = (status: string) =>
    ({ draft: ui.statusDraft, pending_manager: ui.statusPendingManager, pending_hr: ui.statusPendingHr, pending_executive: ui.statusPendingExecutive, approved: ui.statusApproved, rejected: ui.statusRejected, cancelled: ui.statusCancelled } as Record<string, string>)[status] ?? status;
  const activityLabel = (type: Row["activity_type"]) => type === "internal" ? ui.internal : ui.outside;
  const rowTitle = (row: Row) => row.project || row.customer_company || row.details || ui.detail;
  const dateText = (value: string) => {
    if (!value) return "—";
    return new Intl.DateTimeFormat(language === "th" ? "th-TH" : "en-US", {
      day: "numeric",
      month: "short",
      year: "2-digit",
    }).format(new Date(`${value.slice(0, 10)}T00:00:00`));
  };
  const dateTimeLabel = (row: Row) => [
    dateText(row.activity_date),
    row.start_time && row.end_time
      ? `${String(row.start_time).slice(0, 5)}–${String(row.end_time).slice(0, 5)}`
      : row.start_time ? String(row.start_time).slice(0, 5) : "",
  ].filter(Boolean).join(" · ");
  const rowItems = (row: Row) => row.items?.length ? row.items : [row];
  const rowSummary = (row: Row) => [
    rowItems(row).length > 1 ? `${rowItems(row).length} ${ui.item ?? (language === "th" ? "รายการงาน" : "work items")}` : "",
    row.customer_company,
    row.address,
    row.details,
  ].filter(Boolean).join(" · ") || ui.detail;
  const recordNo = (row: Row) => row.source_request_no || `SALE-${String(row.id).padStart(6, "0")}`;
  const revisionNumber = (row: Row) => {
    const ownRevision = Number(row.revision_no ?? 0);
    const sourceRevision = Number(row.source_revision_no ?? 0);
    return ownRevision > 0 ? ownRevision : sourceRevision;
  };
  // Match the document list: a revised record is shown as "resubmitted" only
  // while it has returned to the department-manager step. Once it advances,
  // show the real current workflow status (for example, waiting for HR).
  const displayStatus = (row: Row) =>
    revisionNumber(row) > 0 && row.status === "pending_manager" ? "resubmitted" : row.status;
  const displayStatusLabel = (row: Row) =>
    displayStatus(row) === "resubmitted" ? ui.statusResubmitted : statusLabel(row.status);
  const rejectionNote = (row: Row) => {
    const latestRejected = [...(row.review_history ?? [])]
      .reverse()
      .find((event) => event.action === "rejected" && event.note);
    return row.rejection_reason || row.source_rejection_note || latestRejected?.note || "";
  };
  const stageLabel = (stage?: string | null) => ({
    manager: ui.manager,
    pending_manager: ui.manager,
    hr: ui.hr,
    pending_hr: ui.hr,
    executive: ui.executive,
    pending_executive: ui.executive,
  } as Record<string, string | undefined>)[stage ?? ""] ?? "";
  const statusDetail = (row: Row) => {
    const stage = stageLabel(
      row.status === "rejected"
        ? row.review_history?.slice().reverse().find((event) => event.action === "rejected")?.stage || row.source_rejected_stage
        : row.status,
    );
    if (row.status === "rejected") {
      const rejectedAt = row.review_history?.slice().reverse().find((event) => event.action === "rejected")?.created_at;
      return [stage ? `${ui.rejectedBy} ${stage}` : "", rejectedAt ? dateText(String(rejectedAt).slice(0, 10)) : ""].filter(Boolean).join(" · ");
    }
    if (["pending_manager", "pending_hr", "pending_executive"].includes(row.status)) {
      return [ui.waiting, stage].filter(Boolean).join(" · ");
    }
    return "";
  };
  const recordStatusClass = (row: Row) => {
    return statusClass(displayStatus(row));
  };
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (mode === "create") {
      params.set(scope === "mine" ? "mine" : "related", "1");
    }
    if (mode === "pending") params.set("status", "pending");
    else if (mode === "report") params.set("status", "approved");
    else if (status) params.set("status", status);
    request(`/sale-activity${params.toString() ? `?${params.toString()}` : ""}`)
      .then((result) => {
        if (cancelled) return;
        const activities = result.data as ActivityRow[];
        if (mode === "report") {
          // Reports show each work item as its own row, including items from
          // an internal-work batch.
          setRows(activities.map((item) => ({ ...item, items: [item] })));
        } else {
          const grouped = new Map<string, Row>();
          activities.forEach((item) => {
            const key = item.activity_type === "internal" && item.batch_id != null
              ? `batch:${item.batch_id}`
              : `row:${item.id}`;
            const existing = grouped.get(key);
            if (existing) {
              existing.items = [...(existing.items ?? [existing]), item];
            } else {
              grouped.set(key, { ...item, items: [item] });
            }
          });
          setRows(Array.from(grouped.values()));
        }
        const options: Array<[string, string]> = result.employees.map(
          (person: { id: number; name: string }) => [
            String(person.id),
            person.name,
          ],
        );
        setEmployees(options);
        setEmployee((selected) => {
          if (options.some(([id]) => id === selected)) return selected;
          if (mode === "report") {
            const ownId = String(user?.id ?? "");
            return options.find(([id]) => id === ownId)?.[0] ?? options[0]?.[0] ?? "";
          }
          return "";
        });
      })
      .catch((caught) => {
        if (!cancelled) {
          setRows([]);
          setEmployees([]);
          setEmployee("");
          setError(caught.message);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, status, revision, mode, scope, user?.company?.id, user?.id]);
  useEffect(() => {
    setCurrentPage(1);
  }, [employee, from, to, revision, pageSize]);
  async function save(
    event: FormEvent<HTMLFormElement> | null,
    formData?: Record<string, string>,
  ) {
    event?.preventDefault();
    if (saving) return;
    let data: any =
      formData ?? (event ? Object.fromEntries(new FormData(event.currentTarget)) : {});
    if (Array.isArray(data.items)) data = { ...data, ...data.items[0], items: data.items };
    setSaving(true);
    setError("");
    const wasEditing = Boolean(editingRow);
    const isResubmitting = editingRow?.status === "rejected";
    const isDocumentResubmission = isResubmitting && editingRow?.source_type === "document";
    try {
      if (wasEditing) data = { ...data, record_version: String(editingRow!.record_version) };
      const endpoint = isDocumentResubmission
        ? `/sale-activity/${editingRow!.id}/resubmit`
        : wasEditing ? `/sale-activity/${editingRow!.id}` : "/sale-activity";
      await request(endpoint, {
        method: isDocumentResubmission ? "POST" : wasEditing ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      setEmployee("");
      setOpen(false);
      setEditingRow(null);
      setRevision((value) => value + 1);
      showToast(isResubmitting ? ui.resubmitSuccess : wasEditing ? ui.editSuccess : ui.saveSuccess, "success");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ui.empty;
      setError(message);
      showToast(message, "error");
    } finally {
      setSaving(false);
    }
  }
  const filteredRows = rows.filter(
    (row) => !employee || String(row.user_id) === employee,
  );
  const visibleRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const reportRows = [...filteredRows].sort((left, right) => {
    const dateCompare = String(left.activity_date).localeCompare(String(right.activity_date));
    if (dateCompare !== 0) return dateCompare;
    return String(left.start_time ?? "").localeCompare(String(right.start_time ?? ""));
  });
  const reportSheetRows = Array.from(
    { length: Math.max(22, reportRows.length) },
    (_, index) => reportRows[index] ?? null,
  );
  const reportApproverEvent = [...reportRows]
    .flatMap((row) => row.review_history ?? [])
    .reverse()
    .find((event) => event.action === "approved" && (event.actor_name || event.signature_image));
  const reportApprover = reportApproverEvent?.actor_name ?? "";
  const reportApproverSignature = reportApproverEvent?.signature_image ?? "";
  const reportSubmitterSignature = reportRows.find((row) => row.submitter_signature)?.submitter_signature ?? "";
  const reportSubmitterName = employee
    ? employees.find(([id]) => id === employee)?.[1] ?? ""
    : "";
  const reportDate = (value: string) => {
    if (!value) return "—";
    return new Intl.DateTimeFormat(language === "th" ? "th-TH" : "en-GB", {
      day: "2-digit", month: "short", year: "numeric",
    }).format(new Date(`${value.slice(0, 10)}T00:00:00`)).replace(/\s+/g, "/");
  };
  const reportDateRange = from || to
    ? `${from ? reportDate(from) : "—"} – ${to ? reportDate(to) : "—"}`
    : (language === "th" ? "ทุกช่วงเวลา" : "All dates");
  const runExport = async (kind: SaleExportKind) => {
    const format = kind === "excel" ? "Excel" : kind === "word" ? "Word" : "PDF";
    const confirmed = await confirm({
      title: language === "th" ? "ยืนยันการส่งออก" : "Confirm export",
      description: language === "th" ? `ยืนยันส่งออกรายงานเป็น ${format} หรือไม่?` : `Export this report as ${format}?`,
      confirmLabel: language === "th" ? "ยืนยัน" : "Confirm",
      cancelLabel: language === "th" ? "ยกเลิก" : "Cancel",
    });
    if (!confirmed) return;
    setExporting(kind);
    try {
      const options = {
        rows: reportRows,
        title: reportSubtitle,
        employeeLabel: employee
          ? employees.find(([id]) => id === employee)?.[1] ?? ""
          : (language === "th" ? "ไม่ระบุพนักงาน" : "No employee selected"),
        dateRangeLabel: reportDateRange,
        language,
      } as const;
      if (kind === "excel") await exportSaleXlsx(options);
      else if (kind === "word") await exportSaleDocx(options);
      else await exportSalePdf(options);
      showToast(language === "th" ? "เตรียมไฟล์ส่งออกแล้ว" : "Export is ready", "success");
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : (language === "th" ? "ส่งออกไม่สำเร็จ" : "Export failed"), "error");
    } finally {
      setExporting(null);
    }
  };
  const handlePrint = () => {
    setPrinting(true);
    window.setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 0);
  };
  const exportBusy = exporting !== null || printing;
  async function cancelSelected() {
    if (!selectedRow) return;
    const confirmed = await confirm({
      title: language === "th" ? "ยืนยันยกเลิกรายการ" : "Confirm cancellation",
      description: language === "th" ? "ต้องการยกเลิกรายการนี้หรือไม่? การดำเนินการนี้ไม่สามารถย้อนกลับได้" : "Do you want to cancel this record? This action cannot be undone.",
      confirmLabel: language === "th" ? "ยืนยัน" : "Confirm",
      cancelLabel: language === "th" ? "ยกเลิก" : "Cancel",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await request(`/sale-activity/${selectedRow.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ record_version: selectedRow.record_version }),
      });
      setSelectedRow(null); setRevision(value => value + 1);
      showToast(ui.cancelSuccess, "success");
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : ui.empty, "error");
    }
  }
  async function openApprovalSignature() {
    if (!selectedRow) return;
    setApprovalSignatureOpen(true);
    try {
      const result = await getMySignature();
      setSavedSignature(result.signature ?? "");
    } catch {
      setSavedSignature("");
    }
  }
  async function decideSelected(
    action: "approve" | "reject",
    note = "",
    signature = "",
    rememberSignature = false,
  ) {
    if (!selectedRow) return;
    setReviewSubmitting(true);
    try {
      await request(`/sale-activity/${selectedRow.id}/${action}`, {
        method: "POST",
        body: JSON.stringify({
          note,
          signature: action === "approve" ? signature : undefined,
          rememberSignature: action === "approve" ? rememberSignature : false,
          record_version: selectedRow.record_version,
        }),
      });
      setReviewAction(null);
      setApprovalSignatureOpen(false);
      setSelectedRow(null);
      setRevision((value) => value + 1);
      showToast(action === "approve" ? ui.approveSuccess : ui.rejectSuccess, "success");
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : ui.empty, "error");
    } finally {
      setReviewSubmitting(false);
    }
  }
  const isCreatePage = mode === "create";
  const isPendingPage = mode === "pending";
  const isRecordListPage = isCreatePage || isPendingPage;
  const canResubmitRow = (row: Row) =>
    isCreatePage && row.status === "rejected" && Number(row.user_id) === Number(user?.id);
  const openResubmit = (row: Row) => {
    setSelectedRow(null);
    setEditingRow(row);
    setOpen(true);
  };
  return (
    <section
      className={`feature-page feature-page--wide documents-page sele-activity-page ${isRecordListPage ? "sele-create-page" : ""} ${mode === "report" ? "sele-report-page outing-report-page" : ""}`}
    >
      <p className="feature-kicker">{ui.general}</p>
      <div className="documents-heading outing-report-header">
        <div>
          <h1>{isCreatePage ? ui.create : isPendingPage ? ui.pendingTitle : reportSubtitle}</h1>
          <span>{isCreatePage
            ? ui.createSub
            : isPendingPage
              ? ui.pendingSub
              : (language === "th" ? "รายการบันทึกการทำงาน SALE ที่ได้รับอนุมัติแล้ว" : "Approved SALE work records")}</span>
        </div>
        {isCreatePage && canCreate && (
          <button
            type="button"
            className="documents-primary sele-primary-action"
            onClick={() => { setEditingRow(null); setOpen(true); }}
          >
            {ui.add}
          </button>
        )}
      </div>
      {isRecordListPage && (
        <div className="documents-filter-wrap">
          <div className="documents-tools documents-filter-row">
            <label className="documents-search">
              <FaMagnifyingGlass />
              <input
                aria-label={ui.search}
                placeholder={ui.search}
              />
            </label>
            <div className="documents-filter-tools">
              {isCreatePage && (
                <div className="documents-view-toggle documents-scope-toggle">
                  <button
                    type="button"
                    aria-label={ui.mine}
                    aria-pressed={scope === "mine"}
                    title={ui.mine}
                    onClick={() => { setScope("mine"); setCurrentPage(1); }}
                  >
                    <FaUser />
                  </button>
                  <button
                    type="button"
                    aria-label={ui.related}
                    aria-pressed={scope === "related"}
                    title={ui.related}
                    onClick={() => { setScope("related"); setCurrentPage(1); }}
                  >
                    <FaUsers />
                  </button>
                </div>
              )}
              <div className="documents-view-toggle">
                <button
                  type="button"
                  aria-pressed={viewMode === "card"}
                  onClick={() => setViewMode("card")}
                  aria-label={ui.cardView ?? ui.detail}
                >
                  <FaTableCellsLarge />
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  onClick={() => setViewMode("list")}
                  aria-label={ui.listView ?? ui.detail}
                >
                  <FaList />
                </button>
              </div>
              <button
                type="button"
                className="documents-filter-trigger"
                aria-expanded={filterOpen}
                onClick={() => setFilterOpen((value) => !value)}
              >
                {ui.filter}
              </button>
              <span className="documents-stat">
                {filteredRows.length} {ui.records}
              </span>
            </div>
          </div>
          {filterOpen && (
            <div className="dms-filter-panel">
              {!isCreatePage && <label className="dms-filter-field">
                <span>{ui.employee}</span>
                <select
                  value={employee}
                  onChange={(event) => setEmployee(event.target.value)}
                >
                  <option value="">{ui.all}</option>
                  {employees.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>}
              {!isPendingPage && <label className="dms-filter-field">
                <span>{ui.status}</span>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                >
                  <option value="">{ui.statusAll}</option>
                  <option value="draft">{ui.statusDraft}</option>
                  <option value="pending_manager">{ui.statusPendingManager}</option>
                  <option value="pending_hr">{ui.statusPendingHr}</option>
                  <option value="pending_executive">{ui.statusPendingExecutive}</option>
                  <option value="approved">{ui.statusApproved}</option>
                  <option value="rejected">{ui.statusRejected}</option>
                  <option value="cancelled">{ui.statusCancelled}</option>
                </select>
              </label>}
              <div className="dms-filter-date-row"><label className="dms-filter-field">
                <span>{ui.from}</span>
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </label><label className="dms-filter-field">
                <span>{ui.to}</span>
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(event) => setTo(event.target.value)}
                />
              </label></div>
              <div className="dms-filter-actions"><button type="button" className="dms-filter-reset" onClick={() => { setEmployee(""); setStatus(""); setFrom(""); setTo(""); setFilterOpen(false); }}>{ui.clear ?? "ล้างตัวกรอง"}</button><button
                type="button"
                className="dms-filter-apply"
                onClick={() => setFilterOpen(false)}
              >
                {ui.apply}
              </button></div>
            </div>
            )}
        </div>
      )}
      {!isCreatePage && !isPendingPage && (
        <div className="outing-report-filters sale-report-filters">
          <label className="outing-report-field sale-report-employee">
            {ui.employee}
            <select
              value={employee}
              onChange={(event) => setEmployee(event.target.value)}
            >
              {employees.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="outing-report-field">
            {ui.from}
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="outing-report-field">
            {ui.to}
            <input
              type="date"
              min={from || undefined}
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          {mode === "report" && (
            <div className="outing-report-actions sale-report-actions">
              <button type="button" className="is-excel" disabled={exportBusy} onClick={() => { void runExport("excel"); }}>
                {language === "th" ? "ส่งออก Excel" : "Export Excel"}
              </button>
              <button type="button" className="is-word" disabled={exportBusy} onClick={() => { void runExport("word"); }}>
                {language === "th" ? "ส่งออก Word" : "Export Word"}
              </button>
              <button type="button" className="is-pdf" disabled={exportBusy} onClick={() => { void runExport("pdf"); }}>
                {language === "th" ? "ส่งออก PDF" : "Export PDF"}
              </button>
              <button type="button" className="is-print" disabled={exportBusy} onClick={handlePrint}>
                {language === "th" ? "พิมพ์" : "Print"}
              </button>
            </div>
          )}
        </div>
      )}
      {error && !open && <p role="alert">{error}</p>}
      {!loading && mode === "report" && reportRows.length === 0 && (
        <p className="outing-report-status">{ui.empty}</p>
      )}
      {open && canCreate && (
        <SaleEntryModal
          translations={_translations}
          language={language}
          saving={saving}
          error={error}
          fixDays={fixDays}
          onClose={() => { setOpen(false); setEditingRow(null); }}
          onSubmit={save}
          initialRow={editingRow}
        />
      )}
      {loading ? (
        <p role="status">{ui.loading}</p>
      ) : (
        <>
          {!isCreatePage && mode !== "report" && visibleRows.length > 0 && (
            <p>{filteredRows.length} {ui.records}</p>
          )}
          {mode === "report" ? (
            <div className="outing-report-sheets sale-report-sheets">
              <div className="outing-report-paper sale-report-paper">
                <div className="sale-report-heading">
                  <h2>{reportSubtitle}</h2>
                  <p>{language === "th" ? "Sale" : "Sale"} : {employee ? employees.find(([id]) => id === employee)?.[1] : (language === "th" ? "ไม่ระบุพนักงาน" : "No employee selected")}</p>
                  <p>Date : {reportDateRange}</p>
                </div>
                <div className="sale-report-table-wrap">
                  <table className="sale-report-table">
                    <colgroup>
                      <col className="sale-report-col-date" />
                      <col className="sale-report-col-time" />
                      <col className="sale-report-col-company" />
                      <col className="sale-report-col-address" />
                      <col className="sale-report-col-project" />
                      <col className="sale-report-col-customer" />
                      <col className="sale-report-col-position" />
                      <col className="sale-report-col-phone" />
                      <col className="sale-report-col-details" />
                      <col className="sale-report-col-notes" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{language === "th" ? "วันที่" : "Date"}</th>
                        <th>{language === "th" ? "เวลา" : "Time"}</th>
                        <th>{ui.company}</th>
                        <th>{ui.address}</th>
                        <th>{ui.project}</th>
                        <th>{ui.customerName}</th>
                        <th>{ui.position}</th>
                        <th>{ui.phone}</th>
                        <th>{ui.detailLabel}</th>
                        <th>{language === "th" ? "หมายเหตุ" : "Notes"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportSheetRows.map((row, index) => row ? (
                        <tr key={row.id}>
                          <td>{reportDate(row.activity_date)}</td>
                          <td>{row.start_time || row.end_time ? `${String(row.start_time ?? "").slice(0, 5)}–${String(row.end_time ?? "").slice(0, 5)}` : "—"}</td>
                          <td>{row.customer_company || "—"}</td>
                          <td>{row.address || "—"}</td>
                          <td>{row.project || "—"}</td>
                          <td>{row.customer_name || "—"}</td>
                          <td>{row.position || "—"}</td>
                          <td>{row.phone || "—"}</td>
                          <td>{row.details || "—"}</td>
                          <td>{row.notes || "—"}</td>
                        </tr>
                      ) : (
                        <tr key={`empty-${index}`} aria-hidden="true">
                          {Array.from({ length: 10 }, (_, cellIndex) => <td key={cellIndex}>&nbsp;</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="sale-report-signatures">
                  <div>
                    <b>{language === "th" ? "ผู้จัดทำ" : "Prepared by"}</b>
                    {reportSubmitterSignature ? (
                      <>
                        <img
                          className="sale-report-submitter-signature"
                          src={reportSubmitterSignature}
                          alt={language === "th" ? "ลายเซ็นผู้จัดทำ" : "Submitter signature"}
                        />
                        <span>…………………………………………</span>
                        <span>({reportSubmitterName || "................................"})</span>
                      </>
                    ) : (
                      <>
                        <span className="sale-report-signature-fallback">{reportSubmitterName || "-"}</span>
                        <span>({reportSubmitterName || "................................"})</span>
                      </>
                    )}
                  </div>
                  <div>
                    <b>{language === "th" ? "อนุมัติโดย" : "Approved by"}</b>
                    {reportApproverSignature ? (
                      <>
                        <img
                          className="sale-report-approval-signature"
                          src={reportApproverSignature}
                          alt={language === "th" ? "ลายเซ็นผู้อนุมัติ" : "Approver signature"}
                        />
                        <span>…………………………………………</span>
                        <span>({reportApprover || "................................"})</span>
                      </>
                    ) : (
                      <>
                        <span className="sale-report-signature-fallback">{reportApprover || "-"}</span>
                        <span>({reportApprover || "................................"})</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="sale-report-notes">
                  <b>{language === "th" ? "หมายเหตุ" : "Notes"}</b>
                  <br />
                  - {language === "th" ? "แสดงเฉพาะรายการ SALE ที่ได้รับอนุมัติแล้ว" : "Only approved SALE records are shown."}
                </div>
              </div>
            </div>
          ) : isRecordListPage && viewMode === "card" && visibleRows.length > 0 ? (
            <div className="dms-card-grid dms-survey-grid documents-survey-grid">
              {visibleRows.map((row) => (
                  <article
                  className={`dms-project-card documents-survey-card${displayStatus(row) === "resubmitted" ? " is-revised" : ""}`}
                  role="button" tabIndex={0} onClick={() => setSelectedRow(row)}
                  key={row.id}
                >
                  <div className="dms-card-head">
                    <span className={`dms-project-icon-pill sele-activity-type-icon is-${row.activity_type}`}>{row.activity_type === "internal" ? "⌂" : "↗"}</span>
                    <div className="dms-project-actions">
                      <span
                        className={`dms-card-status ${recordStatusClass(row)}`}
                      >
                        {displayStatusLabel(row)}
                      </span>
                    </div>
                  </div>
                  <h3 className="dms-card-name">
                    {rowTitle(row)}
                  </h3>
                  {rejectionNote(row) && (
                    <p className="documents-rejection-preview">
                      <b>{ui.rejectionReason}:</b> {rejectionNote(row)}
                    </p>
                  )}
                  <div className="dms-card-foot">
                    <div className="dms-card-meta">
                      {recordNo(row)} · {activityLabel(row.activity_type)} · {dateText(row.activity_date)}
                    </div>
                    {revisionNumber(row) > 0 && (
                      <span className="documents-revision-badge">{String(ui.revisionNo).replace("{n}", String(revisionNumber(row)))}</span>
                    )}
                    <div className="dms-card-line">{row.employee_name}{row.employee_department ? ` · ${row.employee_department}` : ""}</div>
                    <div className="dms-card-line">{rowSummary(row)}</div>
                    <div className="documents-card-history"><span className="documents-history-none">—</span></div>
                    {canResubmitRow(row) && (
                      <button
                        type="button"
                        className="documents-edit-rejected"
                        onClick={(event) => { event.stopPropagation(); openResubmit(row); }}
                      >
                        {ui.resubmit}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : null}
          {mode !== "report" && (!isRecordListPage ||
            viewMode === "list" ||
            visibleRows.length === 0) && (
            <div className="sele-sheet dms-project-table-wrap">
              <table className="dms-project-table documents-documents-table">
                <thead>
                  <tr>
                    <th>{ui.numberType}</th>
                    <th>{ui.detailLabel}</th>
                    <th>{ui.submitter}</th>
                    <th>{ui.status}</th>
                    <th>{ui.history}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="sele-empty">
                        {ui.empty}
                      </td>
                    </tr>
                  )}
                  {visibleRows.map((row) => (
                    <tr key={row.id} onClick={() => setSelectedRow(row)} className={`sele-clickable-row${displayStatus(row) === "resubmitted" ? " is-revised" : ""}`}>
                      <td>
                        <div className="dms-table-document">
                          <span className={`dms-project-icon-pill sele-activity-type-icon is-${row.activity_type}`}>{row.activity_type === "internal" ? "⌂" : "↗"}</span>
                          <span>{recordNo(row)} · {activityLabel(row.activity_type)}</span>
                        </div>
                        <small className="documents-table-submitted">
                          {dateText(row.activity_date)}
                        </small>
                        {revisionNumber(row) > 0 && (
                          <span className="documents-revision-badge">{String(ui.revisionNo).replace("{n}", String(revisionNumber(row)))}</span>
                        )}
                      </td>
                      <td>
                        <span className="documents-table-title">
                          {rowTitle(row)}
                        </span>
                        <small className="documents-table-summary">
                          {rowSummary(row)}
                        </small>
                        {rejectionNote(row) && (
                          <p className="documents-rejection-preview">
                            <b>{ui.rejectionReason}:</b> {rejectionNote(row)}
                          </p>
                        )}
                      </td>
                      <td>
                        {row.employee_name}
                        <small className="documents-table-summary">{row.employee_department || "—"}</small>
                      </td>
                      <td>
                        <span
                          className={`dms-card-status ${recordStatusClass(row)}`}
                        >
                          {displayStatusLabel(row)}
                        </span>
                        {statusDetail(row) && <small className="documents-table-stage">{statusDetail(row)}</small>}
                      </td>
                      <td>
                        <div className="documents-history-cell"><span className="documents-history-none">—</span></div>
                        {canResubmitRow(row) && (
                          <button
                            type="button"
                            className="documents-edit-rejected"
                            onClick={(event) => { event.stopPropagation(); openResubmit(row); }}
                          >
                            {ui.resubmit}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {isRecordListPage && visibleRows.length > 0 && (
            <PaginationFooter
              page={currentPage}
              pageSize={pageSize}
              total={filteredRows.length}
              labels={{
                previous: ui.previous, next: ui.next, page: ui.page, perPage: ui.perPage,
              }}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </>
      )}
      {selectedRow && <SaleActivityDetailModal
        row={selectedRow}
        dateText={dateText}
        // Admin ดูรายละเอียดและรายการรออนุมัติได้ แต่ไม่ใช่ผู้อนุมัติของ SALE
        canApprove={isPendingPage && user?.role.name.trim().toLowerCase() !== "admin"}
        allowCancel={(() => {
          const pending = ["draft", "pending_manager", "pending_hr", "pending_executive"].includes(selectedRow.status);
          const isOwner = Number(selectedRow.user_id) === Number(user?.id);
          const roleName = user?.role.name.trim().toLowerCase();
          const isSalesManager = roleName === "manager" && user?.department === "Sales Div.";
          const canManagerCancel = isSalesManager && selectedRow.employee_department === user?.department && pending;
          const ownerCanCancel = isOwner && selectedRow.status !== "pending_hr";
          return pending && (ownerCanCancel || canManagerCancel || roleName === "admin");
        })()}
        allowEdit={(() => {
          const pending = ["draft", "pending_manager", "pending_hr", "pending_executive"].includes(selectedRow.status);
          const isOwner = Number(selectedRow.user_id) === Number(user?.id);
          return pending && isOwner && selectedRow.source_type === "sale" && !isPendingPage;
        })()}
        allowResubmit={selectedRow.status === "rejected" && Number(selectedRow.user_id) === Number(user?.id) && !isPendingPage}
        ui={{ detail: ui.detail, submitter: ui.submitter, employee: ui.employee, department: ui.department, status: ui.status, from: ui.from, start: ui.start, end: ui.end, detailLabel: ui.detailLabel, item: ui.item ?? (language === 'th' ? 'รายการงาน' : 'Work item'), to: ui.to, company: ui.company, address: ui.address, project: ui.project, customerName: ui.customerName, position: ui.position, phone: ui.phone, details: ui.details, notes: ui.notes, history: ui.history, cancel: ui.cancel, cancelRequest: ui.cancelRequest, edit: ui.edit, resubmit: ui.resubmit, approve: ui.approve, reject: ui.reject, internal: ui.internal, outside: ui.outside, statusDraft: ui.statusDraft, statusPendingManager: ui.statusPendingManager, statusPendingHr: ui.statusPendingHr, statusPendingExecutive: ui.statusPendingExecutive, statusApproved: ui.statusApproved, statusRejected: ui.statusRejected, statusCancelled: ui.statusCancelled, revisionNo: ui.revisionNo, reviewHistory: ui.reviewHistory, reviewRound: ui.reviewRound, rejectionReason: ui.rejectionReason, reviewSubmitted: ui.reviewSubmitted, reviewResubmitted: ui.reviewResubmitted, reviewApproved: ui.reviewApproved, reviewRejected: ui.reviewRejected, reviewRequestedInfo: ui.reviewRequestedInfo, reviewCancelled: ui.reviewCancelled, reviewEdited: ui.reviewEdited, noReviewHistory: ui.noReviewHistory, workflow: ui.workflow, portraits: ui.portraits, signature: ui.signature, submitted: ui.submitted, manager: ui.manager, hr: ui.hr, executive: ui.executive, waiting: ui.waiting, notStarted: ui.notStarted, rejectedBy: ui.rejectedBy, request: ui.request, submitterInfo: ui.submitterInfo, kind: ui.kind, number: ui.number, submittedAt: ui.submittedAt, close: ui.close, infoRequestTitle: ui.infoRequestTitle }}
        onClose={() => setSelectedRow(null)}
        onCancel={cancelSelected}
        onEdit={() => { setSelectedRow(null); setEditingRow(selectedRow); setOpen(true); }}
        onApprove={() => void openApprovalSignature()}
        onReject={() => setReviewAction("reject")}
      />}
      {reviewAction && selectedRow && <DocRejectModal
        open
        title={ui.reject}
        subtitle={rowTitle(selectedRow)}
        submitting={reviewSubmitting}
        onClose={() => setReviewAction(null)}
        onConfirm={(note) => void decideSelected(reviewAction, note)}
        copy={{
          detail: { close: ui.cancel },
          reject: {
            title: ui.reject,
            reasonLabel: language === "th" ? "เหตุผลที่ไม่อนุมัติ" : "Rejection reason",
            placeholder: language === "th" ? "ระบุเหตุผลเพื่อให้ผู้ยื่นทราบ" : "Enter a reason for the submitter",
            required: ui.noteRequired,
            cancel: ui.cancel,
            confirm: ui.reject,
          },
        }}
      />}
      {selectedRow && approvalSignatureOpen && <SaleApprovalSignatureModal
        open
        language={language}
        savedSignature={savedSignature}
        submitting={reviewSubmitting}
        title={language === "th" ? "แนบลายเซ็นอนุมัติ" : "Attach approval signature"}
        subtitle={`${rowTitle(selectedRow)} · ${selectedRow.employee_name}`}
        onClose={() => { if (!reviewSubmitting) setApprovalSignatureOpen(false); }}
        onConfirm={(signature, remember) => void decideSelected("approve", "", signature, remember)}
      />}
    </section>
  );
}
