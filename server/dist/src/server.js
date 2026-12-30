import { createServer } from 'node:http';
import { app } from './app.js';
import { db } from './config/database.js';
import { env } from './config/env.js';
import { startMedicalCertificateRetentionJob, stopMedicalCertificateRetentionJob } from './features/employee requests/services/medical-certificate-retention.service.js';
import { closeAllNotificationStreams } from './features/realtime/notification-events.js';
import { attachWebSocketServer } from './realtime/websocket.server.js';
const server = createServer(app);
const realtimeWebSocket = attachWebSocketServer(server);
server.listen(env.port, env.host, () => {
    console.log(`Boswell DMS API listening at http://${env.host}:${env.port}`);
    console.log('WebSocket endpoint available at /boswell-ws');
    startMedicalCertificateRetentionJob();
});
let shuttingDown = false;
async function shutdown(signal) {
    if (shuttingDown)
        return;
    shuttingDown = true;
    stopMedicalCertificateRetentionJob();
    closeAllNotificationStreams();
    console.log(`${signal} received, shutting down`);
    await realtimeWebSocket.close().catch((error) => console.error('WebSocket shutdown failed', error));
    server.close(async (error) => {
        await db.end();
        process.exit(error ? 1 : 0);
    });
    server.closeIdleConnections();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
//# sourceMappingURL=server.js.map