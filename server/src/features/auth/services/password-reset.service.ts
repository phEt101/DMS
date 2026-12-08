import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { env } from '../../../config/env.js'
import { isInternalEmail, sendPasswordResetEmail, sendPasswordResetSuccessEmail } from '../../email/email.service.js'
import * as authRepository from '../repositories/auth.repository.js'
import { BCRYPT_ROUNDS } from './auth.service.js'

export const PASSWORD_RESET_REQUEST_MESSAGE = 'If an active Boswell DMS account matches that email, reset instructions will be sent.'
export const PASSWORD_RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export function createPasswordResetToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashPasswordResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isPasswordResetTokenUsable(input: {
  expiresAt: Date | string; usedAt: Date | string | null; revokedAt: Date | string | null
}, now = Date.now()): boolean {
  const expiry = input.expiresAt instanceof Date ? input.expiresAt.getTime() : new Date(input.expiresAt).getTime()
  return Number.isFinite(expiry) && expiry > now && input.usedAt === null && input.revokedAt === null
}

export function validatePasswordPair(password: string, confirmation: string): 'mismatch' | 'too_short' | 'too_long' | null {
  if (password !== confirmation) return 'mismatch'
  if (password.length < 8) return 'too_short'
  if (password.length > 255) return 'too_long'
  return null
}

export interface PasswordResetRepository {
  findActivePasswordResetTarget(email: string): Promise<{ id: number; email: string } | null>
  createPasswordResetToken(userId: number, tokenHash: string): Promise<boolean>
  findValidPasswordResetToken(tokenHash: string): Promise<{ userId: number; email: string; expiresAt: Date; usedAt: Date | null; revokedAt: Date | null; isActive: boolean } | null>
  revokePasswordResetToken(tokenHash: string): Promise<void>
  completePasswordReset(tokenHash: string, passwordHash: string): Promise<{ userId: number; email: string } | null>
}

export interface PasswordResetMailer {
  sendReset(email: string, resetUrl: string): Promise<void>
  sendSuccess(email: string): Promise<void>
}

export type PasswordResetDependencies = {
  repository: PasswordResetRepository
  mailer: PasswordResetMailer
  makeResetUrl: (token: string) => string
  logEmailFailure: (error: unknown) => void
}

const defaultDependencies: PasswordResetDependencies = {
  repository: authRepository,
  mailer: { sendReset: sendPasswordResetEmail, sendSuccess: sendPasswordResetSuccessEmail },
  makeResetUrl: (token) => {
    const url = new URL(env.appUrl)
    url.hash = `password-reset/${token}`
    return url.toString()
  },
  logEmailFailure: (error) => {
    const code = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Password reset email delivery failed (${code})`)
  },
}

export async function requestPasswordReset(
  email: string,
  dependencies: PasswordResetDependencies = defaultDependencies,
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase()
  if (!isInternalEmail(normalizedEmail)) return
  const target = await dependencies.repository.findActivePasswordResetTarget(normalizedEmail)
  if (!target) return

  const token = createPasswordResetToken()
  const tokenHash = hashPasswordResetToken(token)
  if (!(await dependencies.repository.createPasswordResetToken(target.id, tokenHash))) return
  try {
    await dependencies.mailer.sendReset(target.email, dependencies.makeResetUrl(token))
  } catch (error) {
    try { await dependencies.repository.revokePasswordResetToken(tokenHash) } catch { /* keep the public response generic */ }
    dependencies.logEmailFailure(error)
  }
}

export async function previewPasswordReset(
  token: string,
  dependencies: PasswordResetDependencies = defaultDependencies,
): Promise<boolean> {
  if (!PASSWORD_RESET_TOKEN_PATTERN.test(token)) return false
  const row = await dependencies.repository.findValidPasswordResetToken(hashPasswordResetToken(token))
  return Boolean(row && row.isActive && isPasswordResetTokenUsable(row))
}

export async function completePasswordReset(
  input: { token: string; password: string; confirmation: string },
  dependencies: PasswordResetDependencies = defaultDependencies,
): Promise<{ completed: boolean; validationError: ReturnType<typeof validatePasswordPair> }> {
  const validationError = validatePasswordPair(input.password, input.confirmation)
  if (validationError) return { completed: false, validationError }
  if (!PASSWORD_RESET_TOKEN_PATTERN.test(input.token)) return { completed: false, validationError: null }
  const tokenHash = hashPasswordResetToken(input.token)
  const preflight = await dependencies.repository.findValidPasswordResetToken(tokenHash)
  if (!preflight || !preflight.isActive || !isPasswordResetTokenUsable(preflight)) {
    return { completed: false, validationError: null }
  }
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS)
  const result = await dependencies.repository.completePasswordReset(tokenHash, passwordHash)
  if (!result) return { completed: false, validationError: null }
  try {
    await dependencies.mailer.sendSuccess(result.email)
  } catch (error) {
    dependencies.logEmailFailure(error)
  }
  return { completed: true, validationError: null }
}
