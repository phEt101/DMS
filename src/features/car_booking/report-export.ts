import { downloadBlob } from '../doc/report/components/assets'
import { bangkokToday, numberText, shortDate } from './constants'
import {
  costPerKmText,
  estCostText,
  summaryFuelText,
  type ReportModel,
  type ReportSummary,
  type ReportTripRow,
} from './report-model'

const COLUMN_WIDTHS = [10, 10, 11, 11, 34, 34, 8, 10, 10, 10, 9, 9, 9, 10, 8, 8, 9, 14, 12, 16]
const XLSX_HEADERS = [
  'เลขอ้างอิง', 'วันที่เริ่ม', 'วันที่สิ้นสุด', 'โครงการ', 'SO', 'ผู้รับผิดชอบ', 'ทะเบียน', 'ผู้ใช้รถ', 'ปลายทาง',
  'ไมล์ก่อน', 'ไมล์หลัง', 'ระยะทาง (กม.)', 'น้ำมันก่อน', 'น้ำมันหลัง', 'ค่าน้ำมัน (บาท)', 'ผู้กรอกคืนรถ', 'ผู้อนุมัติ (HR)', 'วันที่อนุมัติ', 'ข้อสังเกต',
]
const RETURNER_HEADERS = ['ชื่อ', 'จำนวนครั้ง', 'ระยะทางรวม (กม.)', 'เติมน้ำมัน (บาท)', 'ใช้ไป (%)', '฿ ต่อ กม.', 'ต้นทุนประมาณ (฿)']
const COST_TABLE_KM = [10, 50, 100, 200, 500]
const FUEL_HINT = 'ระบบเก็บน้ำมันเป็นช่วง ไม่ใช่ตัวเลขเป๊ะ ต้นทุนจึงคิดจากเงินที่เติมจริงเฉลี่ยตามระยะทาง ถ้าช่วงที่เลือกยังไม่มีการเติมน้ำมันจะคำนวณต้นทุนไม่ได้ เป็นค่าประมาณเพื่อดูภาพรวม ถ้ามีการเติมระหว่างทาง % ที่ใช้จริงจะมากกว่าที่แสดง (แสดงเป็น ≥)'

function reportFileBase(): string {
  return `รายงานการใช้รถ_${bangkokToday()}`
}

function fuelKvLines(model: ReportModel): Array<[string, string]> {
  const { totals: T, rt } = model
  return [
    ['ระยะทางรวม', `${numberText(T.km)} กม.`],
    ['ค่าน้ำมันที่เติมรวม', `฿${numberText(T.fl)}`],
    ['ต้นทุนเฉลี่ย', rt ? `฿${rt.toFixed(2)} ต่อ กม.` : '-'],
    ['ทุก 100 กม. ใช้เงิน', rt ? `฿${numberText(Math.round(rt * 100))}` : '-'],
    ['เงิน ฿100 วิ่งได้', rt ? `${Math.round(100 / rt)} กม.` : '-'],
  ]
}

function formulaLines(model: ReportModel): string[] {
  const { totals: T, rt } = model
  return [
    '① ระยะทาง = เลขไมล์หลัง − เลขไมล์ก่อน',
    `② ต้นทุนเฉลี่ย (฿ ต่อ กม.) = ค่าน้ำมันที่เติมรวม ÷ ระยะทางรวม${rt ? ` = ${numberText(T.fl)} ÷ ${numberText(T.km)} = ${rt.toFixed(2)}` : ''}`,
    '③ ต้นทุนของแต่ละรายการ (ประมาณ) = ระยะทางของรายการ × ต้นทุนเฉลี่ย',
    '④ น้ำมันที่ใช้ (%) ≈ น้ำมันก่อน − น้ำมันหลัง (ใช้ค่ากลางของช่วง: 0-25 = 12.5, 26-50 = 38, 51-75 = 63, 76-100 = 88)',
  ]
}

