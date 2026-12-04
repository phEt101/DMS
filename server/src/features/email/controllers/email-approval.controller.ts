import type { Request, Response } from 'express'
import { httpError } from '../../../middleware/errors.js'
import { confirmEmailApproval } from '../../employee requests/controllers/employee-requests.controller.js'
import { inspectEmailApprovalToken, type ApprovalAction } from '../email-approval.service.js'

function inputOf(req: Request): { token: string; action: ApprovalAction } {
  const token = typeof req.body?.token === 'string' ? req.body.token : ''
  const action = req.body?.action
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || (action !== 'approve' && action !== 'reject')) {
    throw httpError(400, 'ข้อมูลลิงก์อนุมัติไม่ถูกต้อง')
  }
  return { token, action }
}

export async function preview(req: Request, res: Response) {
  const input = inputOf(req)
  const context = await inspectEmailApprovalToken(input.token, input.action)
  if (!context) throw httpError(404, 'ลิงก์อนุมัติไม่ถูกต้อง หมดอายุ ถูกใช้แล้ว หรือไม่มีสิทธิ์')
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.json(context.preview)
}

export async function confirm(req: Request, res: Response) {
  const input = inputOf(req)
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (note.length > 5000) throw httpError(400, 'เหตุผลยาวเกินกำหนด')
  const result = await confirmEmailApproval({ token: input.token, action: input.action, note })
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.json(result)
}
