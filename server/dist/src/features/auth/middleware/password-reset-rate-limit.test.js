import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consumePasswordResetQuota, createPasswordResetRateLimitState } from './password-reset-rate-limit.middleware.js';
test('limits repeated requests per IP and hashed email, then releases the quota', () => {
    const state = createPasswordResetRateLimitState();
    const input = { ip: '127.0.0.1', email: 'person@boswell.co.th', now: 1000, perIpLimit: 3, perEmailLimit: 2, windowMs: 1000 };
    assert.equal(consumePasswordResetQuota(state, input).allowed, true);
    assert.equal(consumePasswordResetQuota(state, input).allowed, true);
    assert.equal(consumePasswordResetQuota(state, input).allowed, false);
    assert.equal(([...state.perEmail.keys()][0] ?? '').includes('person@boswell.co.th'), false);
    assert.equal(consumePasswordResetQuota(state, { ...input, now: 2500 }).allowed, true);
});
//# sourceMappingURL=password-reset-rate-limit.test.js.map