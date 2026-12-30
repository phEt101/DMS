import { downloadBlob } from '../doc/report/components/assets'

export type SaleExportRow = {
  activity_date: string
  start_time?: string | null
  end_time?: string | null
  customer_company?: string | null
  address?: string | null
  project?: string | null
  customer_name?: string | null
  position?: string | null
  phone?: string | null
  details?: string | null
  notes?: string | null
}

export type SaleExportOptions = {
  rows: SaleExportRow[]
  title: string
  employeeLabel: string
  dateRangeLabel: string
  language: 'th' | 'en'
}

const columns = [
  ['date', 'วันที่', 'Date'],
  ['time', 'เวลา', 'Time'],
  ['company', 'บริษัท/หน่วยงาน', 'Company / department'],
  ['address', 'ที่อยู่', 'Address'],
  ['project', 'โครงการ/งาน', 'Project / task'],
  ['customer', 'ชื่อลูกค้า', 'Customer'],
  ['position', 'ตำแหน่ง', 'Position'],
  ['phone', 'เบอร์โทร', 'Phone'],
  ['details', 'รายละเอียดงาน', 'Work details'],
  ['notes', 'หมายเหตุ', 'Notes'],
] as const

const headers = (language: SaleExportOptions['language']) => columns.map((column) => language === 'th' ? column[1] : column[2])
const valueRows = (rows: SaleExportRow[], language: SaleExportOptions['language']) => rows.map((row) => {
  const date = row.activity_date
    ? new Intl.DateTimeFormat(language === 'th' ? 'th-TH' : 'en-US', { day: '2-digit', month: 'short', year: 'numeric' })
      .format(new Date(`${row.activity_date.slice(0, 10)}T12:00:00`))
    : ''
  const time = row.start_time || row.end_time
    ? `${String(row.start_time ?? '').slice(0, 5)}–${String(row.end_time ?? '').slice(0, 5)}`
    : ''
  return [date, time, row.customer_company ?? '', row.address ?? '', row.project ?? '', row.customer_name ?? '', row.position ?? '', row.phone ?? '', row.details ?? '', row.notes ?? '']
})

