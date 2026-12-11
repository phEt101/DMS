import { request } from '../../../../services/api'

export type UserRole = string
export type User = { id: number; email: string; name: string; firstName: string; lastName: string; companyId: number; company: string; companyLogoUrl: string | null; homeCompanyId?: number | null; homeCompany?: string | null; role: UserRole; department: string | null; phone: string | null; avatarUrl: string | null; employeeCode: string | null; employmentStartDate: string | null; appointedDate: string | null; sickLeaveDays: number | null; personalLeaveDays: number | null; vacationLeaveDays: number | null; otherLeaveDays: number | null; emailNotificationsEnabled: boolean | null; isActive: boolean | number; companyCount?: number; companyNames?: string | null; createdAt: string; updatedAt: string }
export type MembershipStatus = 'active' | 'suspended' | 'ended'
export type UserMembership = { id: number; companyId: number; company: string; status: MembershipStatus; departmentId: number | null; department: string | null; employeeCode: string | null; employmentStartDate: string | null; employmentEndDate: string | null; roleNames: string | null }
export type UserInput = { email: string; firstName: string; lastName: string; companyId: number; role: UserRole; department: string; phone: string; isActive: boolean; avatarUrl?: string | null; employeeCode?: string | null; employmentStartDate?: string | null; appointedDate?: string | null; sickLeaveDays?: number | null; personalLeaveDays?: number | null; vacationLeaveDays?: number | null; otherLeaveDays?: number | null; emailNotificationsEnabled?: boolean | null; password?: string }
type UserListResponse = { data: User[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
type UserListParams = { search?: string; status?: string; role?: string; companyId?: string; departmentId?: string; page?: number; limit?: number; includeSystemAdmins?: string }

export function listUsers({ search = '', status = 'all', role = 'all', companyId = 'all', departmentId = 'all', page = 1, limit = 10, includeSystemAdmins = '0' }: UserListParams = {}) {
  const query = new URLSearchParams({ search, status, role, companyId, departmentId, page: String(page), limit: String(limit), includeSystemAdmins })
  return request(`/users?${query}`) as Promise<UserListResponse>
}

export type EmployeeRoleOption = { id: number; name: string; isActive: boolean | number }
export function listEmployeeRoles() {
  return request('/users/employee-roles') as Promise<{ data: EmployeeRoleOption[] }>
}

export function createUser(input: UserInput) {
  return request('/users', { method: 'POST', body: JSON.stringify(input) }) as Promise<{ data: User }>
}

export function findAvailableUsers(search: string) {
  const query = new URLSearchParams({ search })
  return request(`/users/directory?${query}`) as Promise<{ data: Array<{ id: number; name: string; email: string }> }>
}

export type SystemAdminDirectoryUser = { id: number; name: string; email: string; isSystemAdmin: boolean };

export function listSystemAdminDirectory(search = '') {
  const query = new URLSearchParams({ search });
  return request(`/users/system-admins?${query}`) as Promise<{ data: SystemAdminDirectoryUser[] }>;
}

export function setSystemAdmin(id: number, isSystemAdmin: boolean) {
  return request(`/users/system-admins/${id}`, { method: 'PUT', body: JSON.stringify({ isSystemAdmin }) }) as Promise<{ data: { id: number; isSystemAdmin: boolean } }>;
}

export function addUserMembership(id: number, input: {
  role: string; departmentId?: number | null; employeeCode?: string | null;
  employmentStartDate?: string | null;
}) {
  return request(`/users/${id}/memberships`, { method: 'POST', body: JSON.stringify(input) }) as Promise<{ data: { id: number } }>
}

export function listUserMemberships(id: number) {
  return request(`/users/${id}/memberships`) as Promise<{ data: UserMembership[] }>
}

export function updateUserMembership(userId: number, membershipId: number, input: { status: MembershipStatus }) {
  return request(`/users/${userId}/memberships/${membershipId}`, { method: 'PATCH', body: JSON.stringify(input) }) as Promise<{ data: { id: number; updated: boolean } }>
}

export function updateUser(id: number, input: Partial<UserInput>) {
  return request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(input) }) as Promise<{ data: User }>
}

export function deleteUser(id: number) {
  return request(`/users/${id}`, { method: 'DELETE' }) as Promise<null>
}

export function uploadUserAvatar(id: number, file: File) {
  const form = new FormData()
  form.set('avatar', file)
  return request(`/users/${id}/avatar`, { method: 'POST', body: form }) as Promise<{ data: { avatarUrl: string } }>
}

export function deleteUserAvatar(id: number) {
  return request(`/users/${id}/avatar`, { method: 'DELETE' }) as Promise<null>
}
