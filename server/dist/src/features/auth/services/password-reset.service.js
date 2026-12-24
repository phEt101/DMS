import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../../../config/env.js';
import { isInternalEmail, sendPasswordResetEmail, sendPasswordResetSuccessEmail } from '../../email/email.service.js';
import * as authRepository from '../repositories/auth.repository.js';
import { BCRYPT_ROUNDS } from './auth.service.js';
export const PASSWORD_RESET_REQUEST_MESSAGE = 'If an active Boswell DMS account matches that email, reset instructions will be sent.';
export const PASSWORD_RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export function createPasswordResetToken() {
    return randomBytes(32).toString('base64url');
}
export function hashPasswordResetToken(token) {
    return createHash('sha256').update(token).digest('hex');
}
export function isPasswordResetTokenUsable(input, now = Date.now()) {
    const expiry = input.expiresAt instanceof Date ? input.expiresAt.getTime() : new Date(input.expiresAt).getTime();
    return Number.isFinite(expiry) && expiry > now && input.usedAt === null && input.revokedAt === null;
}
export function validatePasswordPair(password, confirmation) {
    if (password !== confirmation)
        return 'mismatch';
    if (password.length < 8)
        return 'too_short';
    if (password.length > 255)
        return 'too_long';
    return null;
}
const defaultDependencies = {
    repository: authRepository,
    mailer: { sendReset: sendPasswordResetEmail, sendSuccess: sendPasswordResetSuccessEmail },
    makeResetUrl: (token) => {
        const url = new URL(env.appUrl);
        url.hash = `password-reset/${token}`;
        return url.toString();
    },
    logEmailFailure: (error) => {
        const code = error instanceof Error ? error.name : 'UnknownError';
        console.error(`Password reset email delivery failed (${code})`);
    },
};
export async function requestPasswordReset(email, dependencies = defaultDependencies) {
    const normalizedEmail = email.trim().toLowerCase();
    if (!isInternalEmail(normalizedEmail))
        return;
    const target = await dependencies.repository.findActivePasswordResetTarget(normalizedEmail);
    if (!target)
        return;
    const token = createPasswordResetToken();
    const tokenHash = hashPasswordResetToken(token);
    if (!(await dependencies.repository.createPasswordResetToken(target.id, tokenHash)))
        return;
    try {
        await dependencies.mailer.sendReset(target.email, dependencies.makeResetUrl(token));
    }
    catch (error) {
        try {
            await dependencies.repository.revokePasswordResetToken(tokenHash);
        }
        catch { /* keep the public response generic */ }
        dependencies.logEmailFailure(error);
    }
}
export async function previewPasswordReset(token, dependencies = defaultDependencies) {
    if (!PASSWORD_RESET_TOKEN_PATTERN.test(token))
        return false;
    const row = await dependencies.repository.findValidPasswordResetToken(hashPasswordResetToken(token));
    return Boolean(row && row.isActive && isPasswordResetTokenUsable(row));
}
export async function completePasswordReset(input, dependencies = defaultDependencies) {
    const validationError = validatePasswordPair(input.password, input.confirmation);
    if (validationError)
        return { completed: false, validationError };
    if (!PASSWORD_RESET_TOKEN_PATTERN.test(input.token))
        return { completed: false, validationError: null };
    const tokenHash = hashPasswordResetToken(input.token);
    const preflight = await dependencies.repository.findValidPasswordResetToken(tokenHash);
    if (!preflight || !preflight.isActive || !isPasswordResetTokenUsable(preflight)) {
        return { completed: false, validationError: null };
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const result = await dependencies.repository.completePasswordReset(tokenHash, passwordHash);
    if (!result)
        return { completed: false, validationError: null };
    try {
        await dependencies.mailer.sendSuccess(result.email);
    }
    catch (error) {
        dependencies.logEmailFailure(error);
    }
    return { completed: true, validationError: null };
}
//# sourceMappingURL=password-reset.service.js.map