// ชื่อบริษัทเต็มบนหัวกระดาษ (สมุดบันทึกการลา / รายงานสรุปการใช้รถ) — อิงบริษัทของผู้ใช้ + ภาษา
// เก็บไว้ที่เดียวเพื่อให้ทุกหน้าใช้ชื่อบริษัทจากจุดเดียวกัน เปลี่ยนบริษัทเมื่อผู้ใช้เปลี่ยนบริษัท
type Language = 'th' | 'en'

const COMPANY_FULL_NAMES: Record<string, Record<Language, string>> = {
  boswell: { th: 'บริษัท บอสเวลล์ คอนเนคชั่น กรุ๊ป จำกัด', en: 'Boswell Connection Group Co., Ltd.' },
  'big money': { th: 'บริษัท บิ๊ก มันนี่ พลัส จำกัด', en: 'Big Money Plus Co., Ltd' },
  'boswell digital': { th: 'บริษัท บอสเวลล์ ดิจิทัล โฮลดิ้ง จำกัด', en: 'Boswell Digital Holding Co., Ltd' },
}

export function getCompanyFullName(companyName: string | undefined | null, language: Language = 'th'): string {
  const key = Object.keys(COMPANY_FULL_NAMES).find((candidate) => (companyName ?? '').trim().toLowerCase().includes(candidate))
  if (key) return COMPANY_FULL_NAMES[key][language]
  return companyName || COMPANY_FULL_NAMES.boswell.th
}
