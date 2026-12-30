import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';
export function lineIsConfigured() {
    return Boolean(env.line.channelAccessToken && env.line.channelSecret);
}
export function verifyLineSignature(rawBody, signature) {
    if (!env.line.channelSecret || !signature)
        return false;
    const expected = createHmac('sha256', env.line.channelSecret).update(rawBody).digest();
    let actual;
    try {
        actual = Buffer.from(signature, 'base64');
    }
    catch {
        return false;
    }
    return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function publicAppUrl() {
    const configured = env.line.appUrl || env.appUrl;
    if (configured && !/localhost|127\.0\.0\.1/.test(configured))
        return configured.replace(/\/$/, '');
    if (env.line.webhookUrl) {
        try {
            return new URL(env.line.webhookUrl).origin;
        }
        catch {
            // fall through to the configured app URL
        }
    }
    return configured.replace(/\/$/, '');
}
//# sourceMappingURL=line.service.js.map