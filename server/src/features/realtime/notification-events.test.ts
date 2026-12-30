import assert from "node:assert/strict";
import test from "node:test";
import {
  closeNotificationStreamsForSession,
  emitNotificationChanged,
  openNotificationStream,
} from "./notification-events.js";

class TestNotificationResponse {
  readonly chunks: string[] = [];
  readonly headers = new Map<string, string>();
  ended = false;
  private readonly listeners = new Map<string, Array<() => void>>();

  get destroyed(): boolean {
    return this.ended;
  }

  get writableEnded(): boolean {
    return this.ended;
  }

  setHeader(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }

  flushHeaders(): void {}

  write(chunk: string): boolean {
    this.chunks.push(chunk);
    return true;
  }

  end(): void {
    this.ended = true;
    this.trigger("close");
  }

  on(event: "close" | "error", listener: () => void): this {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
    return this;
  }

  private trigger(event: "close" | "error"): void {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
}

test("notification events are sent only to streams for the addressed user", () => {
  const firstTab = new TestNotificationResponse();
  const secondTab = new TestNotificationResponse();
  const otherUser = new TestNotificationResponse();
  const closeFirst = openNotificationStream(1001, 501, firstTab);
  const closeSecond = openNotificationStream(1001, 502, secondTab);
  const closeOther = openNotificationStream(1002, 503, otherUser);

  emitNotificationChanged([1001, 1001]);

  assert.equal(firstTab.chunks.filter((chunk) => chunk.includes("notifications-changed")).length, 1);
  assert.equal(secondTab.chunks.filter((chunk) => chunk.includes("notifications-changed")).length, 1);
  assert.equal(otherUser.chunks.filter((chunk) => chunk.includes("notifications-changed")).length, 0);
  assert.match(firstTab.chunks.find((chunk) => chunk.includes("notifications-changed")) ?? "", /id: [\da-f-]{36}/);
  closeFirst();
  closeSecond();
  closeOther();
});

test("closing a session removes only its notification streams", () => {
  const currentSession = new TestNotificationResponse();
  const anotherSession = new TestNotificationResponse();
  openNotificationStream(2001, 601, currentSession);
  openNotificationStream(2001, 602, anotherSession);

  closeNotificationStreamsForSession(601);
  emitNotificationChanged([2001]);

  assert.equal(currentSession.ended, true);
  assert.equal(currentSession.chunks.filter((chunk) => chunk.includes("notifications-changed")).length, 0);
  assert.equal(anotherSession.chunks.filter((chunk) => chunk.includes("notifications-changed")).length, 1);
  closeNotificationStreamsForSession(602);
});
