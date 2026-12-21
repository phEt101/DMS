import { apiUrlWithManagementCompany, request } from '../../../services/api'
import type {
  CarBookingBadges,
  CarBookingCalendarData,
  CarBookingCrewAssignment,
  CarBookingEmployee,
  CarBookingPreTripInput,
  CarBookingProject,
  CarBookingProjectInput,
  CarBookingReturnTripInput,
  CarBookingVehicle,
  CarBookingVehicleStatus,
} from '../types'

const BASE = '/car-bookings'
export const carBookingChangedEvent = 'dms:car-booking-changed'

function notifyChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(carBookingChangedEvent))
}

async function getData<T>(path: string): Promise<T> {
  const payload = await request(`${BASE}${path}`)
  return payload?.data as T
}

async function mutateData<T>(path: string, method: 'POST' | 'PUT' | 'PATCH', body?: unknown): Promise<T> {
  const payload = await request(`${BASE}${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  notifyChanged()
  return payload?.data as T
}

export function fetchEmployees(): Promise<CarBookingEmployee[]> {
  return getData<CarBookingEmployee[]>('/employees')
}

export function fetchProjects(): Promise<CarBookingProject[]> {
  return getData<CarBookingProject[]>('/projects')
}

export function createProject(input: CarBookingProjectInput): Promise<{ id: number }> {
  return mutateData<{ id: number }>('/projects', 'POST', input)
}

export function updateProject(projectId: number, input: CarBookingProjectInput): Promise<{ id: number }> {
  return mutateData<{ id: number }>(`/projects/${projectId}`, 'PUT', input)
}

export function cancelProject(projectId: number): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/cancel`, 'POST')
}

export function updateCrew(projectId: number, assignments: CarBookingCrewAssignment[]): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/crew`, 'PUT', { assignments })
}

export function savePreTrip(projectId: number, projectVehicleId: number, input: CarBookingPreTripInput): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/vehicles/${projectVehicleId}/pre`, 'POST', input)
}

export function saveReturnTrip(projectId: number, projectVehicleId: number, input: CarBookingReturnTripInput): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/vehicles/${projectVehicleId}/return`, 'POST', input)
}

export function hrApprovePre(projectId: number, projectVehicleId: number): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/vehicles/${projectVehicleId}/hr/approve-pre`, 'POST')
}

export function hrApproveReturn(projectId: number, projectVehicleId: number): Promise<{ id: number; status: string }> {
  return mutateData<{ id: number; status: string }>(`/projects/${projectId}/vehicles/${projectVehicleId}/hr/approve-return`, 'POST')
}

export function hrSendBack(projectId: number, projectVehicleId: number): Promise<{ id: number }> {
  return mutateData<{ id: number }>(`/projects/${projectId}/vehicles/${projectVehicleId}/hr/send-back`, 'POST')
}

export function fetchVehicles(): Promise<CarBookingVehicleStatus[]> {
  return getData<CarBookingVehicleStatus[]>('/vehicles')
}

export function addVehicle(licensePlate: string, vehicleType = 'รถยนต์'): Promise<CarBookingVehicle> {
  return mutateData<CarBookingVehicle>('/vehicles', 'POST', { licensePlate, vehicleType })
}

export function setVehicleActive(vehicleId: number, isActive: boolean): Promise<{ id: number; isActive: boolean }> {
  return mutateData<{ id: number; isActive: boolean }>(`/vehicles/${vehicleId}`, 'PATCH', { isActive })
}

export async function deleteVehicle(vehicleId: number): Promise<{ id: number }> {
  const payload = await request(`${BASE}/vehicles/${vehicleId}`, { method: 'DELETE' })
  notifyChanged()
  return payload?.data as { id: number }
}

export function fetchCalendar(): Promise<CarBookingCalendarData> {
  return getData<CarBookingCalendarData>('/calendar')
}

export function fetchBadges(): Promise<CarBookingBadges> {
  return getData<CarBookingBadges>('/badges')
}

export function signatureUrl(signatureId: number): string {
  return apiUrlWithManagementCompany(`${BASE}/signatures/${signatureId}`)
}
