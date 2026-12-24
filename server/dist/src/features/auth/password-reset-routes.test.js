import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authRouter } from './routes/auth.routes.js';
test('legacy unauthenticated reset endpoints are not registered', () => {
    const paths = authRouter.stack.flatMap((layer) => layer.route ? [layer.route.path] : []);
    assert.equal(paths.includes('/reset-password'), false);
    assert.equal(paths.includes('/reset-password-status'), false);
    assert.equal(paths.includes('/password-reset/request'), true);
    assert.equal(paths.includes('/password-reset/preview'), true);
    assert.equal(paths.includes('/password-reset/confirm'), true);
});
//# sourceMappingURL=password-reset-routes.test.js.map