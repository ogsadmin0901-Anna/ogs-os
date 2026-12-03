/**
 * Browser realtime client — ONE EventSource per BROWSER, not per tab.
 *
 * Why: production is served over HTTP/1.1, where a browser allows only 6
 * concurrent connections per host. Long-lived streams per tab (previously up
 * to three each) exhausted that pool with two tabs, after which every other
 * request (server actions that send messages, navigations, SSE reconnects)
 * queued forever until a refresh closed connections.
 *
 * Design:
 *   - Tabs elect a leader with the Web Locks API (a lock held for as long as
 *     the tab is the leader). Only the leader opens the EventSource
 *     (REALTIME_SSE_PATH) and relays every event to the other tabs through a
 *     BroadcastChannel; followers just listen on the channel. When the leader
 *     tab closes, the lock is released and a waiting tab takes over.
 *   - No Web Locks / BroadcastChannel (old browsers, non-secure origin) →
 *     every tab connects by itself (still one stream per tab).
 *   - Missed-event recovery: a `resync` event is emitted after any gap
 *     (reconnect, leader takeover) — views refetch on it.
 *   - The connection is self-healing: manual reconnect with backoff when the
 *     browser gives up (non-200 such as 502 during a deploy closes an
 *     EventSource for good), a watchdog on the server ping, and a follower
 *     check that steals leadership from a frozen/hung leader tab.
 *   - "Sticky" state events (latest notification count) are replayed to late
 *     subscribers and to tabs that join after the leader connected.
 *   - Scoped per USER: the lock + bus names carry the user id and every bus
 *     message is stamped with it, so after an account switch in the same
 *     browser the new user's tabs never follow (or feed) a stream opened for
 *     the previous one. The server's first event (`session`) names the user it
 *     authenticated; a stream that turns out to belong to someone else (cookie
 *     replaced by a sign-in in another tab) is closed for good, as is one the
 *     server ends because the account was locked (`session_ended`).
 *   - Followers probe a silent leader (ping → pong) when they become visible,
 *     so a suspended leader tab (iOS Safari, frozen tab) is replaced within
 *     seconds instead of after LEADER_SILENCE_MS.
 */

import {
  REALTIME_PING_MS,
  REALTIME_SSE_PATH,
  parseRealtimeEvent,
  realtimeBusName,
  realtimeLockName,
  type RealtimeEvent,
} from "@/lib/realtime-events";

export type RealtimeListener = (event: RealtimeEvent) => void;

type Role = "idle" | "follower" | "leader" | "solo";

type BusBody =
  | { kind: "event"; event: RealtimeEvent }
  | { kind: "hello" }
  | { kind: "alive" }
  | { kind: "ping"; nonce: string }
  | { kind: "pong"; nonce: string };
type BusMessage = BusBody & { userId: string };

/** Keep running briefly after the last unsubscribe (StrictMode / remount churn). */
const STOP_GRACE_MS = 2_000;
/** No server byte (ping every 25s) for this long → stream is stalled, reconnect. */
const STREAM_STALL_MS = REALTIME_PING_MS * 2 + 10_000;
const WATCHDOG_INTERVAL_MS = 15_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** Leader → followers liveness beacon (also sent on every server ping). */
const LEADER_ALIVE_MS = 20_000;
/** A visible follower that hears nothing from the leader for this long takes over. */
const LEADER_SILENCE_MS = 90_000;
/** A visible follower silent for this long asks the leader whether it is still alive. */
const LEADER_PROBE_AFTER_MS = 30_000;
/** No pong within this window → the leader is suspended/frozen → take over. */
const LEADER_PONG_TIMEOUT_MS = 3_000;
const STICKY_TYPES: ReadonlySet<RealtimeEvent["type"]> = new Set(["notification_count"]);

function parseBusMessage(data: unknown): BusMessage | null {
  if (!data || typeof data !== "object") return null;
  const { kind, userId, nonce, event: rawEvent } = data as Record<string, unknown>;
  if (typeof userId !== "string") return null;
  if (kind === "hello" || kind === "alive") return { kind, userId };
  if ((kind === "ping" || kind === "pong") && typeof nonce === "string") return { kind, nonce, userId };
  if (kind === "event") {
    const event = parseRealtimeEvent(rawEvent);
    return event ? { kind, event, userId } : null;
  }
  return null;
}

class RealtimeClient {
  constructor(readonly userId: string) {}

