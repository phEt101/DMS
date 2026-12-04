export type RequestApprovalAction = 'approve' | 'reject'
export type PendingRequestStatus = 'pending_mgr' | 'pending_exec' | 'pending_hr'
export type RequestApprovalResultStatus = PendingRequestStatus | 'approved' | 'rejected'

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
