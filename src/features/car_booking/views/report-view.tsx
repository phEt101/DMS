import { Fragment, useMemo, useRef, useState } from 'react'
import { useToast } from '../../../components/toast-provider'
import { numberText, shortDate } from '../constants'
import {
  buildReportModel,
  costPerKmText,
  estCostText,
  projectLabel,
  summaryFuelText,
  type ReportFormat,
  type ReportModel,
  type ReportSummary,
} from '../report-model'
import {
  exportReportDocx,
  exportReportExcel,
  exportReportPdf,
  printReport,
} from '../report-export'
import type { CarBookingProject } from '../types'
import { signatureUrl } from '../services/car-booking.service'

function FuelSummary({ model }: { model: ReportModel }) {
  const { totals: T, rt } = model
  const costTable = [10, 50, 100, 200, 500]
  return (
    <div className="cb-box cb-fm">
      <b>สรุปต้นทุนน้ำมัน</b> <small className="cb-hint">(ตามตัวกรองที่เลือก)</small>
      <div className="cb-dg" style={{ margin: '10px 0' }}>
        <div><small>ระยะทางรวม</small><b>{numberText(T.km)} กม.</b></div>
        <div><small>ค่าน้ำมันที่เติมรวม</small><b>฿{numberText(T.fl)}</b></div>
        <div><small>ต้นทุนเฉลี่ย</small><b>{rt ? `฿${rt.toFixed(2)} ต่อ กม.` : '-'}</b></div>
        <div><small>ทุก 100 กม. ใช้เงิน</small><b>{rt ? `฿${numberText(Math.round(rt * 100))}` : '-'}</b></div>
        <div><small>เงิน ฿100 วิ่งได้</small><b>{rt ? `${Math.round(100 / rt)} กม.` : '-'}</b></div>
      </div>
      <b>สูตรที่ใช้</b>
      <br />
      ① ระยะทาง = เลขไมล์หลัง − เลขไมล์ก่อน
      <br />
      ② ต้นทุนเฉลี่ย (฿ ต่อ กม.) = ค่าน้ำมันที่เติมรวม ÷ ระยะทางรวม
      {rt ? ` = ${numberText(T.fl)} ÷ ${numberText(T.km)} = ${rt.toFixed(2)}` : ''}
      <br />
      ③ ต้นทุนของแต่ละรายการ (ประมาณ) = ระยะทางของรายการ × ต้นทุนเฉลี่ย
      <br />
      ④ น้ำมันที่ใช้ (%) ≈ น้ำมันก่อน − น้ำมันหลัง (ใช้ค่ากลางของช่วง: 0-25 = 12.5, 26-50 = 38, 51-75 = 63, 76-100 = 88)
      {rt ? (
        <div className="cb-sc" style={{ marginTop: 10 }}>
          <table className="cb-doc-table" style={{ minWidth: 460 }}>
            <thead>
              <tr>
                <th>ระยะทาง</th>
                {costTable.map((km) => <th key={km}>{km} กม.</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>ต้นทุนน้ำมัน ≈ ฿</td>
                {costTable.map((km) => <td key={km}>{numberText(Math.round(km * rt))}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
      <small className="cb-hint">
        ระบบเก็บน้ำมันเป็นช่วง ไม่ใช่ตัวเลขเป๊ะ ต้นทุนจึงคิดจากเงินที่เติมจริงเฉลี่ยตามระยะทาง
        ถ้าช่วงที่เลือกยังไม่มีการเติมน้ำมันจะคำนวณต้นทุนไม่ได้ เป็นค่าประมาณเพื่อดูภาพรวม
        ถ้ามีการเติมระหว่างทาง % ที่ใช้จริงจะมากกว่าที่แสดง (แสดงเป็น ≥)
      </small>
    </div>
  )
}

function SummaryCells({ summary, rt }: { summary: ReportSummary; rt: number }) {
  return (
    <>
      <td>{summaryFuelText(summary)}</td>
      <td>{costPerKmText(summary.km, summary.fl)}</td>
      <td>{estCostText(summary.km, rt)}</td>
    </>
  )
}

export default function ReportView({
  projects,
  companyName,
}: {
  projects: CarBookingProject[]
  companyName: string
}) {
  const { showToast } = useToast()
  const paperRef = useRef<HTMLDivElement>(null)
  const [format, setFormat] = useState<ReportFormat>('p')
  const [projectId, setProjectId] = useState<number | null>(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const model = useMemo(
    () => buildReportModel(projects, { format, projectId, fromDate, toDate }, companyName),
    [projects, format, projectId, fromDate, toDate, companyName],
  )
  const { totals: T, rt, groups } = model

  const runExport = async (key: string, task: () => Promise<void>, successMessage: string) => {
    if (busy) return
    setBusy(key)
    try {
      await task()
      showToast(successMessage, 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'ส่งออกไม่สำเร็จ', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <div className="cb-fl">
        <div>
          <label>รูปแบบการแสดง</label>
          <div className="cb-tabs" style={{ margin: 0 }}>
            {([['p', 'โครงการ'], ['s', 'SO'], ['ps', 'โครงการ + SO']] as Array<[ReportFormat, string]>).map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={format === value ? 'cb-on' : ''}
                onClick={() => setFormat(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label>{model.formatLabel}</label>
          <select
            value={projectId ?? ''}
            onChange={(event) => setProjectId(event.target.value === '' ? null : Number(event.target.value))}
          >
            <option value="">ทั้งหมด</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{projectLabel(project, format)}</option>
            ))}
          </select>
        </div>
        <div>
          <label>เริ่มใช้รถตั้งแต่วันที่</label>
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
        </div>
        <div>
          <label>ถึงวันที่</label>
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </div>
      </div>

      <div className="cb-xb">
        <button type="button" className="cb-x1" disabled={Boolean(busy)} onClick={() => { void runExport('xlsx', () => exportReportExcel(model), 'ส่งออก Excel แล้ว') }}>ส่งออก Excel</button>
        <button type="button" className="cb-x2" disabled={Boolean(busy)} onClick={() => { void runExport('docx', () => exportReportDocx(model), 'ส่งออก Word แล้ว') }}>ส่งออก Word</button>
        <button type="button" className="cb-x3" disabled={Boolean(busy)} onClick={() => { void runExport('pdf', () => exportReportPdf(paperRef.current), 'ส่งออก PDF แล้ว') }}>ส่งออก PDF</button>
        <button type="button" className="cb-x4" disabled={Boolean(busy)} onClick={() => { void runExport('print', () => printReport(paperRef.current), 'ส่งไปพิมพ์แล้ว') }}>พิมพ์</button>
      </div>

      <div className="cb-paper" ref={paperRef}>
        <div className="cb-pt">{companyName}</div>
        <div className="cb-ps">รายงานสรุปการใช้รถ</div>
        <div className="cb-pi">
          <div>รูปแบบ: {model.formatLabel}<br />{model.filterLabel}</div>
          <div>ช่วงวันที่เริ่มใช้รถ: {model.dateRangeLabel}<br />จำนวนรถที่คืนแล้ว {T.n} คัน</div>
          <div style={{ textAlign: 'right' }}>
            ระยะทางรวม {numberText(T.km)} กม.<br />
            เติมน้ำมันรวม ฿{numberText(T.fl)} · สภาพรถไม่ปกติ {model.abnormalCount} รายการ<br />
            <b>
              {numberText(T.km)} กม. = ฿{numberText(T.fl)}
              {T.u ? ` · น้ำมันใช้ ≈ ${T.u}%` : ''}
              {rt ? ` · ฿${rt.toFixed(2)} ต่อ กม.` : ''}
            </b>
          </div>
        </div>

        {groups.length ? <FuelSummary model={model} /> : null}

        {groups.length ? (
          <div className="cb-sc">
            <table className="cb-doc-table cb-doc-table--main">
              <thead>
                <tr>
                  <th rowSpan={2}>ลำดับ</th>
                  <th colSpan={2}>วันที่ใช้รถ</th>
                  <th rowSpan={2}>ผู้ใช้รถ</th>
                  <th rowSpan={2}>ทะเบียน</th>
                  <th rowSpan={2}>ปลายทาง</th>
                  <th colSpan={3}>เลขไมล์ (กม.)</th>
                  <th colSpan={3}>น้ำมัน</th>
                  <th colSpan={3}>สูตรคำนวณ</th>
                  <th rowSpan={2}>สภาพรถ</th>
                  <th rowSpan={2}>ลายเซ็นอนุมัติคืนรถ (HR)</th>
                </tr>
                <tr>
                  <th>ตั้งแต่</th>
                  <th>ถึง</th>
                  <th>ก่อน</th>
                  <th>หลัง</th>
                  <th>ระยะทาง</th>
                  <th>ก่อน</th>
                  <th>หลัง</th>
                  <th>เติม (บาท)</th>
                  <th>ใช้ไป (%)</th>
                  <th>฿ ต่อ กม.</th>
                  <th>ต้นทุนประมาณ (฿)</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <Fragment key={group.projectId}>
                    <tr className="cb-gh">
                      <td colSpan={17} className="l">
                        {group.label}{' '}
                        <span className="cb-hint" style={{ fontWeight: 400 }}>· {group.meta}</span>
                      </td>
                    </tr>
                    {group.rows.map((row) => (
                      <tr key={row.pv.id}>
                        <td>{row.seq}</td>
                        <td>{shortDate(row.project.startDate)}</td>
                        <td>{shortDate(row.project.endDate)}</td>
                        <td className="l">{row.crewNames}</td>
                        <td>{row.pv.licensePlate}</td>
                        <td className="l">{row.pv.destination ?? '-'}</td>
                        <td>{numberText(row.pv.preOdometer)}</td>
                        <td>{numberText(row.pv.returnOdometer)}</td>
                        <td>{numberText(row.km)}</td>
                        <td>{row.preFuelText}</td>
                        <td>{row.returnFuelText}</td>
                        <td>{row.refuel ? numberText(row.refuel) : '-'}</td>
                        <td>{row.fuelUsedText}</td>
                        <td>{costPerKmText(row.km, row.refuel)}</td>
                        <td>{estCostText(row.km, rt)}</td>
                        <td className="l">
                          {row.condition.length ? (
                            <>
                              <span className="cb-badge cb-badge--e">ไม่ปกติ</span>{' '}
                              <small>{row.condition.join(' | ')}</small>
                            </>
                          ) : (
                            <span className="cb-badge cb-badge--o">ปกติ</span>
                          )}
                        </td>
                        <td className="cb-sig-cell">
                          {row.hrSignatureId ? (
                            <div className="cb-sig-block">
                              <img
                                className="cb-signature-img cb-signature-img--sig"
                                src={signatureUrl(row.hrSignatureId)}
                                alt={`ลายเซ็น ${row.hrName}`}
                              />
                              <span className="cb-sig-name">{row.hrName}</span>
                              <br />
                              <small className="cb-sig-date">อนุมัติคืนรถ {shortDate(row.hrDate)}</small>
                            </div>
                          ) : (
                            <span className="cb-sig-none">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="cb-sub">
                      <td colSpan={8} className="r">รวม {group.label}: {group.summary.n} คัน</td>
                      <td>{numberText(group.summary.km)}</td>
                      <td colSpan={2}></td>
                      <td>{numberText(group.summary.fl)}</td>
                      <SummaryCells summary={group.summary} rt={rt} />
                      <td colSpan={2}></td>
                    </tr>
                  </Fragment>
                ))}
                <tr className="cb-gt">
                  <td colSpan={8} className="r">รวมทั้งหมด: {T.n} รายการ</td>
                  <td>{numberText(T.km)}</td>
                  <td colSpan={2}></td>
                  <td>{numberText(T.fl)}</td>
                  <SummaryCells summary={T} rt={rt} />
                  <td colSpan={2}></td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="cb-box" style={{ textAlign: 'center', color: 'var(--cb-mu)' }}>
            ยังไม่มีรายการที่ HR อนุมัติคืนรถตามตัวกรองที่เลือก (รายการจะเข้ารายงานเมื่อ HR ตรวจรับรถแล้ว)
          </div>
        )}

        {model.perReturner.length ? (
          <div className="cb-box" style={{ marginTop: 14 }}>
            <h4 style={{ margin: '0 0 8px' }}>สรุปตามผู้กรอกข้อมูลคืนรถ</h4>
            <div className="cb-sc">
              <table className="cb-doc-table" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th>ชื่อ</th>
                    <th>จำนวนครั้ง</th>
                    <th>ระยะทางรวม (กม.)</th>
                    <th>เติมน้ำมัน (บาท)</th>
                    <th>ใช้ไป (%)</th>
                    <th>฿ ต่อ กม.</th>
                    <th>ต้นทุนประมาณ (฿)</th>
                  </tr>
                </thead>
                <tbody>
                  {model.perReturner.map((returner) => (
                    <tr key={returner.name}>
                      <td className="l">{returner.name}</td>
                      <td>{returner.summary.n}</td>
                      <td>{numberText(returner.summary.km)}</td>
                      <td>{numberText(returner.summary.fl)}</td>
                      <SummaryCells summary={returner.summary} rt={rt} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