function summaryLine(model: ReportModel): string {
  const { totals: T, rt } = model
  return `${numberText(T.km)} กม. = ฿${numberText(T.fl)}${T.u ? ` · น้ำมันใช้ ≈ ${T.u}%` : ''}${rt ? ` · ฿${rt.toFixed(2)} ต่อ กม.` : ''}`
}

function tripValues(row: ReportTripRow, rt: number): Array<string | number | null> {
  return [
    row.seq,
    row.ref,
    shortDate(row.project.startDate),
    shortDate(row.project.endDate),
    row.crewNames,
    row.pv.licensePlate,
    row.pv.destination ?? '-',
    row.pv.preOdometer ?? 0,
    row.pv.returnOdometer ?? 0,
    row.km,
    row.preFuelText,
    row.returnFuelText,
    row.refuel ? row.refuel : '-',
    row.fuelUsedText,
    costPerKmText(row.km, row.refuel),
    estCostText(row.km, rt),
    row.condition.length ? `ไม่ปกติ: ${row.condition.join(' | ')}` : 'ปกติ',
    row.pv.returnFilledByName ?? '-',
    `${row.hrName} · อนุมัติคืนรถ ${shortDate(row.hrDate)}`,
  ]
}

function summaryValues(label: string, summary: ReportSummary, rt: number): Array<string | number | null> {
  return [
    label, null, null, null, null, null, null, null, null,
    summary.km, null, null, summary.fl,
    summaryFuelText(summary), costPerKmText(summary.km, summary.fl), estCostText(summary.km, rt),
    null, null,
  ]
}

