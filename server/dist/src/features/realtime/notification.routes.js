import { Router } from "express";
import { asyncHandler, httpError } from "../../middleware/errors.js";
import * as authRepository from "../auth/repositories/auth.repository.js";
import { hashSessionToken, SESSION_COOKIE_NAME } from "../auth/services/auth.service.js";
import { openNotificationStream } from "./notification-events.js";
export const notificationRealtimeRouter = Router();
notificationRealtimeRouter.get("/notifications", asyncHandler(async (req, res) => {
    if (!req.user || req.sessionId === undefined || !(req.sessionExpiresAt instanceof Date)) {
        throw httpError(401, "Authentication required");
    }
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof token !== "string")
        throw httpError(401, "Authentication required");
    const closeStream = openNotificationStream(req.user.id, req.sessionId, res);
    let validatingSession = false;
    const closeWithExpiredEvent = () => {
        res.write("event: session-expired\ndata: {}\n\n");
        closeStream();
        res.end();
    };
    const expiryTimer = setTimeout(closeWithExpiredEvent, Math.max(0, req.sessionExpiresAt.getTime() - Date.now()));
    expiryTimer.unref();
    const sessionCheck = setInterval(async () => {
        if (validatingSession || res.writableEnded)
            return;
        validatingSession = true;
        try {
            const session = await authRepository.findSessionByTokenHash(hashSessionToken(token));
            if (!session || session.sessionId !== req.sessionId || !session.userIsActive || !session.roleIsActive) {
                closeWithExpiredEvent();
            }
        }
        catch (error) {
            console.error(`Unable to validate realtime session ${req.sessionId}`, error);
        }
        finally {
            validatingSession = false;
        }
    }, 60_000);
    sessionCheck.unref();
    res.on("close", () => {
        clearTimeout(expiryTimer);
        clearInterval(sessionCheck);
        closeStream();
    });
}));
//# sourceMappingURL=notification.routes.js.map