const safeFilePart = (value: string) => value.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_').slice(0, 80) || 'all'
const fileBase = (options: SaleExportOptions) => `SALE_${safeFilePart(options.employeeLabel)}_${safeFilePart(options.dateRangeLabel)}`
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export async function exportSaleXlsx(options: SaleExportOptions): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('SALE Report', { views: [{ showGridLines: false }] })
  const widths = [14, 12, 22, 26, 22, 18, 16, 16, 38, 26]
  sheet.columns = widths.map((width) => ({ width }))
  const lastColumn = columns.length
  const writeHeading = (row: number, text: string, size: number, bold = true) => {
    sheet.mergeCells(row, 1, row, lastColumn)
    const cell = sheet.getCell(row, 1)
    cell.value = text
    cell.font = { name: 'Tahoma', size, bold }
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
  }
  writeHeading(1, options.title, 16)
  writeHeading(2, `${options.language === 'th' ? 'Sale' : 'Sale'} : ${options.employeeLabel}`, 11)
  writeHeading(3, `${options.language === 'th' ? 'วันที่' : 'Date'} : ${options.dateRangeLabel}`, 11)

  const border = { style: 'thin' as const, color: { argb: 'FF000000' } }
  const box = { top: border, left: border, bottom: border, right: border }
  const headerRow = sheet.getRow(5)
  headers(options.language).forEach((header, index) => {
    const cell = headerRow.getCell(index + 1)
    cell.value = header
    cell.font = { name: 'Tahoma', size: 10, bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9E9E9' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = box
  })
  headerRow.height = 26
  valueRows(options.rows, options.language).forEach((values, rowIndex) => {
    const row = sheet.getRow(rowIndex + 6)
    values.forEach((value, index) => {
      const cell = row.getCell(index + 1)
      cell.value = value
      cell.font = { name: 'Tahoma', size: 10 }
      cell.alignment = { horizontal: [2, 3, 4, 5, 8, 9].includes(index) ? 'left' : 'center', vertical: 'middle', wrapText: true }
      cell.border = box
    })
    row.height = 24
  })
  sheet.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true }
  const buffer = await workbook.xlsx.writeBuffer()
  downloadBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileBase(options)}.xlsx`)
}

export async function exportSaleDocx(options: SaleExportOptions): Promise<void> {
  const {
    AlignmentType, BorderStyle, Document, PageOrientation, Packer, Paragraph, ShadingType,
    Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
  } = await import('docx')
  const data = valueRows(options.rows, options.language)
  const widths = [900, 800, 1300, 1500, 1300, 1100, 1000, 900, 2100, 1300]
  const cell = (text: string, width: number, bold = false, header = false) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    shading: header ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E9E9E9' } : undefined,
    margins: { top: 40, bottom: 40, left: 60, right: 60 },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text, font: 'Tahoma', size: 16, bold })] })],
  })
  const header = new TableRow({ tableHeader: true, children: headers(options.language).map((text, index) => cell(text, widths[index], true, true)) })
  const rows = data.map((values) => new TableRow({ cantSplit: true, children: values.map((text, index) => cell(text, widths[index])) }))
  const doc = new Document({
    title: options.title,
    sections: [{
      properties: { page: { orientation: PageOrientation.LANDSCAPE, margin: { top: 500, bottom: 500, left: 500, right: 500 } } },
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: options.title, font: 'Tahoma', size: 28, bold: true })] }),
        new Paragraph({ children: [new TextRun({ text: `Sale : ${options.employeeLabel}`, font: 'Tahoma', size: 20, bold: true })] }),
        new Paragraph({ children: [new TextRun({ text: `${options.language === 'th' ? 'วันที่' : 'Date'} : ${options.dateRangeLabel}`, font: 'Tahoma', size: 20, bold: true })] }),
        new Table({ layout: TableLayoutType.FIXED, width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA }, columnWidths: widths, borders: { top: { style: BorderStyle.SINGLE, size: 4, color: '000000' }, bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' }, left: { style: BorderStyle.SINGLE, size: 4, color: '000000' }, right: { style: BorderStyle.SINGLE, size: 4, color: '000000' }, insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '000000' }, insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '000000' } }, rows: [header, ...rows] }),
      ],
    }],
  })
  downloadBlob(await Packer.toBlob(doc), `${fileBase(options)}.docx`)
}

export async function exportSalePdf(options: SaleExportOptions): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  const body = valueRows(options.rows, options.language).map((values) => `<tr>${values.map((value, index) => `<td class="${[2, 3, 4, 5, 8, 9].includes(index) ? 'left' : ''}">${escapeHtml(value)}</td>`).join('')}</tr>`).join('')
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;padding:28px;background:#fff;color:#000;font-family:Tahoma,Arial,sans-serif'
  host.innerHTML = `<style>h1{text-align:center;font-size:24px;margin:0 0 10px}p{font-size:16px;font-weight:700;margin:4px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:14px}th,td{border:1px solid #000;padding:5px;font-size:11px;line-height:1.25;vertical-align:middle;text-align:center;overflow-wrap:anywhere;white-space:pre-wrap}th{background:#e9e9e9;font-weight:700}.left{text-align:left}</style><h1>${escapeHtml(options.title)}</h1><p>Sale : ${escapeHtml(options.employeeLabel)}</p><p>${escapeHtml(options.language === 'th' ? 'วันที่' : 'Date')} : ${escapeHtml(options.dateRangeLabel)}</p><table><thead><tr>${headers(options.language).map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`
  document.body.appendChild(host)
  try {
    const canvas = await html2canvas(host, { scale: 2, backgroundColor: '#ffffff', logging: false })
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
    const pageWidth = 297
    const pageHeight = 210
    const margin = 8
    const imageWidth = pageWidth - margin * 2
    const imageHeight = canvas.height * imageWidth / canvas.width
    const pageContentHeight = pageHeight - margin * 2
    let offset = 0
    let page = 0
    while (offset < imageHeight) {
      if (page > 0) pdf.addPage('a4', 'landscape')
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', margin, margin - offset, imageWidth, imageHeight, undefined, 'FAST')
      offset += pageContentHeight
      page += 1
    }
    pdf.setProperties({ title: options.title, author: options.employeeLabel })
    downloadBlob(pdf.output('blob'), `${fileBase(options)}.pdf`)
  } finally {
    host.remove()
  }
}
