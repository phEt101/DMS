export type RequestApprovalAction = 'approve' | 'reject'
export type PendingRequestStatus = 'pending_mgr' | 'pending_exec' | 'pending_hr'
export type RequestApprovalResultStatus = PendingRequestStatus | 'approved' | 'rejected'
export type ApprovalStage = 'manager' | 'executive' | 'hr'

export function nextRequestStatus(input: {
  action: RequestApprovalAction
  currentStatus: PendingRequestStatus
  recordAtCurrentStage: boolean
  requiresHr: boolean
  requiresExecutive: boolean
}): RequestApprovalResultStatus {
  if (input.action === 'reject') return 'rejected'
  if (input.recordAtCurrentStage) return 'approved'
  if (input.currentStatus === 'pending_mgr' && input.requiresExecutive) return 'pending_exec'
  if (input.currentStatus !== 'pending_hr' && input.requiresHr) return 'pending_hr'
  return 'approved'
}

export interface ApprovalActor {
  userId: number
  roleName: string
  isHrMember: boolean
  /** manager role whose department matches the request's department */
  managesRequestDepartment: boolean
}

export interface ApprovalTarget {
  managerUserId: number | null
  /** HR members other than the submitter; when none exist, admin/executive may act at HR */
  hasOtherHrApprovers: boolean
}

/** Single source of truth for "may this actor act at this approval stage". Used by web and email approval. */
export function canActAtStage(stage: ApprovalStage, actor: ApprovalActor, target: ApprovalTarget): boolean {
  if (stage === 'manager') {
    return Number(target.managerUserId) === Number(actor.userId) || actor.managesRequestDepartment
  }
  if (stage === 'executive') {
    return actor.roleName === 'executive' || actor.roleName === 'admin'
  }
  if (actor.isHrMember) return true
  return !target.hasOtherHrApprovers && (actor.roleName === 'admin' || actor.roleName === 'executive')
}
