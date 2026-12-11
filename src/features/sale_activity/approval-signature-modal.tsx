import { useEffect, useState } from "react";

type Copy = {
  upload: string;
  uploadHelp: string;
  processing: string;
  preview: string;
  noImage: string;
  remember: string;
  remove: string;
  confirmOrSend: string;
  confirmWithoutSign: string;
  close: string;
};

type Props = {
  open: boolean;
  language: "th" | "en";
  title: string;
  subtitle: string;
  savedSignature?: string;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (signature: string, remember: boolean) => void;
};

const copyOf = (language: "th" | "en"): Copy => language === "th"
  ? {
      upload: "แนบรูปภาพลายเซ็น",
      uploadHelp: "รองรับ PNG, JPG และ WebP ขนาดไม่เกิน 10 MB ระบบจะย่อรูปอัตโนมัติ",
      processing: "กำลังประมวลผลรูปภาพ…",
      preview: "ตัวอย่างลายเซ็น",
      noImage: "ยังไม่ได้แนบรูปภาพลายเซ็น",
      remember: "จำลายเซ็นนี้ไว้ใช้ครั้งถัดไป",
      remove: "ไม่ใช้รูปลายเซ็นนี้",
      confirmOrSend: "ยืนยันพร้อมลายเซ็น",
      confirmWithoutSign: "ยืนยันโดยไม่เซ็น",
      close: "ปิด",
    }
  : {
      upload: "Attach signature image",
      uploadHelp: "PNG, JPG, and WebP up to 10 MB. The image is resized automatically.",
      processing: "Processing signature…",
      preview: "Signature preview",
      noImage: "No signature image attached",
      remember: "Remember this signature for next time",
      remove: "Do not use this signature",
      confirmOrSend: "Confirm with signature",
      confirmWithoutSign: "Confirm without signing",
      close: "Close",
    };

export default function SaleApprovalSignatureModal({
  open,
  language,
  title,
  subtitle,
  savedSignature = "",
  submitting = false,
  onClose,
  onConfirm,
}: Props) {
  const copy = copyOf(language);
  const [signatureImage, setSignatureImage] = useState("");
  const [rememberSignature, setRememberSignature] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSignatureImage(savedSignature);
    setRememberSignature(Boolean(savedSignature));
    setProcessing(false);
  }, [open, savedSignature]);

  const attachSignature = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setSignatureImage("");
      return;
    }
    let bitmap: ImageBitmap | null = null;
    setProcessing(true);
    try {
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 40_000_000) throw new Error("invalid signature image");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1200 / bitmap.width, 500 / bitmap.height);
      let width = Math.max(1, Math.round(bitmap.width * scale));
      let height = Math.max(1, Math.round(bitmap.height * scale));
      let image = "";
      for (let attempt = 0; attempt < 8; attempt += 1) {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("signature canvas unavailable");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        image = canvas.toDataURL("image/jpeg", Math.max(0.35, 0.88 - attempt * 0.08));
        if (image.length <= 180_000) break;
        width = Math.max(1, Math.round(width * 0.8));
        height = Math.max(1, Math.round(height * 0.8));
      }
      bitmap.close();
      bitmap = null;
      if (!image || image.length > 180_000) throw new Error("signature image too large");
      setSignatureImage(image);
    } catch {
      bitmap?.close();
      setSignatureImage("");
    } finally {
      setProcessing(false);
    }
  };

  if (!open) return null;
  return (
    <div
      className="documents-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !processing && !submitting) onClose(); }}
    >
      <section className="documents-modal documents-signature-modal" role="dialog" aria-modal="true" aria-labelledby="sale-approval-signature-title">
        <div className="documents-modal-head">
          <div>
            <h2 id="sale-approval-signature-title">{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button type="button" aria-label={copy.close} onClick={onClose} disabled={processing || submitting}>×</button>
        </div>
        <label className="documents-signature-upload">
          <span>{copy.upload}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => { void attachSignature(event.target.files?.[0]); event.currentTarget.value = ""; }}
          />
          <small>{processing ? copy.processing : copy.uploadHelp}</small>
        </label>
        <div className={`documents-signature-preview${signatureImage ? "" : " is-empty"}`}>
          {signatureImage ? <img src={signatureImage} alt={copy.preview} /> : <span>{copy.noImage}</span>}
        </div>
        <label className="documents-remember-signature">
          <input type="checkbox" checked={rememberSignature} onChange={(event) => setRememberSignature(event.target.checked)} />
          {copy.remember}
        </label>
        <div className="documents-signature-actions">
          <button type="button" onClick={() => setSignatureImage("")} disabled={!signatureImage || processing || submitting}>{copy.remove}</button>
          <button
            type="button"
            className="documents-primary"
            disabled={processing || submitting}
            onClick={() => onConfirm(signatureImage, rememberSignature)}
          >
            {processing ? copy.processing : signatureImage ? copy.confirmOrSend : copy.confirmWithoutSign}
          </button>
        </div>
      </section>
    </div>
  );
}
