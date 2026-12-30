import 'dotenv/config';
function integer(value, fallback) {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}
function boolean(value, fallback) {
    if (value === undefined)
        return fallback;
    return value.toLowerCase() === 'true';
}
const nodeEnv = process.env.NODE_ENV ?? 'development';
export const env = {
    nodeEnv,
    cookieSecure: boolean(process.env.COOKIE_SECURE, nodeEnv !== 'development'),
    trustProxy: integer(process.env.TRUST_PROXY, 0),
    port: integer(process.env.PORT, 3000),
    host: process.env.HOST ?? '127.0.0.1',
    projectPublicIdSecret: process.env.PROJECT_PUBLIC_ID_SECRET ?? '',
    appUrl: process.env.APP_URL ?? '',
    smtp: {
        host: process.env.SMTP_HOST ?? '',
        port: integer(process.env.SMTP_PORT, 465),
        secure: boolean(process.env.SMTP_SECURE, true),
        user: process.env.SMTP_USER ?? '',
        password: process.env.SMTP_PASS ?? '',
        fromName: process.env.SMTP_FROM_NAME ?? 'Boswell DMS',
        fromEmail: process.env.SMTP_FROM_EMAIL ?? '',
    },
    line: {
        channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '',
        channelSecret: process.env.LINE_CHANNEL_SECRET ?? '',
        webhookUrl: process.env.LINE_WEBHOOK_URL ?? '',
        appUrl: process.env.LINE_APP_URL ?? '',
        loginChannelId: process.env.LINE_LOGIN_CHANNEL_ID ?? '',
        loginChannelSecret: process.env.LINE_LOGIN_CHANNEL_SECRET ?? '',
        sessionTtlMinutes: integer(process.env.LINE_SESSION_TTL_MINUTES, 60),
    },
    db: {
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: integer(process.env.DB_PORT, 3306),
        database: process.env.DB_NAME ?? 'boswell_dms',
        user: process.env.DB_USER ?? 'root',
        password: process.env.DB_PASSWORD ?? '',
        connectionLimit: integer(process.env.DB_CONNECTION_LIMIT, 10),
        // เขตเวลาของ MySQL (ค่าเวลาในฐานข้อมูลเก็บเป็นเวลาไทย) — ใช้แปลง DATETIME/TIMESTAMP ให้ตรง
        timezone: process.env.DB_TIMEZONE ?? '+07:00',
    },
};
//# sourceMappingURL=env.js.map