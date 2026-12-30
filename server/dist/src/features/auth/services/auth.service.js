import { avatarUrlOf } from "../../settings/users/middleware/avatar-upload.middleware.js";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import * as authRepository from "../repositories/auth.repository.js";
import { resolveCompanyContext } from "./company-context.service.js";
import { env } from "../../../config/env.js";
export const SESSION_COOKIE_NAME = "dms_session";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
export const BCRYPT_ROUNDS = 12;
const dummyPasswordHashPromise = bcrypt.hash(randomBytes(32).toString("hex"), BCRYPT_ROUNDS);
export class AuthenticationError extends Error {
    constructor() {
        super("Invalid email or password");
        this.name = "AuthenticationError";
    }
}
export function generateSessionToken() {
    return randomBytes(32).toString("base64url");
}
export function hashSessionToken(token) {
    return createHash("sha256").update(token).digest("hex");
}
export function createSessionExpiry() {
    return new Date(Date.now() + SESSION_DURATION_MS);
}
function buildAuthenticatedUser(user, context) {
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: avatarUrlOf(user.avatarPath),
        ...context,
    };
}
export async function createLineSession(input) {
    const user = await authRepository.findUserById(input.userId);
    if (!user || !user.passwordHash || !user.isActive || !user.roleIsActive) {
        throw new AuthenticationError();
    }
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + Math.max(1, env.line.sessionTtlMinutes) * 60 * 1000);
    const sessionId = await authRepository.createSession({
        userId: user.id,
        expectedPasswordHash: user.passwordHash,
        tokenHash,
        expiresAt,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
    });
    if (sessionId === null)
        throw new AuthenticationError();
    await authRepository.revokeOtherSessions(user.id, sessionId);
    const context = await resolveCompanyContext({
        userId: Number(user.id),
        legacyCompanyId: Number(user.companyId),
        legacyCompanyName: user.companyName,
        legacyCompanyLogoUrl: user.companyLogoUrl,
        legacyDepartmentId: user.departmentId === null ? null : Number(user.departmentId),
        legacyDepartmentName: user.departmentName,
        legacyRoleId: Number(user.roleId),
        legacyRoleName: user.roleName,
    }, { requestedCompanyId: Number(user.companyId), strict: false });
    return { token, expiresAt, user: buildAuthenticatedUser(user, context) };
}
export async function login(input) {
    const identifier = input.identifier.trim();
    const user = identifier.includes("@")
        ? await authRepository.findUserByEmail(identifier.toLowerCase())
        : await authRepository.findUserByPhone(phoneLookupDigits(identifier));
    const passwordHash = user?.passwordHash ?? (await dummyPasswordHashPromise);
    const passwordMatches = await bcrypt.compare(input.password, passwordHash);
    const canLogin = user !== null &&
        user.passwordHash !== null &&
        passwordMatches &&
        Boolean(user.isActive) &&
        Boolean(user.roleIsActive);
    if (!canLogin) {
        throw new AuthenticationError();
    }
    if (!user.passwordHash)
        throw new AuthenticationError();
    function phoneLookupDigits(phone) {
        const digits = phone.replace(/\D/g, "");
        const local = digits.startsWith("66") && digits.length === 11
            ? `0${digits.slice(2)}`
            : digits;
        const international = local.startsWith("0") ? `66${local.slice(1)}` : local;
        return [...new Set([digits, local, international])];
    }
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = createSessionExpiry();
    const sessionId = await authRepository.createSession({
        userId: user.id,
        expectedPasswordHash: user.passwordHash,
        tokenHash,
        expiresAt,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
    });
    if (sessionId === null)
        throw new AuthenticationError();
    const context = await resolveCompanyContext({
        userId: Number(user.id),
        legacyCompanyId: Number(user.companyId),
        legacyCompanyName: user.companyName,
        legacyCompanyLogoUrl: user.companyLogoUrl,
        legacyDepartmentId: user.departmentId === null ? null : Number(user.departmentId),
        legacyDepartmentName: user.departmentName,
        legacyRoleId: Number(user.roleId),
        legacyRoleName: user.roleName,
    }, { requestedCompanyId: Number(user.companyId), strict: false });
    return {
        token,
        expiresAt,
        user: {
            id: user.id,
            email: user.email,
            name: user.name,
            avatarUrl: avatarUrlOf(user.avatarPath),
            ...context,
        },
    };
}
export async function logout(sessionId) {
    await authRepository.revokeSession(sessionId);
}
export class InvalidCurrentPasswordError extends Error {
    constructor() {
        super("Current password is incorrect");
        this.name = "InvalidCurrentPasswordError";
    }
}
export async function updateOwnProfile(userId, firstName, lastName) {
    const name = `${firstName} ${lastName}`.trim();
    await authRepository.updateOwnName(userId, firstName, lastName, name);
    return name;
}
export async function changeOwnPassword(userId, sessionId, currentPassword, newPassword) {
    const currentHash = await authRepository.findPasswordHashByUserId(userId);
    const matches = await bcrypt.compare(currentPassword, currentHash ?? (await dummyPasswordHashPromise));
    if (!currentHash || !matches)
        throw new InvalidCurrentPasswordError();
    await authRepository.updateOwnPasswordHash(userId, await bcrypt.hash(newPassword, BCRYPT_ROUNDS));
    await authRepository.revokeOtherSessions(userId, sessionId);
}
//# sourceMappingURL=auth.service.js.map