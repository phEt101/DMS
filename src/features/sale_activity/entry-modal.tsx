import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import Modal from "../doc/submission/components/doc-new-document-modal";
import { KIND_INFO_DEFAULT, FORM_FIELDS_DEFAULT } from "../doc/page";
import type { Translations } from "../../locales";
import InternalForm from './internal-form';
import { getDefaultWorkTimeRange } from './time-defaults';
export default function SaleEntryModal({
  translations,
  language = 'th',
  saving,
  error,
  fixDays = 7,
  onClose,
  onSubmit,
  initialRow,
}: {
  translations: Translations;
  language?: 'th' | 'en';
  saving: boolean;
  error: string;
  fixDays?: number;
  onClose: () => void;
  onSubmit: (
    event: FormEvent<HTMLFormElement> | null,
    data?: Record<string, string>,
  ) => void;
  initialRow?: any;
}) {
  const timeValue = (value: unknown) => String(value ?? '').slice(0, 5);
  const defaultTimes = getDefaultWorkTimeRange();
  const initialValues = initialRow ? {
    from: initialRow.activity_date,
    to: initialRow.activity_date,
    outTime: timeValue(initialRow.start_time),
    backTime: timeValue(initialRow.end_time),
    company: initialRow.customer_company,
    address: initialRow.address,
    project: initialRow.project,
    customerName: initialRow.customer_name,
    customerPosition: initialRow.position,
    phone: String(initialRow.phone ?? '').trim() === '-'
      ? '-'
      : String(initialRow.phone ?? '').replace(/\D/g, '').slice(0, 10),
    workDetails: initialRow.details,
    remark: initialRow.notes,
  } : { outTime: defaultTimes.start, backTime: defaultTimes.end };
  const [values, setValues] = useState<ComponentProps<typeof Modal>["values"]>(initialValues as ComponentProps<typeof Modal>["values"]);
  const [activityType, setActivityType] = useState<"outside" | "internal" | "">(
    initialRow?.activity_type === "internal" ? "internal" : initialRow ? "outside" : "",
  );
  const [pendingSubmission, setPendingSubmission] = useState<Record<string, string> | null>(null);
  const [signatureImage, setSignatureImage] = useState("");
  const [rememberSignature, setRememberSignature] = useState(true);
  const [signatureProcessing, setSignatureProcessing] = useState(false);
  const mapping = {
    activity_date: "from",
    start_time: "outTime",
    end_time: "backTime",
    customer_company: "company",
    address: "address",
    project: "project",
    customer_name: "customerName",
    position: "customerPosition",
    phone: "phone",
    details: "workDetails",
    notes: "remark",
  };
  const base = translations.features.documentManagement;
  const copy = {
    ...base,
    submission: {
      ...base.submission,
      signAndSend: (translations as any).features?.seleActivity?.signature?.send
        ?? (language === 'th' ? 'เซ็นชื่อและส่ง' : 'Sign and submit'),
      changeKind: (translations as any).features?.seleActivity?.changeType,
      backToKinds: (translations as any).features?.seleActivity?.changeType,
      afterSign: "",
      manager: "",
      hr: "",
    },
  };
  const isThai = language === 'th';
  const t = (translations as any).features?.seleActivity ?? {};
  const signatureCopy = (base as any).signature ?? {};
  const outsidePayload = () => ({
    activity_type: activityType,
    ...Object.fromEntries(
      Object.entries(mapping).map(([key, field]) => [key, String(values[field] ?? '')]),
    ),
  });
  const attachSignature = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setSignatureImage('');
      return;
    }
    let bitmap: ImageBitmap | null = null;
    setSignatureProcessing(true);
    try {
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 40_000_000) throw new Error('invalid signature image');
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1200 / bitmap.width, 500 / bitmap.height);
      let width = Math.max(1, Math.round(bitmap.width * scale));
      let height = Math.max(1, Math.round(bitmap.height * scale));
      let image = '';
      for (let attempt = 0; attempt < 8; attempt += 1) {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('signature canvas unavailable');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        image = canvas.toDataURL('image/jpeg', Math.max(0.35, 0.88 - attempt * 0.08));
        if (image.length <= 180_000) break;
        width = Math.max(1, Math.round(width * 0.8));
        height = Math.max(1, Math.round(height * 0.8));
      }
      bitmap.close();
      bitmap = null;
      if (!image || image.length > 180_000) throw new Error('signature image too large');
      setSignatureImage(image);
    } catch {
      bitmap?.close();
      setSignatureImage('');
    } finally {
      setSignatureProcessing(false);
    }
  };
  const closeSignatureModal = () => {
    if (signatureProcessing) return;
    setPendingSubmission(null);
    setSignatureImage('');
  };
  const confirmSignature = () => {
    if (!pendingSubmission || signatureProcessing || saving) return;
    onSubmit(null, {
      ...pendingSubmission,
      signature: signatureImage,
      rememberSignature: String(rememberSignature),
    });
    setPendingSubmission(null);
    setSignatureImage('');
  };
  useEffect(() => {
    if (activityType !== 'internal') return;
    const required = new Set(['activity_date', 'start_time', 'end_time', 'customer_company', 'address', 'project', 'customer_name', 'phone', 'details']);
    document.querySelectorAll<HTMLFormElement>('.sele-internal-fields input, .sele-internal-fields textarea').forEach((field) => {
      field.required = required.has(field.name);
    });
  }, [activityType]);
  if (String(activityType) === 'internal') return <InternalForm t={t} saving={saving} onClose={onClose} onBack={() => setActivityType('')} onSubmit={onSubmit} initialRow={initialRow} fixDays={fixDays} />;
  if (!activityType)
    return (
      <div className="documents-modal-backdrop" role="presentation">
        <section
          className="dms-modal dms-create-doc-modal documents-submission-modal sele-kind-modal"
          role="dialog"
          aria-modal="true"
        >
          <h2 className="dms-modal-title">{t.modalTitle}</h2>
          <p className="dms-modal-subtitle">{t.modalIntro}</p>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
          <div className="dms-create-doc-body documents-submission-body sele-kind-body">
            <div className="documents-kind-grid">
              <button type="button" onClick={() => setActivityType("outside")}>
                <span className="documents-icon">↗</span>
                <span>
                  <b>{t.outside}</b>
                  <small>{t.outsideHint}</small>
                </span>
              </button>
              <button type="button" onClick={() => setActivityType("internal")}>
                <span className="documents-icon">⌂</span>
                <span>
                  <b>{t.internal}</b>
                  <small>{t.internalHint}</small>
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  if (activityType === 'internal') return <div className="documents-modal-backdrop" role="presentation"><form className="dms-modal dms-create-doc-modal documents-submission-modal" role="dialog" aria-modal="true" onSubmit={event => onSubmit(event, { activity_type: 'internal', ...Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string,string> })}><h2 className="dms-modal-title">{t.internal}</h2><p className="dms-modal-subtitle">{t.internalHint}</p><button type="button" className="modal-close" onClick={onClose}>×</button><div className="dms-create-doc-body documents-submission-body"><button type="button" className="dms-back-btn documents-form-back" onClick={() => setActivityType('')}>{t.changeType}</button><div className="documents-form-fields sele-internal-fields">{[['activity_date', t.date, 'date'], ['start_time', t.start, 'time'], ['end_time', t.end, 'time'], ['customer_company', t.company, 'text'], ['address', t.address ?? (isThai ? 'ที่อยู่' : 'Address'), 'text'], ['project', t.project, 'text'], ['customer_name', t.customerName ?? (isThai ? 'ชื่อลูกค้า' : 'Customer name'), 'text'], ['position', t.position ?? (isThai ? 'ตำแหน่ง' : 'Position'), 'text'], ['phone', t.phone ?? (isThai ? 'เบอร์โทรลูกค้า' : 'Customer phone'), 'tel'], ['details', t.details, 'textarea'], ['notes', t.notes, 'textarea']].map(([key, label, type]) => <label className="dms-form-field" key={key}><span className="dms-form-label">{label}</span>{type === 'textarea' ? <textarea className="dms-form-input" name={key} required={key === 'details'} /> : <input className="dms-form-input" name={key} type={type} inputMode={key === 'phone' ? 'numeric' : undefined} pattern={key === 'phone' ? '[0-9]+' : undefined} maxLength={key === 'phone' ? 10 : undefined} required={['activity_date', 'start_time', 'end_time', 'customer_company', 'phone'].includes(key)} onChange={key === 'phone' ? event => { event.currentTarget.value = event.currentTarget.value.replace(/\D/g, '').slice(0, 10) } : undefined} />}</label>)}</div></div><div className="documents-modal-actions documents-submission-actions"><button type="button" className="dms-back-btn" onClick={onClose}>{t.cancel}</button><button type="submit" className="dms-create-btn" disabled={saving}>{saving ? t.saving : t.save}</button></div></form></div>
  return (
    <>
    <Modal
      open
      selectedKind="outing"
      kindInfo={KIND_INFO_DEFAULT}
      fields={FORM_FIELDS_DEFAULT}
      values={values}
      checks={error ? [{ ok: false, message: error }] : []}
      validating={saving}
      today={new Date().toLocaleDateString("en-CA", {
        timeZone: "Asia/Bangkok",
      })}
      leadPersonal={0}
      leadVacation={0}
      hoursPerDay={8}
      hourStep={0.5}
      fixDays={fixDays}
      ordainMaxDays={0}
      compassionateEmployeeMaxDays={0}
      compassionateEmployeePaidDays={0}
      compassionateSpouseParentMaxDays={0}
      compassionateSpouseParentPaidDays={0}
      maternityMaxDays={0}
      childcareMaxDays={0}
      childcarePayPercent={0}
      spouseChildbirthMaxDays={0}
      spouseChildbirthWindowDays={0}
      language="th"
      role="พนักงาน"
      medicalCertificateFile={null}
      supportingDocumentFiles={[]}
      certificateRequired={false}
      onMedicalCertificateFile={() => {}}
      onSupportingDocumentFiles={() => {}}
      onRemoveSupportingDocumentFile={() => {}}
      onSubmit={(event) => {
        event.preventDefault();
        setPendingSubmission(outsidePayload());
      }}
      onClose={onClose}
      onClearKind={() => setActivityType('')}
      onPickKind={() => {}}
      onChange={(key, value) =>
        setValues((current) => ({
          ...current,
          [key]: key === "phone"
            ? (String(value) === '-' ? '-' : String(value).replace(/\D/g, "").slice(0, 10))
            : value,
        }))
      }
      copy={{
        ...copy,
        submission: {
          ...copy.submission,
          title: t.modalTitle,
          instructions:
            t.outsideHint,
        },
      }}
      translations={translations}
    />
    {pendingSubmission && (
      <div className="documents-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeSignatureModal(); }}>
        <section className="documents-modal documents-signature-modal" role="dialog" aria-modal="true" aria-labelledby="sale-signature-modal-title">
          <div className="documents-modal-head">
            <div>
              <h2 id="sale-signature-modal-title">{signatureCopy.submitter ?? (isThai ? 'แนบลายเซ็นผู้ยื่น' : 'Attach submitter signature')}</h2>
              <p>{t.outside ?? (isThai ? 'บันทึกการทำงานนอกสถานที่' : 'Off-site work record')}</p>
            </div>
            <button type="button" aria-label={isThai ? 'ปิด' : 'Close'} onClick={closeSignatureModal}>×</button>
          </div>
          <label className="documents-signature-upload">
            <span>{signatureCopy.upload ?? (isThai ? 'แนบรูปลายเซ็น' : 'Attach a signature image')}</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { void attachSignature(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            <small>{signatureProcessing ? (signatureCopy.processing ?? (isThai ? 'กำลังประมวลผลรูป...' : 'Processing image...')) : (signatureCopy.uploadHelp ?? '')}</small>
          </label>
          <div className={`documents-signature-preview${signatureImage ? '' : ' is-empty'}`}>
            {signatureImage ? <img src={signatureImage} alt={signatureCopy.preview ?? (isThai ? 'ตัวอย่างรูปลายเซ็น' : 'Signature preview')} /> : <span>{signatureCopy.noImage ?? (isThai ? 'ยังไม่ได้แนบรูปลายเซ็น' : 'No signature image attached')}</span>}
          </div>
          <label className="documents-remember-signature">
            <input type="checkbox" checked={rememberSignature} onChange={(event) => setRememberSignature(event.target.checked)} />
            {signatureCopy.remember ?? (isThai ? 'จำลายเซ็นนี้ไว้ใช้ครั้งถัดไป' : 'Remember this signature for next time')}
          </label>
          <div className="documents-signature-actions">
            <button type="button" onClick={() => setSignatureImage('')} disabled={!signatureImage || signatureProcessing}>{signatureCopy.remove ?? (isThai ? 'ไม่ใช้รูปลายเซ็นนี้' : 'Do not use this signature')}</button>
            <button type="button" className="documents-primary" onClick={confirmSignature} disabled={signatureProcessing || saving}>
              {signatureProcessing ? (signatureCopy.processing ?? (isThai ? 'กำลังประมวลผลรูป...' : 'Processing image...')) : signatureImage ? (signatureCopy.confirmOrSend ?? (isThai ? 'ยืนยันพร้อมลายเซ็น' : 'Confirm with signature')) : (signatureCopy.confirmWithoutSign ?? (isThai ? 'ยืนยันโดยไม่เซ็น' : 'Confirm without signing'))}
            </button>
          </div>
        </section>
      </div>
    )}
    </>
  );
}
