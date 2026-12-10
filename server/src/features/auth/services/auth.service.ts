import { avatarUrlOf } from "../../settings/users/middleware/avatar-upload.middleware.js";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import * as authRepository from "../repositories/auth.repository.js";

export const SESSION_COOKIE_NAME = "dms_session";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

const BCRYPT_ROUNDS = 12;

const dummyPasswordHashPromise = bcrypt.hash(
  randomBytes(32).toString("hex"),
  BCRYPT_ROUNDS,
);

export interface LoginInput {
  identifier: string;
  password: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuthenticatedUser {
  id: number;
  email: string;
  name: string;
  isSystemAdmin: boolean;
  companyUserId: number | null;
  companyContextType: 'membership' | 'assignment' | 'system';
  availableCompanies: Array<{ id: number; name: string; logoUrl: string | null }>;
  avatarUrl: string | null;
  company: { id: number; name: string; logoUrl: string | null };
  department: string | null;
  departmentModules: string[];
  enabledCompanyModules: string[];
  role: {
    id: number;
    name: string;
  };
  permissions: Array<{
    id: number;
    name: string;
    module: string;
    moduleIconName: string | null;
    moduleSortOrder: number;
  }>;
}

export interface LoginResult {
  token: string;
  expiresAt: Date;
  user: AuthenticatedUser;
}

export class AuthenticationError extends Error {
  constructor() {
    super("Invalid email or password");
    this.name = "AuthenticationError";
  }
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessionExpiry(): Date {
  return new Date(Date.now() + SESSION_DURATION_MS);
}

export async function login(input: LoginInput): Promise<LoginResult> {
  const identifier = input.identifier.trim();
  const user = identifier.includes("@")
    ? await authRepository.findUserByEmail(identifier.toLowerCase())
    : await authRepository.findUserByPhone(phoneLookupDigits(identifier));

  const passwordHash = user?.passwordHash ?? (await dummyPasswordHashPromise);

  const passwordMatches = await bcrypt.compare(input.password, passwordHash);
  const canLogin =
    user !== null &&
    user.passwordHash !== null &&
    passwordMatches &&
    Boolean(user.isActive) &&
    Boolean(user.roleIsActive);

  if (!canLogin) {
    throw new AuthenticationError();
  }

  function phoneLookupDigits(phone: string): string[] {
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

  await authRepository.createSession({
    userId: user.id,
    tokenHash,
    expiresAt,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  });

  const isSystemAdmin = await authRepository.isSystemAdmin(user.id);
  const memberships = await authRepository.findCompanyMemberships(user.id);
  const assignments = await authRepository.findAssignedCompanies(user.id);
  const currentMembership = memberships.find((item) => Number(item.companyId) === Number(user.companyId)) ?? null;
  const permissions = currentMembership
    ? await authRepository.findCompanyPermissions(Number(currentMembership.companyUserId))
    : await authRepository.findEffectivePermissionsByUserId(user.roleId, user.id);
  const departmentModules = currentMembership
    ? await authRepository.findCompanyModuleNames(Number(currentMembership.companyUserId), currentMembership.departmentId)
    : await authRepository.findEffectiveModuleNames(user.departmentId, user.id);
  const enabledCompanyModules = await authRepository.findEnabledCompanyModuleNames(Number(currentMembership?.companyId ?? user.companyId));
  const availableCompanies = isSystemAdmin
    ? await authRepository.findAllActiveCompanies()
    : [
      ...memberships.map((company) => ({ id: Number(company.companyId), name: company.companyName, logoUrl: company.companyLogoUrl })),
      ...assignments
        .filter((assigned) => !memberships.some((membership) => Number(membership.companyId) === Number(assigned.id)))
        .map((company) => ({ id: Number(company.id), name: company.name, logoUrl: company.logoUrl })),
    ];

  return {
    token,
    expiresAt,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      isSystemAdmin,
      companyUserId: currentMembership ? Number(currentMembership.companyUserId) : null,
      companyContextType: isSystemAdmin ? 'system' : 'membership',
      availableCompanies,
      avatarUrl: avatarUrlOf(user.avatarPath),
      company: currentMembership
        ? { id: Number(currentMembership.companyId), name: currentMembership.companyName, logoUrl: currentMembership.companyLogoUrl }
        : { id: user.companyId, name: user.companyName, logoUrl: user.companyLogoUrl },
      department: currentMembership?.departmentName ?? user.departmentName,
      departmentModules,
      enabledCompanyModules,
      role: {
        id: currentMembership?.roleIds ? Number(currentMembership.roleIds.split(',')[0]) : user.roleId,
        name: currentMembership?.roleNames?.split(',')[0] ?? user.roleName,
      },
      permissions,
    },
  };
}

export async function logout(sessionId: number): Promise<void> {
  await authRepository.revokeSession(sessionId);
}

export class InvalidCurrentPasswordError extends Error {
  constructor() {
    super("Current password is incorrect");
    this.name = "InvalidCurrentPasswordError";
  }
}

export async function updateOwnProfile(userId: number, firstName: string, lastName: string): Promise<string> {
  const name = `${firstName} ${lastName}`.trim();
  await authRepository.updateOwnName(userId, firstName, lastName, name);
  return name;
}

export async function changeOwnPassword(
  userId: number,
  sessionId: number,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const currentHash = await authRepository.findPasswordHashByUserId(userId);
  const matches = await bcrypt.compare(currentPassword, currentHash ?? (await dummyPasswordHashPromise));
  if (!currentHash || !matches) throw new InvalidCurrentPasswordError();

  await authRepository.updateOwnPasswordHash(userId, await bcrypt.hash(newPassword, BCRYPT_ROUNDS));
  await authRepository.revokeOtherSessions(userId, sessionId);
}

// ⚠️ ใช้เพื่อการทดสอบเท่านั้น (หน้ารีเซ็ทรหัสผ่านไม่ตรวจสอบตัวตน) — ต้องลบก่อนขึ้น production
export async function resetPasswordByEmail(input: {
  email: string;
  newPassword: string;
}): Promise<{ userId: number } | null> {
  const user = await authRepository.findUserByEmail(input.email.trim().toLowerCase());
  if (!user) return null;
  await authRepository.updateOwnPasswordHash(user.id, await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS));
  // เปลี่ยนรหัสผ่านแล้วบังคับ logout ทุกเครื่องของ user นี้ ให้ล็อกอินใหม่ด้วยรหัสใหม่
  await authRepository.revokeAllSessions(user.id);
  return { userId: user.id };
}
//-------------------------------
