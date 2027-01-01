/**
 * Server-Sent Events response helper for route handlers.
 *
 * - `retry:` hint first, so the browser's native EventSource retry is fast;
 * - a named `ping` event every REALTIME_PING_MS — keeps proxies (nginx
 *   proxy_read_timeout) and NATs from closing an idle stream, and lets the
 *   client-side watchdog detect a stalled stream (comment lines are invisible
 *   to EventSource JS, named events are not);
 * - cleanup runs exactly once, whether the client disconnects (request.signal
 *   abort), the stream is cancelled, an enqueue fails, or the server closes it
 *   (`sink.close()`, e.g. the user got locked) — no leaked intervals or pub-sub
 *   subscribers.
 */

import "server-only";
import { isActiveUser } from "@/lib/require-auth";
import { REALTIME_PING_MS, REALTIME_RETRY_MS, REALTIME_SESSION_CHECK_MS } from "@/lib/realtime-events";

export interface SseSink {
  /** Send one JSON `data:` message (no-op once closed). */
  send(data: unknown): void;
  /** End the stream from the server side (runs the teardown, closes the response). */
  close(): void;
  readonly closed: boolean;
}

export type SseSetup = (sink: SseSink) => (() => void) | Promise<() => void>;

export const SSE_HEADERS: HeadersInit = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

export function createSseResponse(signal: AbortSignal, setup: SseSetup): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let teardown: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;

  const close = () => {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    signal.removeEventListener("abort", close);
    const fn = teardown;
    teardown = null;
    try {
      fn?.();
    } catch (err) {
      console.error("[sse] cleanup failed:", err);
    }
    try {
      controllerRef?.close();
    } catch {
      /* already closed / errored */
    }
  };

  const write = (chunk: string) => {
    if (closed || !controllerRef) return;
    try {
      controllerRef.enqueue(encoder.encode(chunk));
    } catch {
      close();
    }
  };

  const sink: SseSink = {
    send: (data) => write(`data: ${JSON.stringify(data)}\n\n`),
    close,
    get closed() {
      return closed;
    },
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controllerRef = controller;
      if (signal.aborted) return close();
      signal.addEventListener("abort", close);
      write(`retry: ${REALTIME_RETRY_MS}\n: connected\n\n`);
      heartbeat = setInterval(() => write("event: ping\ndata: {}\n\n"), REALTIME_PING_MS);
      try {
        const fn = await setup(sink);
        // Client may have gone away while setup was awaiting.
        if (closed) fn();
        else teardown = fn;
      } catch (err) {
        console.error("[sse] setup failed:", err);
        close();
      }
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

/**
 * Re-check every REALTIME_SESSION_CHECK_MS that the stream's user still exists,
 * is not locked, and has not had their password reset by an admin since the
 * stream opened (OGS-236 — that reset cuts every earlier session) — the 30-day
 * JWT is not revoked when an account is locked or deleted, so an open stream
 * (OGS-436: or when the CEO signed out this very login session — `loginSessionId`)
 * must not outlive the account / session. When it ended:
 * send `endEvent` (if any), then close the stream. A failed check (DB hiccup)
 * keeps the stream and retries on the next tick. Returns the stop function
 * (call it from the stream's teardown).
 */
export function watchActiveUser(sink: SseSink, userId: string, endEvent?: unknown, loginSessionId?: string | null): () => void {
  let inFlight = false;
  // The caller verified the session just before opening the stream → a password reset after this moment revokes it.
  const openedAtMs = Date.now();
  const timer = setInterval(() => {
    if (inFlight || sink.closed) return;
    inFlight = true;
    isActiveUser(userId, openedAtMs, loginSessionId)
      .then((active) => {
        if (active || sink.closed) return;
        if (endEvent !== undefined) sink.send(endEvent);
        sink.close();
      })
      .catch((err) => console.error("[sse] session re-check failed:", err))
      .finally(() => {
        inFlight = false;
      });
  }, REALTIME_SESSION_CHECK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
