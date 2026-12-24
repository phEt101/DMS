import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { PASSWORD_RESET_REQUEST_MESSAGE, completePasswordReset, isPasswordResetTokenUsable, previewPasswordReset, requestPasswordReset, validatePasswordPair, } from './password-reset.service.js';
function fixture(overrides = {}) {
    const now = new Date();
    let issuedToken = '';
    let storedHash = '';
    let used = false;
    let active = true;
    let sessionsRevoked = false;
    let sentUrl = '';
    let resetEmails = 0;
    let successEmails = 0;
    let savedPasswordHash = '';
    const repository = {
        findActivePasswordResetTarget: async (email) => active && email === 'person@boswell.co.th' ? { id: 7, email } : null,
        createPasswordResetToken: async (_userId, hash) => { storedHash = hash; return true; },
        findValidPasswordResetToken: async (hash) => hash === storedHash && !used && active
            ? { userId: 7, email: 'person@boswell.co.th', expiresAt: new Date(now.getTime() + 60_000), usedAt: null, revokedAt: null, isActive: active }
            : null,
        revokePasswordResetToken: async (hash) => { if (hash === storedHash)
            used = true; },
        completePasswordReset: async (hash, passwordHash) => {
            if (hash !== storedHash || used || !active)
                return null;
            used = true;
            sessionsRevoked = true;
            savedPasswordHash = passwordHash;
            return { userId: 7, email: 'person@boswell.co.th' };
        },
        ...overrides,
    };
    const dependencies = {
        repository,
        mailer: {
            sendReset: async (_email, url) => { sentUrl = url; issuedToken = url.split('/').at(-1) ?? ''; resetEmails += 1; },
            sendSuccess: async () => { successEmails += 1; },
        },
        makeResetUrl: (raw) => `https://dms.example/#password-reset/${raw}`,
        logEmailFailure: () => assert.fail('unexpected mail failure'),
    };
    return {
        dependencies,
        get token() { return issuedToken; },
        get storedHash() { return storedHash; },
        get active() { return active; },
        set active(value) { active = value; },
        get used() { return used; },
        get sessionsRevoked() { return sessionsRevoked; },
        get sentUrl() { return sentUrl; },
        get resetEmails() { return resetEmails; },
        get successEmails() { return successEmails; },
        get savedPasswordHash() { return savedPasswordHash; },
        set used(value) { used = value; },
    };
}
test('creates an unpredictable 256-bit token and stores only its SHA-256 hash', async () => {
    const state = fixture();
    assert.equal(state.storedHash, '');
    await requestPasswordReset('person@boswell.co.th', state.dependencies);
    assert.equal(Buffer.from(state.token, 'base64url').length, 32);
    assert.equal(state.storedHash, createHash('sha256').update(state.token).digest('hex'));
    assert.notEqual(state.storedHash, state.token);
    assert.match(state.sentUrl, new RegExp(state.token));
    assert.equal(state.resetEmails, 1);
    assert.equal(PASSWORD_RESET_REQUEST_MESSAGE, 'If an active Boswell DMS account matches that email, reset instructions will be sent.');
});
test('does not issue reset links to unknown, inactive, or external accounts', async () => {
    const inactive = fixture();
    inactive.active = false;
    await requestPasswordReset('person@boswell.co.th', inactive.dependencies);
    await requestPasswordReset('unknown@boswell.co.th', inactive.dependencies);
    await requestPasswordReset('person@example.com', inactive.dependencies);
    assert.equal(inactive.resetEmails, 0);
    assert.equal(inactive.storedHash, '');
});
test('preview does not consume a valid token and rejects used, revoked, and expired tokens', async () => {
    const state = fixture();
    await requestPasswordReset('person@boswell.co.th', state.dependencies);
    assert.equal(await previewPasswordReset(state.token, state.dependencies), true);
    assert.equal(state.used, false);
    state.used = true;
    assert.equal(await previewPasswordReset(state.token, state.dependencies), false);
    assert.equal(isPasswordResetTokenUsable({ expiresAt: new Date(Date.now() - 1), usedAt: null, revokedAt: null }), false);
    assert.equal(isPasswordResetTokenUsable({ expiresAt: new Date(Date.now() + 1000), usedAt: null, revokedAt: new Date() }), false);
});
test('preview rejects a token row that is expired or belongs to an inactive account', async () => {
    const expired = fixture({ findValidPasswordResetToken: async () => ({
            userId: 7, email: 'person@boswell.co.th', expiresAt: new Date(Date.now() - 1000), usedAt: null, revokedAt: null, isActive: true,
        }) });
    await requestPasswordReset('person@boswell.co.th', expired.dependencies);
    assert.equal(await previewPasswordReset(expired.token, expired.dependencies), false);
    const disabled = fixture({ findValidPasswordResetToken: async () => ({
            userId: 7, email: 'person@boswell.co.th', expiresAt: new Date(Date.now() + 60_000), usedAt: null, revokedAt: null, isActive: false,
        }) });
    await requestPasswordReset('person@boswell.co.th', disabled.dependencies);
    assert.equal(await previewPasswordReset(disabled.token, disabled.dependencies), false);
});
test('password pair keeps existing 8 to 255 character policy', () => {
    assert.equal(validatePasswordPair('long-enough', 'different'), 'mismatch');
    assert.equal(validatePasswordPair('short', 'short'), 'too_short');
    assert.equal(validatePasswordPair('x'.repeat(256), 'x'.repeat(256)), 'too_long');
    assert.equal(validatePasswordPair('long-enough', 'long-enough'), null);
});
test('only one concurrent confirmation succeeds and success notification is sent once', async () => {
    const state = fixture();
    await requestPasswordReset('person@boswell.co.th', state.dependencies);
    const input = { token: state.token, password: 'brand-new-pass', confirmation: 'brand-new-pass' };
    const results = await Promise.all([
        completePasswordReset(input, state.dependencies),
        completePasswordReset(input, state.dependencies),
    ]);
    assert.equal(results.filter((result) => result.completed).length, 1);
    assert.equal(state.used, true);
    assert.equal(state.sessionsRevoked, true);
    assert.equal(state.successEmails, 1);
    assert.equal(await bcrypt.compare(input.password, state.savedPasswordHash), true);
    assert.equal(await bcrypt.compare('old-password', state.savedPasswordHash), false);
});
test('completion rejects revoked or expired tokens after preview', async () => {
    const state = fixture({ completePasswordReset: async () => null });
    await requestPasswordReset('person@boswell.co.th', state.dependencies);
    const result = await completePasswordReset({ token: state.token, password: 'brand-new-pass', confirmation: 'brand-new-pass' }, state.dependencies);
    assert.equal(result.completed, false);
});
//# sourceMappingURL=password-reset.test.js.map