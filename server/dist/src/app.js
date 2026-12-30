import cookieParser from "cookie-parser";
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { env } from "./config/env.js";
import { apiRouter } from './features/index.js';
import { errorHandler, notFound } from './middleware/errors.js';
export const app = express();
app.set('trust proxy', env.trustProxy);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'https:'] } } }));
app.use(cookieParser());
app.use(express.json({
    limit: '1mb',
    // LINE signs the exact request bytes. Keep the raw body only for its webhook
    // so the signature can be verified before processing the parsed JSON.
    verify: (req, _res, buffer) => {
        if (String(req.originalUrl ?? '').includes('/line/webhook')) {
            ;
            req.rawBody = Buffer.from(buffer);
        }
    },
}));
// API routes
app.use('/boswell-api/v1', apiRouter);
// Frontend static files
const frontendDir = path.resolve(process.cwd(), 'public');
app.use(express.static(frontendDir));
// React Router fallback
app.use((req, res, next) => {
    if (req.path.startsWith('/boswell-api'))
        return next();
    if (req.method !== 'GET' && req.method !== 'HEAD')
        return next();
    if (!req.accepts('html'))
        return next();
    res.sendFile(path.join(frontendDir, 'index.html'), (error) => {
        if (error)
            next(error);
    });
});
// Error handling
app.use(notFound);
app.use(errorHandler);
//# sourceMappingURL=app.js.map