import assert from 'node:assert/strict';
import test from 'node:test';
import { nextRequestStatus } from '../employee requests/services/approval-workflow.service.js';
test('approval action advances through the configured approval workflow', () => {
    assert.equal(nextRequestStatus({
        action: 'approve', currentStatus: 'pending_mgr', recordAtCurrentStage: false,
        requiresHr: true, requiresExecutive: true,
    }), 'pending_exec');
    assert.equal(nextRequestStatus({
        action: 'approve', currentStatus: 'pending_exec', recordAtCurrentStage: false,
        requiresHr: true, requiresExecutive: true,
    }), 'pending_hr');
    assert.equal(nextRequestStatus({
        action: 'approve', currentStatus: 'pending_hr', recordAtCurrentStage: true,
        requiresHr: true, requiresExecutive: false,
    }), 'approved');
});
test('reject action ends the request in rejected status from any approval stage', () => {
    for (const currentStatus of ['pending_mgr', 'pending_exec', 'pending_hr']) {
        assert.equal(nextRequestStatus({
            action: 'reject', currentStatus, recordAtCurrentStage: false,
            requiresHr: true, requiresExecutive: true,
        }), 'rejected');
    }
});
//# sourceMappingURL=approval-workflow.test.js.map