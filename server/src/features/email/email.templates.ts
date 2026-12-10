export type EmailDocument = {
  kind: string
  requestNo: string
  submitterName: string
  submittedAt: string
  status: string
  details?: string
  rejectionReason?: string
  appUrl: string
  approvalLinks?: { approve: string; reject: string }
}

const labels: Record<string, string> = {
  leave: 'คำขอลา', ot: 'คำขอทำงานล่วงเวลา', timefix: 'คำขอแก้ไขเวลา', outing: 'คำขอออกนอกสถานที่',
}
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!))

export function documentEmail(event: 'submitted' | 'approved' | 'rejected', data: EmailDocument) {
  const title = event === 'submitted' ? 'มีเอกสารรออนุมัติ'
    : event === 'approved' ? 'เอกสารได้รับอนุมัติ' : 'เอกสารถูกปฏิเสธ'
  const values: Array<[string, string]> = [
    ['ประเภทเอกสาร', labels[data.kind] ?? data.kind],
    ['เลขที่เอกสาร', data.requestNo],
    ['ผู้ยื่นเอกสาร', data.submitterName],
    ['วันที่ยื่น', data.submittedAt],
    ['สถานะ', data.status],
  ]
  if (data.details) values.push(['รายละเอียด', data.details])
  if (data.rejectionReason) values.push(['เหตุผล', data.rejectionReason])
  const rows = values.map(([label, value]) => `<tr><th style="text-align:left;padding:8px 12px;color:#475569">${escapeHtml(label)}</th><td style="padding:8px 12px">${escapeHtml(value)}</td></tr>`).join('')
  const appUrl = escapeHtml(data.appUrl)
  const approvalButtons = data.approvalLinks
    ? `<p style="margin-top:24px"><a href="${escapeHtml(data.approvalLinks.approve)}" style="display:inline-block;background:#16834a;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;margin-right:8px">อนุมัติ</a><a href="${escapeHtml(data.approvalLinks.reject)}" style="display:inline-block;background:#b42318;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">ปฏิเสธ</a></p><p style="color:#475569;font-size:13px">ลิงก์จะเปิดหน้ายืนยัน ระบบจะบันทึกผลหลังจากยืนยันอีกครั้งเท่านั้น</p>`
    : ''
  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#172033"><main style="max-width:640px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden"><header style="background:#123b63;color:#fff;padding:22px 28px"><strong>Boswell DMS</strong><h1 style="font-size:22px;margin:14px 0 0">${title}</h1></header><section style="padding:24px 28px"><table style="width:100%;border-collapse:collapse">${rows}</table>${approvalButtons}<p style="margin-top:24px"><a href="${appUrl}" style="background:#1769aa;color:#fff;padding:11px 18px;border-radius:6px;text-decoration:none">เข้าสู่ระบบ DMS</a></p></section></main></body></html>`
  const text = `Boswell DMS - ${title}\n${values.map(([label, value]) => `${label}: ${value}`).join('\n')}${data.approvalLinks ? `\nอนุมัติ: ${data.approvalLinks.approve}\nปฏิเสธ: ${data.approvalLinks.reject}\nเปิดลิงก์แล้วต้องยืนยันอีกครั้งก่อนบันทึกผล` : ''}\nเข้าสู่ระบบ: ${data.appUrl}`
  return { subject: `[Boswell DMS] ${title}: ${data.requestNo}`, html, text }
}

export function passwordResetEmail(resetUrl: string) {
  const link = escapeHtml(resetUrl)
  return {
    subject: '[Boswell DMS] รีเซ็ตรหัสผ่าน',
    html: `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#172033"><main style="max-width:600px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden"><header style="background:#123b63;color:#fff;padding:22px 28px"><strong>Boswell DMS</strong><h1 style="font-size:22px;margin:14px 0 0">รีเซ็ตรหัสผ่าน</h1></header><section style="padding:24px 28px"><p>เราได้รับคำขอรีเซ็ตรหัสผ่านบัญชี Boswell DMS ของคุณ ลิงก์นี้ใช้ได้ 15 นาทีและใช้ได้ครั้งเดียว</p><p style="margin-top:24px"><a href="${link}" style="display:inline-block;background:#1769aa;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">ตั้งรหัสผ่านใหม่</a></p><p>หากคุณไม่ได้เป็นผู้ขอ สามารถเพิกเฉยต่ออีเมลนี้ได้</p></section></main></body></html>`,
    text: `Boswell DMS - รีเซ็ตรหัสผ่าน\nเปิดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ 15 นาทีและครั้งเดียว):\n${resetUrl}\nหากคุณไม่ได้เป็นผู้ขอ สามารถเพิกเฉยต่ออีเมลนี้ได้`,
  }
}

export function passwordResetSuccessEmail() {
  return {
    subject: '[Boswell DMS] เปลี่ยนรหัสผ่านแล้ว',
    html: '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#172033"><main style="max-width:600px;margin:24px auto;padding:24px;background:#fff"><strong>Boswell DMS</strong><h1>เปลี่ยนรหัสผ่านแล้ว</h1><p>รหัสผ่านบัญชีของคุณถูกเปลี่ยนเรียบร้อยแล้ว และระบบได้ออกจากระบบอุปกรณ์เดิมทั้งหมด</p><p>หากคุณไม่ได้ดำเนินการนี้ โปรดติดต่อผู้ดูแลระบบทันที</p></main></body></html>',
    text: 'Boswell DMS - เปลี่ยนรหัสผ่านแล้ว\nรหัสผ่านบัญชีของคุณถูกเปลี่ยนและออกจากระบบอุปกรณ์เดิมทั้งหมดแล้ว หากคุณไม่ได้ดำเนินการนี้ โปรดติดต่อผู้ดูแลระบบทันที',
  }
}
