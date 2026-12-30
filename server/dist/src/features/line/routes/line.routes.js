import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { asyncHandler, httpError } from '../../../middleware/errors.js';
import { env } from '../../../config/env.js';
import { requireAuth } from '../../auth/middleware/require-auth.middleware.js';
import * as authService from '../../auth/services/auth.service.js';
import * as lineRepository from '../line.repository.js';
import { lineIsConfigured, publicAppUrl, verifyLineSignature, } from '../line.service.js';
const LINE_AUTHORIZE_URL = 'https://access.line.me/oauth2/v2.1/authorize';
const LINE_TOKEN_URL = 'https://api.line.me/oauth2/v2.1/token';
const LINE_VERIFY_ID_TOKEN_URL = 'https://api.line.me/oauth2/v2.1/verify';
// The LINE OAuth state is kept in an HttpOnly cookie while the user signs in
// to DMS. This keeps it out of the application URL and browser history.
const LINE_LOGIN_STATE_COOKIE = 'dms_line_login_state';
const LINE_LOGIN_STATE_MAX_AGE_MS = 10 * 60 * 1000;
function hash(value) {
    return createHash('sha256').update(value).digest('hex');
}
function loginRedirectUri() {
    return `${publicAppUrl()}/boswell-api/v1/line/login/callback`;
}
function requireLoginConfig() {
    if (!env.line.loginChannelId || !env.line.loginChannelSecret) {
        throw httpError(503, 'LINE Login is not configured');
    }
}
function setLoginStateCookie(res, stateValue) {
    res.cookie(LINE_LOGIN_STATE_COOKIE, stateValue, {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: 'lax',
        path: '/',
        maxAge: LINE_LOGIN_STATE_MAX_AGE_MS,
    });
}
function clearLoginStateCookie(res) {
    res.clearCookie(LINE_LOGIN_STATE_COOKIE, {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: 'lax',
        path: '/',
    });
}
export const lineRouter = Router();
// Public readiness endpoint. It never returns the token or channel secret.
lineRouter.get('/health', (_req, res) => {
    res.json({
        status: 'ok',
        configured: lineIsConfigured(),
        webhookUrlConfigured: Boolean(env.line.webhookUrl),
        loginConfigured: Boolean(env.line.loginChannelId && env.line.loginChannelSecret),
    });
});
// Permanent URL used by the Rich Message. The OAuth state itself is short-lived
// for CSRF protection; the URL does not change when a state expires.
lineRouter.get('/login', asyncHandler(async (_req, res) => {
    requireLoginConfig();
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    await lineRepository.createLoginState({
        stateHash: hash(state),
        nonceHash: hash(nonce),
        expiresAt: new Date(Date.now() + LINE_LOGIN_STATE_MAX_AGE_MS),
    });
    const query = new URLSearchParams({
        response_type: 'code',
        client_id: env.line.loginChannelId,
        redirect_uri: loginRedirectUri(),
        state,
        scope: 'openid profile',
        nonce,
    });
    res.redirect(`${LINE_AUTHORIZE_URL}?${query.toString()}`);
}));
lineRouter.get('/login/callback', asyncHandler(async (req, res) => {
    requireLoginConfig();
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateValue = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !stateValue)
        throw httpError(400, 'LINE Login callback is missing code or state');
    const state = await lineRepository.findLoginState(hash(stateValue));
    if (!state || state.consumedAt || new Date(state.expiresAt).getTime() <= Date.now()) {
        throw httpError(400, 'LINE Login state is invalid or expired');
    }
    const tokenResponse = await fetch(LINE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: loginRedirectUri(),
            client_id: env.line.loginChannelId,
            client_secret: env.line.loginChannelSecret,
        }),
    });
    if (!tokenResponse.ok)
        throw httpError(401, 'LINE Login authorization code is invalid');
    const tokenPayload = await tokenResponse.json();
    if (!tokenPayload.id_token)
        throw httpError(401, 'LINE Login did not return an ID token');
    const verifyResponse = await fetch(LINE_VERIFY_ID_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            id_token: tokenPayload.id_token,
            client_id: env.line.loginChannelId,
        }),
    });
    if (!verifyResponse.ok)
        throw httpError(401, 'LINE ID token verification failed');
    const claims = await verifyResponse.json();
    if (!claims.sub || !claims.nonce || hash(claims.nonce) !== state.nonceHash) {
        throw httpError(401, 'LINE ID token nonce is invalid');
    }
    const attached = await lineRepository.attachLoginIdentity(hash(stateValue), claims.sub);
    if (!attached)
        throw httpError(400, 'LINE Login state has already been used');
    const linkedUserId = await lineRepository.findLinkedDmsUserId(claims.sub);
    if (linkedUserId === null) {
        // Do not expose the OAuth state in the app URL. The cookie is short-lived,
        // HttpOnly, and is sent automatically when the user completes DMS login.
        setLoginStateCookie(res, stateValue);
        res.redirect(new URL('/line/link', publicAppUrl()).toString());
        return;
    }
    const result = await lineRepository.completeLoginState({
        stateHash: hash(stateValue),
        dmsUserId: linkedUserId,
        lineUserId: claims.sub,
    });
    if (result !== 'linked')
        throw httpError(409, 'LINE account link is no longer valid');
    const session = await authService.createLineSession({
        userId: linkedUserId,
        ipAddress: req.ip,
        userAgent: req.get('User-Agent')?.slice(0, 500) ?? null,
    });
    res.cookie(authService.SESSION_COOKIE_NAME, session.token, {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: 'lax',
        path: '/',
        // No persistent cookie: closing the browser removes this login. The server
        // still enforces LINE_SESSION_TTL_MINUTES and the new session replaces all
        // previous DMS sessions for this user.
    });
    res.redirect(new URL('/dashboard', publicAppUrl()).toString());
}));
lineRouter.post('/login/complete', asyncHandler(requireAuth), asyncHandler(async (req, res) => {
    if (!req.user)
        throw httpError(401, 'Authentication required');
    const cookieState = typeof req.cookies?.[LINE_LOGIN_STATE_COOKIE] === 'string'
        ? req.cookies[LINE_LOGIN_STATE_COOKIE].trim()
        : '';
    if (!cookieState || cookieState.length > 512)
        throw httpError(400, 'Invalid LINE Login state');
    const stateValue = cookieState;
    const state = await lineRepository.findLoginState(hash(stateValue));
    if (!state?.lineUserId || state.consumedAt || new Date(state.expiresAt).getTime() <= Date.now()) {
        throw httpError(400, 'LINE Login state is invalid or expired');
    }
    const result = await lineRepository.completeLoginState({
        stateHash: hash(stateValue),
        dmsUserId: req.user.id,
        lineUserId: state.lineUserId,
    });
    if (result === 'conflict')
        throw httpError(409, 'LINE account is already linked to another DMS user');
    if (result !== 'linked')
        throw httpError(400, 'LINE Login state is invalid or expired');
    clearLoginStateCookie(res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
}));
lineRouter.post('/webhook', asyncHandler(async (req, res) => {
    const request = req;
    const signature = req.get('x-line-signature');
    if (!request.rawBody || !verifyLineSignature(request.rawBody, signature)) {
        throw httpError(401, 'Invalid LINE webhook signature');
    }
    // Keep the exact JSON body from LINE visible during integration testing.
    // Signature verification above always happens before this log.
    console.info(`[LINE] webhook payload ${request.rawBody.toString('utf8')}`);
    // Webhook is intentionally receive-only. Account linking starts from the
    // fixed LINE Login URL in the Rich Menu/Rich Message; typed messages are not
    // used to trigger login or generate link tokens.
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    res.status(200).json({ ok: true, received: events.length });
}));
//# sourceMappingURL=line.routes.js.map