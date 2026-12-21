export type CarBookingTripStatus = 'new' | 'pre' | 'using' | 'rsub' | 'done'
export type CarBookingProjectStatus = 'waiting_team' | 'active' | 'cancelled'

export type CarBookingEmployee = {
  id: number
  name: string
  employeeCode: string | null
  department: string | null
}

export type CarBookingCrewMember = {
  userId: number
  name: string
  employeeCode: string | null
  department: string | null
}

export type CarBookingProjectVehicle = {
  id: number
  vehicleId: number
  licensePlate: string
  status: CarBookingTripStatus
  crew: CarBookingCrewMember[]
  destination: string | null
  preFilledBy: number | null
  preFilledByName: string | null
  preFilledAt: string | null
  preOdometer: number | null
  preFuel: number | null
  preCheck: [string, string, string, string]
  preCheckedBy: number | null
  preCheckedByName: string | null
  preCheckedAt: string | null
  preCheckedSignatureId: number | null
  returnFilledBy: number | null
  returnFilledByName: string | null
  returnFilledAt: string | null
  returnOdometer: number | null
  returnFuel: number | null
  returnRefuelCost: number | null
  returnCheck: [string, string, string, string]
  returnCheckedBy: number | null
  returnCheckedByName: string | null
  returnCheckedAt: string | null
  returnCheckedSignatureId: number | null
}

export type CarBookingProject = {
  id: number
  name: string
  soNumber: string | null
  startDate: string
  endDate: string
  status: CarBookingProjectStatus
  openerUserId: number
  openerName: string
  responsibleUserId: number
  responsibleName: string
  cancelledAt: string | null
  vehicles: CarBookingProjectVehicle[]
}

export type CarBookingReservation = {
  projectVehicleId: number
  projectId: number
  projectName: string
  soNumber: string | null
  projectStatus: 'waiting_team' | 'active'
  responsibleName: string
  vehicleId: number
  licensePlate: string
  startDate: string
  endDate: string
  effectiveEnd: string
}

export type CarBookingVehicle = {
  id: number
  licensePlate: string
  vehicleType: string
  isActive: boolean
}

export type CarBookingVehicleStatus = CarBookingVehicle & {
  today: { projectId: number; projectName: string; until: string } | null
  next: { projectId: number; projectName: string; startDate: string; endDate: string } | null
}

export type CarBookingCalendarData = {
  vehicles: CarBookingVehicle[]
  reservations: CarBookingReservation[]
}

export type CarBookingBadges = {
  pendingHr: number
  myTodo: number
}

export type CarBookingProjectInput = {
  name: string
  soNumber: string | null
  startDate: string
  endDate: string
  vehicleIds: number[]
  responsibleUserId: number
}

export type CarBookingCrewAssignment = {
  projectVehicleId: number
  userIds: number[]
}

export type CarBookingPreTripInput = {
  destination: string
  odometer: number
  fuel: number
  checks: [string, string, string, string]
}

export type CarBookingReturnTripInput = {
  odometer: number
  fuel: number
  refuelCost: number | null
  checks: [string, string, string, string]
}