export async function exportReportExcel(model: ReportModel) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Boswell DMS'
  workbook.title = 'รายงานการใช้รถ'
  const sheet = workbook.addWorksheet('รายงานการใช้รถ', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  sheet.columns = COLUMN_WIDTHS.map((width) => ({ width }))

  const header = sheet.addRow(XLSX_HEADERS)
  header.eachCell((cell) => {
    cell.font = { name: 'Tahoma', size: 9, bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9E9E9' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })

  const rows = model.groups.flatMap((group) => group.rows)
  for (const trip of rows) {
    const start = new Date(Date.parse(`${trip.project.startDate.slice(0, 10)}T00:00:00Z`))
    const end = new Date(Date.parse(`${trip.project.endDate.slice(0, 10)}T00:00:00Z`))
    const approved = trip.hrDate ? new Date(Date.parse(`${trip.hrDate.slice(0, 10)}T00:00:00Z`)) : null
    const row = sheet.addRow([
      trip.ref,
      start,
      end,
      trip.project.name,
      trip.project.soNumber ?? '',
      trip.project.responsibleName,
      trip.pv.licensePlate,
      trip.crewNames,
      trip.pv.destination ?? '',
      trip.pv.preOdometer ?? null,
      trip.pv.returnOdometer ?? null,
      trip.km,
      trip.preFuelText,
      trip.returnFuelText,
      trip.refuel || null,
      trip.pv.returnFilledByName ?? '',
      trip.hrName,
      approved,
      trip.condition.join(', '),
    ])
    row.eachCell((cell, column) => {
      cell.font = { name: 'Tahoma', size: 9 }
      cell.alignment = { horizontal: [1, 4, 7, 9, 19].includes(column) ? 'left' : 'center', vertical: 'middle', wrapText: true }
      if ([2, 3, 18].includes(column)) cell.numFmt = 'dd/mm/yyyy'
      if (typeof cell.value === 'number' && [10, 11, 12, 15].includes(column)) cell.numFmt = '#,##0'
    })
    if (trip.condition.length) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF6D6' } }
      })
    }
  }

  if (rows.length) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: XLSX_HEADERS.length },
    }
  } else {
    sheet.addRow([])
    sheet.addRow(['ยังไม่มีรายการที่ HR อนุมัติคืนรถตามตัวกรองที่เลือก'])
  }

  const buffer = await workbook.xlsx.writeBuffer()
  downloadBlob(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${reportFileBase()}.xlsx`,
  )
}

export async function exportReportDocx(model: ReportModel) {
  const {
    AlignmentType, BorderStyle, Document, PageOrientation, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
  } = await import('docx')
  const border = { style: BorderStyle.SINGLE, size: 1, color: '000000' }
  const borders = { top: border, bottom: border, left: border, right: border }

  const cell = (
    text: unknown,
    opts: { bold?: boolean; align?: 'left' | 'center' | 'right'; fill?: string; span?: number; size?: number } = {},
  ) => new TableCell({
    borders,
    columnSpan: opts.span,
    shading: opts.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill } : undefined,
    children: [new Paragraph({
      alignment: opts.align === 'left'
        ? AlignmentType.LEFT
        : opts.align === 'right'
          ? AlignmentType.RIGHT
          : AlignmentType.CENTER,
      children: [new TextRun({ text: String(text ?? ''), bold: opts.bold ?? false, font: 'Tahoma', size: opts.size ?? 13 })],
    })],
  })

  const headerCell = (text: unknown, span?: number) => cell(text, { bold: true, span, fill: 'E9E9E9', size: 14 })
  const paragraph = (text: string, opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right' } = {}) => new Paragraph({
    alignment: opts.align === 'left'
      ? AlignmentType.LEFT
      : opts.align === 'right'
        ? AlignmentType.RIGHT
        : opts.align === 'center'
          ? AlignmentType.CENTER
          : undefined,
    spacing: { after: 60 },
    children: [new TextRun({ text, bold: opts.bold, font: 'Tahoma', size: opts.size ?? 18 })],
  })

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
    paragraph(model.companyName, { bold: true, size: 30, align: 'center' }),
    paragraph('รายงานสรุปการใช้รถ', { bold: true, size: 24, align: 'center' }),
    paragraph(`รูปแบบ: ${model.formatLabel} · ${model.filterLabel}`, { size: 18 }),
    paragraph(`ช่วงวันที่เริ่มใช้รถ: ${model.dateRangeLabel} · จำนวนรถที่คืนแล้ว ${model.totals.n} คัน`, { size: 18 }),
    paragraph(`ระยะทางรวม ${numberText(model.totals.km)} กม. · เติมน้ำมันรวม ฿${numberText(model.totals.fl)} · สภาพรถไม่ปกติ ${model.abnormalCount} รายการ`, { size: 18 }),
    paragraph(summaryLine(model), { bold: true, size: 18 }),
  ]

  if (model.groups.length) {
    const kv = fuelKvLines(model)
    const costRows = [
      new TableRow({ tableHeader: true, children: ['ระยะทาง', ...COST_TABLE_KM.map((km) => `${km} กม.`)].map((text) => cell(text, { bold: true, fill: 'E9E9E9', size: 14 })) }),
      new TableRow({ children: ['ต้นทุนน้ำมัน ≈ ฿', ...COST_TABLE_KM.map((km) => numberText(Math.round(km * model.rt)))].map((text) => cell(text, { size: 14 })) }),
    ]
    children.push(
      paragraph('สรุปต้นทุนน้ำมัน (ตามตัวกรองที่เลือก)', { bold: true, size: 20 }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: kv.map(([key]) => cell(key, { bold: true, fill: 'E9E9E9', size: 14 })) }),
          new TableRow({ children: kv.map(([, value]) => cell(value, { size: 15 })) }),
        ],
      }),
      ...formulaLines(model).map((line) => paragraph(line, { size: 15 })),
    )
    if (model.rt) {
      children.push(new Table({ width: { size: 60, type: WidthType.PERCENTAGE }, rows: costRows }))
    }
    children.push(paragraph(FUEL_HINT, { size: 13 }))
  }

  if (model.groups.length) {
    const tableRows = [
      new TableRow({
        tableHeader: true,
        children: [
          headerCell('ลำดับ'), headerCell('เลขอ้างอิง'), headerCell('วันที่ใช้รถ', 2), headerCell('ผู้ใช้รถ'), headerCell('ทะเบียน'), headerCell('ปลายทาง'),
          headerCell('เลขไมล์ (กม.)', 3), headerCell('น้ำมัน', 3), headerCell('สูตรคำนวณ', 3),
          headerCell('สภาพรถ'), headerCell('ผู้กรอกคืนรถ'), headerCell('ลายเซ็นอนุมัติคืนรถ (HR)'),
        ],
      }),
      new TableRow({
        tableHeader: true,
        children: [
          headerCell(''), headerCell(''), headerCell('ตั้งแต่'), headerCell('ถึง'), headerCell(''), headerCell(''), headerCell(''),
          headerCell('ก่อน'), headerCell('หลัง'), headerCell('ระยะทาง'), headerCell('ก่อน'), headerCell('หลัง'), headerCell('เติม (บาท)'),
          headerCell('ใช้ไป (%)'), headerCell('฿ ต่อ กม.'), headerCell('ต้นทุนประมาณ (฿)'), headerCell(''), headerCell(''), headerCell(''),
        ],
      }),
    ]
    for (const group of model.groups) {
      tableRows.push(new TableRow({
        children: [cell(`${group.label} · ${group.meta}`, { bold: true, align: 'left', span: 19, fill: 'ECE9FF', size: 15 })],
      }))
      for (const trip of group.rows) {
        const values = tripValues(trip, model.rt)
        tableRows.push(new TableRow({
          cantSplit: true,
          children: values.map((value, index) => cell(value, {
            align: index === 4 || index === 6 || index === 16 ? 'left' : 'center',
            size: 12,
          })),
        }))
      }
      const s = group.summary
      tableRows.push(new TableRow({
        cantSplit: true,
        children: [
          cell(`รวม ${group.label}: ${s.n} คัน`, { bold: true, align: 'right', span: 9, fill: 'E9E9E9' }),
          cell(numberText(s.km), { bold: true }), cell(''), cell(''), cell(numberText(s.fl), { bold: true }),
          cell(summaryFuelText(s), { bold: true }), cell(costPerKmText(s.km, s.fl), { bold: true }), cell(estCostText(s.km, model.rt), { bold: true }),
          cell(''), cell(''), cell(''),
        ],
      }))
    }
    const T = model.totals
    tableRows.push(new TableRow({
      cantSplit: true,
      children: [
        cell(`รวมทั้งหมด: ${T.n} รายการ`, { bold: true, align: 'right', span: 9, fill: 'ECE9FF', size: 15 }),
        cell(numberText(T.km), { bold: true }), cell(''), cell(''), cell(numberText(T.fl), { bold: true }),
        cell(summaryFuelText(T), { bold: true }), cell(costPerKmText(T.km, T.fl), { bold: true }), cell(estCostText(T.km, model.rt), { bold: true }),
        cell(''), cell(''), cell(''),
      ],
    }))
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: tableRows }))
  } else {
    children.push(paragraph('ยังไม่มีรายการที่ HR อนุมัติคืนรถตามตัวกรองที่เลือก (รายการจะเข้ารายงานเมื่อ HR ตรวจรับรถแล้ว)', { size: 18, align: 'center' }))
  }

  if (model.perReturner.length) {
    children.push(paragraph('สรุปตามผู้กรอกข้อมูลคืนรถ', { bold: true, size: 20 }))
    children.push(new Table({
      width: { size: 70, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ tableHeader: true, children: RETURNER_HEADERS.map((header) => headerCell(header)) }),
        ...model.perReturner.map((returner) => {
          const s = returner.summary
          return new TableRow({
            cantSplit: true,
            children: [
              cell(returner.name, { align: 'left' }), cell(s.n), cell(numberText(s.km)), cell(numberText(s.fl)),
              cell(summaryFuelText(s)), cell(costPerKmText(s.km, s.fl)), cell(estCostText(s.km, model.rt)),
            ],
          })
        }),
      ],
    }))
  }

  const doc = new Document({
    creator: 'Boswell DMS',
    title: 'รายงานสรุปการใช้รถ',
    sections: [{
      properties: { page: { size: { width: 16838, height: 11906, orientation: PageOrientation.LANDSCAPE }, margin: { top: 500, bottom: 500, left: 500, right: 500 } } },
      children,
    }],
  })
  downloadBlob(await Packer.toBlob(doc), `${reportFileBase()}.docx`)
}

async function captureReportCanvas(paper: HTMLElement | null): Promise<HTMLCanvasElement> {
  if (!paper) throw new Error('ไม่พบรายงานสำหรับส่งออก')
  const { default: html2canvas } = await import('html2canvas')
  const clone = paper.cloneNode(true) as HTMLElement
  clone.classList.add('cb-paper--export')
  clone.style.width = '1120px'
  // ตัดปุ่มแท็บ / ปุ่มแบ่งหน้า / ปุ่มกรอง ออกจากภาพที่จะพิมพ์
  clone.querySelectorAll<HTMLElement>('.cb-view-tabs, .cb-pager, .cb-xb, .cb-fl').forEach((el) => el.remove())
  // เปิด scroll ให้ตารางกว้างเต็ม ไม่ถูกตัดขอบ
  clone.querySelectorAll<HTMLElement>('.cb-sc').forEach((el) => { el.style.overflow = 'visible' })
  clone.querySelectorAll<HTMLElement>('table').forEach((el) => { el.style.minWidth = '0' })
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1120px;background:#fff;pointer-events:none'
  host.appendChild(clone)
  document.body.appendChild(host)
  try {
    await Promise.all(Array.from(clone.querySelectorAll('img')).map((image) => image.decode().catch(() => undefined)))
    return await html2canvas(clone, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false })
  } finally {
    host.remove()
  }
}

export async function exportReportPdf(paper: HTMLElement | null) {
  const canvas = await captureReportCanvas(paper)
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  const margin = 8
  const usableW = 297 - margin * 2
  const usableH = 210 - margin * 2
  const scale = usableW / canvas.width
  const pageSlicePx = Math.max(1, Math.floor(usableH / scale))
  let offset = 0
  let page = 0
  while (offset < canvas.height) {
    const sliceHeight = Math.min(pageSlicePx, canvas.height - offset)
    const slice = document.createElement('canvas')
    slice.width = canvas.width
    slice.height = sliceHeight
    const context = slice.getContext('2d')
    if (!context) throw new Error('สร้างไฟล์ PDF ไม่สำเร็จ')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, slice.width, slice.height)
    context.drawImage(canvas, 0, offset, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight)
    if (page > 0) pdf.addPage()
    pdf.addImage(slice.toDataURL('image/jpeg', 0.95), 'JPEG', margin, margin, usableW, sliceHeight * scale)
    offset += sliceHeight
    page += 1
  }
  pdf.setProperties({ title: 'รายงานสรุปการใช้รถ', author: 'Boswell DMS' })
  downloadBlob(pdf.output('blob'), `${reportFileBase()}.pdf`)
}

export async function printReport(paper: HTMLElement | null) {
  const canvas = await captureReportCanvas(paper)
  const dataUrl = canvas.toDataURL('image/jpeg', 0.95)
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    throw new Error('ส่งไปพิมพ์ไม่สำเร็จ')
  }
  doc.open()
  doc.write('<!doctype html><html><head><meta charset="utf-8"><title>รายงานสรุปการใช้รถ</title><style>@page{size:A4 landscape;margin:8mm}html,body{margin:0;padding:0}img{display:block;width:100%}</style></head><body><img id="cb-print-image" alt=""></body></html>')
  doc.close()
  const image = doc.getElementById('cb-print-image') as HTMLImageElement | null
  if (!image) {
    frame.remove()
    throw new Error('ส่งไปพิมพ์ไม่สำเร็จ')
  }
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('ส่งไปพิมพ์ไม่สำเร็จ'))
    image.src = dataUrl
  })
  const win = frame.contentWindow
  if (!win) {
    frame.remove()
    throw new Error('ส่งไปพิมพ์ไม่สำเร็จ')
  }
  win.addEventListener('afterprint', () => frame.remove())
  window.setTimeout(() => frame.remove(), 60_000)
  win.focus()
  win.print()
}
