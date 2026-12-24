import assert from 'node:assert/strict';
import test from 'node:test';
import { lockAndConsumeEmailApprovalToken, stageMatchesRequest, tokenScopeMatches, tokenStateIsUsable, } from './email-approval.service.js';
const baseToken = {
    stage: 'manager', action: 'approve', expiresAt: new Date(Date.now() + 60_000), usedAt: null, revokedAt: null,
};
test('email approval token rejects expiry, reuse, revocation, and stale workflow stage', () => {
    assert.equal(tokenStateIsUsable(baseToken), true);
    assert.equal(tokenStateIsUsable({ ...baseToken, expiresAt: new Date(Date.now() - 1) }), false);
    assert.equal(tokenStateIsUsable({ ...baseToken, usedAt: new Date() }), false);
    assert.equal(tokenStateIsUsable({ ...baseToken, revokedAt: new Date() }), false);
    assert.equal(stageMatchesRequest('manager', 'pending_mgr'), true);
    assert.equal(stageMatchesRequest('manager', 'cancelled'), false);
    assert.equal(stageMatchesRequest('executive', 'pending_mgr'), false);
});
test('email approval token is scoped to request, approver, stage, and action', () => {
    const scope = { request_id: 4, approver_user_id: 9, stage: 'manager', action: 'approve' };
    assert.equal(tokenScopeMatches(scope, { requestId: 4, approverUserId: 9, stage: 'manager', action: 'approve' }), true);
    assert.equal(tokenScopeMatches(scope, { requestId: 4, approverUserId: 10, stage: 'manager', action: 'approve' }), false);
    assert.equal(tokenScopeMatches(scope, { requestId: 4, approverUserId: 9, stage: 'hr', action: 'approve' }), false);
    assert.equal(tokenScopeMatches(scope, { requestId: 4, approverUserId: 9, stage: 'manager', action: 'reject' }), false);
});
test('simultaneous attempts can consume a one-time token only once', async () => {
    let used = false;
    let locked = false;
    const waiters = [];
    const release = () => {
        locked = false;
        waiters.shift()?.();
    };
    const makeConnection = () => {
        let ownsLock = false;
        const connection = {
            beginTransaction: async () => { },
            query: async () => {
                if (locked)
                    await new Promise((resolve) => waiters.push(resolve));
                locked = true;
                ownsLock = true;
                return [[{
                            id: 1, request_id: 4, approver_user_id: 9, stage: 'manager', action: 'approve',
                            expiresAt: new Date(Date.now() + 60_000), usedAt: used ? new Date() : null, revokedAt: null,
                        }]];
            },
            execute: async () => {
                if (used)
                    return [{ affectedRows: 0 }];
                used = true;
                return [{ affectedRows: 1 }];
            },
            commit: async () => { if (ownsLock)
                release(); },
            rollback: async () => { if (ownsLock)
                release(); },
            release: () => { },
        };
        return connection;
    };
    const attempt = async () => {
        const conn = makeConnection();
        await conn.beginTransaction();
        try {
            await lockAndConsumeEmailApprovalToken(conn, {
                tokenHash: 'a'.repeat(64), requestId: 4, approverUserId: 9, stage: 'manager', action: 'approve',
            });
            await conn.commit();
            return 'consumed';
        }
        catch {
            await conn.rollback();
            return 'rejected';
        }
    };
    const results = await Promise.all([attempt(), attempt()]);
    assert.equal(results.filter((result) => result === 'consumed').length, 1);
    assert.equal(results.filter((result) => result === 'rejected').length, 1);
});
//# sourceMappingURL=email-approval.test.js.map