  private listeners = new Set<RealtimeListener>();
  private sticky = new Map<RealtimeEvent["type"], RealtimeEvent>();
  private role: Role = "idle";
  private bus: BroadcastChannel | null = null;
  private es: EventSource | null = null;
  private lockToken = 0;
  private leaderToken = -1;
  private waitAbort: AbortController | null = null;
  private releaseLock: (() => void) | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private aliveTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  /** The current stream opened at least once → the next open follows a gap. */
  private hasOpened = false;
  /** Force a resync on the next open (leader takeover). */
  private resyncOnOpen = false;
  /** First stream of this tab/session — consumers may still need to catch up. */
  private firstOpen = true;
  /** Leader/solo: last byte from the server. Follower: last message from the leader. */
  private lastActivity = 0;
  private sawLeader = false;
  /** The server ended this user's session (locked / deleted) or the stream belongs to another user: stay offline. */
  private ended = false;
  /** Follower: outstanding liveness probe of the leader. */
  private probe: { nonce: string; timer: ReturnType<typeof setTimeout> } | null = null;

  /** This tab owns the stream (leader, or solo without election) — receives every event first-hand. */
  get ownsConnection(): boolean {
    return this.ownsStream();
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    for (const event of this.sticky.values()) this.callSafely(listener, event);
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.role === "idle") this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && !this.stopTimer) {
        this.stopTimer = setTimeout(() => {
          this.stopTimer = null;
          if (this.listeners.size === 0) this.stop();
        }, STOP_GRACE_MS);
      }
    };
  }

  // ─── Lifecycle ────────────────────────────────────────────

  private start(): void {
    if (this.ended || typeof window === "undefined" || typeof EventSource === "undefined") return;
    window.addEventListener("online", this.onWake);
    document.addEventListener("visibilitychange", this.onWake);
    this.watchdogTimer = setInterval(this.onWatchdog, WATCHDOG_INTERVAL_MS);

    const canElect = typeof BroadcastChannel !== "undefined" && typeof navigator !== "undefined" && !!navigator.locks;
    if (!canElect) {
      this.role = "solo";
      this.connect();
      return;
    }
    this.bus = new BroadcastChannel(realtimeBusName(this.userId));
    this.bus.onmessage = (e: MessageEvent) => this.onBusMessage(e.data);
    this.role = "follower";
    this.lastActivity = Date.now();
    this.post({ kind: "hello" });
    this.requestLeadership(false);
  }

  stop(): void {
    this.lockToken++;
    this.clearProbe();
    this.waitAbort?.abort();
    this.waitAbort = null;
    this.releaseLock?.();
    this.releaseLock = null;
    this.closeStream();
    this.clearReconnect();
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    if (this.aliveTimer) clearInterval(this.aliveTimer);
    this.watchdogTimer = this.aliveTimer = null;
    this.bus?.close();
    this.bus = null;
    window.removeEventListener("online", this.onWake);
    document.removeEventListener("visibilitychange", this.onWake);
    this.sticky.clear();
    this.role = "idle";
    this.hasOpened = this.resyncOnOpen = this.sawLeader = false;
    this.firstOpen = true;
  }

  // ─── Leader election (Web Locks) ──────────────────────────

  private requestLeadership(steal: boolean): void {
    if (this.ended) return;
    const token = ++this.lockToken;
    this.waitAbort?.abort();
    this.waitAbort = steal ? null : new AbortController();
    // `steal` cannot be combined with `signal` (NotSupportedError).
    const options: LockOptions = steal ? { steal: true } : { signal: this.waitAbort!.signal };
    const onGranted = () => {
      if (token !== this.lockToken || this.role !== "follower") return undefined; // stale grant → release
      return new Promise<void>((resolve) => {
        this.releaseLock = resolve;
        this.leaderToken = token;
        this.becomeLeader();
      });
    };
    const onRejected = (err: unknown) => {
      // Another tab stole the lock from us while we were the leader.
      if (this.role === "leader" && this.leaderToken === token) return this.stepDown();
      // AbortError = we cancelled the wait ourselves (stop/steal) → ignore.
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Web Locks unusable here (e.g. sandboxed/opaque origin) → never wait for a leader that can't exist.
      if (this.role === "follower" && token === this.lockToken) {
        console.error("[realtime] Web Locks unavailable, this tab connects by itself:", err);
        this.role = "solo";
        this.connect();
      }
    };
    try {
      navigator.locks.request(realtimeLockName(this.userId), options, onGranted).catch(onRejected);
    } catch (err) {
      onRejected(err);
    }
  }

  private becomeLeader(): void {
    this.clearProbe();
    this.role = "leader";
    this.waitAbort = null;
    // A previous leader existed → events may have been missed during the hand-over.
    if (this.sawLeader) this.resyncOnOpen = true;
    this.hasOpened = false;
    this.aliveTimer = setInterval(() => this.post({ kind: "alive" }), LEADER_ALIVE_MS);
    this.connect();
  }

  private stepDown(): void {
    this.closeStream();
    this.clearReconnect();
    if (this.aliveTimer) clearInterval(this.aliveTimer);
    this.aliveTimer = null;
    this.releaseLock?.();
    this.releaseLock = null;
    this.role = "follower";
    this.lastActivity = Date.now();
    this.requestLeadership(false);
  }

  // ─── EventSource (leader / solo) ──────────────────────────

  private connect(): void {
    this.clearReconnect();
    this.closeStream();
    if (this.ended) return;
    const es = new EventSource(REALTIME_SSE_PATH);
    this.es = es;
    this.lastActivity = Date.now();

    es.onopen = () => {
      if (this.es !== es) return;
      this.lastActivity = Date.now();
      this.reconnectAttempt = 0;
      const gap = this.hasOpened || this.resyncOnOpen;
      const initial = this.firstOpen && !gap;
      this.hasOpened = true;
      this.resyncOnOpen = false;
      this.firstOpen = false;
      // `initial`: views rendered before the stream existed catch up, no full refresh.
      if (gap || initial) this.emit({ type: "resync", ...(initial ? { initial: true } : {}) });
    };
    es.onmessage = (e: MessageEvent<string>) => {
      if (this.es !== es) return;
      this.lastActivity = Date.now();
      let raw: unknown;
      try {
        raw = JSON.parse(e.data);
      } catch {
        return;
      }
      const event = parseRealtimeEvent(raw);
      if (!event) return;
      if (event.type === "session") {
        // Signed in as someone else in another tab → this stream carries THEIR events. Never relay them.
        if (event.userId !== this.userId) this.endSession("stream belongs to another user");
        return;
      }
      if (event.type === "session_ended") {
        this.emit(event); // let the UI react (sign-out) in every tab
        this.endSession("session ended by the server");
        return;
      }
      this.emit(event);
    };
    es.addEventListener("ping", () => {
      if (this.es !== es) return;
      this.lastActivity = Date.now();
      this.post({ kind: "alive" });
    });
    es.onerror = () => {
      if (this.es !== es) return;
      // CONNECTING → the browser retries by itself (server sends `retry:`) and
      // onopen emits the resync. CLOSED → it gave up (non-200, e.g. 502 while
      // the app restarts, or 401) → reconnect ourselves with backoff.
      if (es.readyState === EventSource.CLOSED) {
        this.closeStream();
        this.scheduleReconnect();
      }
    };
  }

  private closeStream(): void {
    if (!this.es) return;
    this.es.onopen = this.es.onmessage = this.es.onerror = null;
    this.es.close();
    this.es = null;
  }

  /**
   * Close the stream for good: no reconnect, no takeover, until the page
   * reloads. Leadership is released so a tab with a valid session (if any)
   * can take over.
   */
  private endSession(reason: string): void {
    if (this.ended) return;
    console.warn(`[realtime] stream stopped: ${reason}`);
    this.ended = true;
    this.closeStream();
    this.clearReconnect();
    this.clearProbe();
    if (this.aliveTimer) clearInterval(this.aliveTimer);
    this.aliveTimer = null;
    this.lockToken++; // a grant still pending is stale → released at once
    this.waitAbort?.abort();
    this.waitAbort = null;
    this.releaseLock?.();
    this.releaseLock = null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.ended) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.reconnectAttempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.ownsStream()) this.connect();
    }, delay + Math.random() * 500);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private ownsStream(): boolean {
    return this.role === "leader" || this.role === "solo";
  }

  // ─── Health ───────────────────────────────────────────────

  private onWatchdog = (): void => {
    if (this.ended) return;
    const silentFor = Date.now() - this.lastActivity;
    if (this.ownsStream()) {
      if (this.es && silentFor > STREAM_STALL_MS) this.connect(); // stalled stream
      return;
    }
    // Follower: the leader tab may be frozen/hung/suspended while still holding the lock.
    if (this.role !== "follower" || document.visibilityState !== "visible") return;
    if (silentFor > LEADER_SILENCE_MS) return this.takeOver();
    if (silentFor > LEADER_PROBE_AFTER_MS) this.probeLeader();
  };

  private onWake = (): void => {
    if (this.ended || document.visibilityState !== "visible") return;
    if (this.ownsStream() && (!this.es || this.es.readyState === EventSource.CLOSED)) {
      this.reconnectAttempt = 0;
      this.connect();
      return;
    }
    // Became visible: the leader may have been suspended while this tab was in the background.
    if (this.role === "follower") this.probeLeader();
    this.onWatchdog();
  };

  private takeOver(): void {
    this.clearProbe();
    this.resyncOnOpen = true;
    this.sawLeader = true;
    this.requestLeadership(true);
  }

  /** Ask the leader for a pong; none within LEADER_PONG_TIMEOUT_MS → it is not running → take over. */
  private probeLeader(): void {
    if (this.probe || this.role !== "follower") return;
    const nonce = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      if (this.probe?.nonce !== nonce) return;
      this.probe = null;
      if (this.role === "follower" && !this.ended) this.takeOver();
    }, LEADER_PONG_TIMEOUT_MS);
    this.probe = { nonce, timer };
    this.post({ kind: "ping", nonce });
  }

  private clearProbe(): void {
    if (this.probe) clearTimeout(this.probe.timer);
    this.probe = null;
  }

  // ─── Fan-out ──────────────────────────────────────────────

  private onBusMessage(data: unknown): void {
    const msg = parseBusMessage(data);
    if (!msg || msg.userId !== this.userId) return; // another account's tab (names are per user; belt and braces)
    if (msg.kind === "hello") {
      // A tab joined after we connected → replay the current state for it.
      if (this.role === "leader") for (const event of this.sticky.values()) this.post({ kind: "event", event });
      return;
    }
    if (msg.kind === "ping") {
      if (this.role === "leader") this.post({ kind: "pong", nonce: msg.nonce });
      return;
    }
    if (this.role !== "follower") return;
    this.lastActivity = Date.now();
    this.sawLeader = true;
    if (msg.kind === "pong") {
      if (this.probe?.nonce === msg.nonce) this.clearProbe();
      return;
    }
    if (msg.kind === "event") {
      this.clearProbe(); // any leader traffic proves it is alive
      this.dispatch(msg.event);
      if (msg.event.type === "session_ended") this.endSession("session ended by the server");
    }
  }

  /** Leader/solo: deliver locally and relay to the other tabs. */
  private emit(event: RealtimeEvent): void {
    this.dispatch(event);
    if (this.role === "leader") this.post({ kind: "event", event });
  }

  private dispatch(event: RealtimeEvent): void {
    if (STICKY_TYPES.has(event.type)) this.sticky.set(event.type, event);
    for (const listener of [...this.listeners]) this.callSafely(listener, event);
  }

  private callSafely(listener: RealtimeListener, event: RealtimeEvent): void {
    try {
      listener(event);
    } catch (err) {
      console.error("[realtime] listener failed:", err);
    }
  }

  private post(message: BusBody): void {
    try {
      this.bus?.postMessage({ ...message, userId: this.userId } satisfies BusMessage);
    } catch (err) {
      console.error("[realtime] broadcast failed:", err);
    }
  }
}

let client: RealtimeClient | null = null;

/**
 * Subscribe to the browser-wide realtime stream of `userId` (the signed-in
 * user this page was rendered for). The first subscriber starts the client; it
 * stops shortly after the last one leaves. A different user (account switch
 * without a full reload) stops the previous user's client first. Returns
 * unsubscribe.
 */
export function subscribeRealtime(userId: string, listener: RealtimeListener): () => void {
  if (typeof window === "undefined" || !userId) return () => {};
  if (client && client.userId !== userId) {
    client.stop();
    client = null;
  }
  client ??= new RealtimeClient(userId);
  return client.subscribe(listener);
}

/**
 * Whether THIS tab is the one that acts once per event for the whole browser
 * (the stream leader, or a solo tab where leader election is unavailable) —
 * e.g. the single tab that shows a desktop notification.
 */
export function isRealtimeLeader(userId: string): boolean {
  return !!client && client.userId === userId && client.ownsConnection;
}
