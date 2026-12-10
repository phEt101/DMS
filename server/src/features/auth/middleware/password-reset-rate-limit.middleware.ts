import { createHash } from 'node:crypto'
import type { RequestHandler } from 'express'

type Bucket = { count: number; expiresAt: number }
export type PasswordResetRateLimitState = { perIp: Map<string, Bucket>; perEmail: Map<string, Bucket> }

export function createPasswordResetRateLimitState(): PasswordResetRateLimitState {
  return { perIp: new Map(), perEmail: new Map() }
}

export function consumePasswordResetQuota(
  state: PasswordResetRateLimitState,
  input: { ip: string; email: string; now?: number; perIpLimit?: number; perEmailLimit?: number; windowMs?: number },
): { allowed: boolean; retryAfterSeconds: number } {
  const now = input.now ?? Date.now()
  const windowMs = input.windowMs ?? 60 * 60 * 1000
  const ipLimit = input.perIpLimit ?? 60
  const emailLimit = input.perEmailLimit ?? 3
  const emailHash = createHash('sha256').update(input.email.trim().toLowerCase()).digest('hex')
  const check = (map: Map<string, Bucket>, key: string, max: number) => {
    let bucket = map.get(key)
    if (!bucket || bucket.expiresAt <= now) {
      bucket = { count: 0, expiresAt: now + windowMs }
      map.set(key, bucket)
    }
    if (bucket.count >= max) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)) }
    bucket.count += 1
    return { allowed: true, retryAfterSeconds: 0 }
  }
  for (const map of [state.perIp, state.perEmail]) {
    for (const [key, bucket] of map) if (bucket.expiresAt <= now) map.delete(key)
  }
  if (state.perIp.size > 10_000) state.perIp.clear()
  if (state.perEmail.size > 10_000) state.perEmail.clear()
  const ipResult = check(state.perIp, input.ip, ipLimit)
  if (!ipResult.allowed) return ipResult
  const pairResult = check(state.perEmail, `${input.ip}:${emailHash}`, emailLimit)
  return pairResult
}

const state = createPasswordResetRateLimitState()
export const passwordResetRequestRateLimiter: RequestHandler = (req, res, next) => {
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
  const email = typeof body.email === 'string' ? body.email : ''
  const result = consumePasswordResetQuota(state, { ip: req.ip ?? 'unknown', email })
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds))
    res.status(429).json({ message: 'คำขอรีเซ็ตรหัสผ่านถี่เกินไป กรุณาลองใหม่ภายหลัง' })
    return
  }
  next()
}
