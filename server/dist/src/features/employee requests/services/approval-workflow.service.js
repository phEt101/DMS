export function nextRequestStatus(input) {
    if (input.action === 'reject')
        return 'rejected';
    if (input.recordAtCurrentStage)
        return 'approved';
    if (input.currentStatus === 'pending_mgr' && input.requiresExecutive)
        return 'pending_exec';
    if (input.currentStatus !== 'pending_hr' && input.requiresHr)
        return 'pending_hr';
    return 'approved';
}
/** Single source of truth for "may this actor act at this approval stage". Used by web and email approval. */
export function canActAtStage(stage, actor, target) {
    if (stage === 'manager') {
        return Number(target.managerUserId) === Number(actor.userId) || actor.managesRequestDepartment;
    }
    if (stage === 'executive') {
        return actor.roleName === 'executive' || actor.roleName === 'admin';
    }
    if (actor.isHrMember)
        return true;
    return !target.hasOtherHrApprovers && (actor.roleName === 'admin' || actor.roleName === 'executive');
}
//# sourceMappingURL=approval-workflow.service.js.map