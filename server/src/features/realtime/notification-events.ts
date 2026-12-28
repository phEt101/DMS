import { randomUUID } from "node:crypto";

type NotificationStream = {
  userId: number;
  sessionId: number;
  response: NotificationResponse;
  heartbeat: NodeJS.Timeout;
  cleanup: () => void;
};

type NotificationResponse = {
  setHeader(name: string, value: string): unknown;
  flushHeaders(): void;
  write(chunk: string): boolean;
  end(): void;
  readonly destroyed: boolean;
  readonly writableEnded: boolean;
  on(event: "close" | "error", listener: () => void): unknown;
};

const streamsByUser = new Map<number, Set<NotificationStream>>();
const streamsBySession = new Map<number, Set<NotificationStream>>();

export function openNotificationStream(userId: number, sessionId: number, response: NotificationResponse): () => void {
  let stream: NotificationStream | undefined;
  const heartbeat = setInterval(() => {
    if (stream) writeToStream(stream, ": keep-alive\n\n");
  }, 25_000);
  heartbeat.unref();
  stream = {
    userId,
    sessionId,
    response,
    heartbeat,
    cleanup: () => {},
  };
  stream.cleanup = () => {
    clearInterval(heartbeat);
    const userStreams = streamsByUser.get(userId);
    userStreams?.delete(stream);
    if (userStreams?.size === 0) streamsByUser.delete(userId);
    const sessionStreams = streamsBySession.get(sessionId);
    sessionStreams?.delete(stream);
    if (sessionStreams?.size === 0) streamsBySession.delete(sessionId);
  };

  const userStreams = streamsByUser.get(userId) ?? new Set<NotificationStream>();
  userStreams.add(stream);
  streamsByUser.set(userId, userStreams);
  const sessionStreams = streamsBySession.get(sessionId) ?? new Set<NotificationStream>();
  sessionStreams.add(stream);
  streamsBySession.set(sessionId, sessionStreams);

  response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  response.setHeader("Cache-Control", "no-cache, no-transform");
  response.setHeader("Connection", "keep-alive");
  response.setHeader("X-Accel-Buffering", "no");
  response.flushHeaders();
  response.write("retry: 3000\n\n");
  response.on("close", stream.cleanup);
  response.on("error", stream.cleanup);
  return stream.cleanup;
}

function writeToStream(stream: NotificationStream, chunk: string): void {
  if (stream.response.destroyed || stream.response.writableEnded) {
    stream.cleanup();
    return;
  }
  try {
    if (stream.response.write(chunk)) return;
    stream.cleanup();
    stream.response.end();
  } catch (error) {
    console.error(`Unable to write notification event to user ${stream.userId}`, error);
    stream.cleanup();
    stream.response.end();
  }
}

export function emitNotificationChanged(userIds: number[]): void {
  const eventId = randomUUID();
  const event = `id: ${eventId}\nevent: notifications-changed\ndata: {}\n\n`;
  for (const userId of new Set(userIds)) {
    if (!Number.isSafeInteger(userId) || userId < 1) continue;
    for (const stream of streamsByUser.get(userId) ?? []) {
      writeToStream(stream, event);
    }
  }
}

export function closeNotificationStreamsForSession(sessionId: number): void {
  for (const stream of [...(streamsBySession.get(sessionId) ?? [])]) {
    stream.cleanup();
    stream.response.end();
  }
}

export function closeAllNotificationStreams(): void {
  for (const streams of [...streamsByUser.values()]) {
    for (const stream of [...streams]) {
      stream.cleanup();
      stream.response.end();
    }
  }
}
