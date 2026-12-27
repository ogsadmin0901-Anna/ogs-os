/**
 * Chat pub-sub — Postgres LISTEN/NOTIFY fan-out.
 *
 * ONE long-lived pg connection per Node process LISTENs on `chat_event` and
 * `notification_event` (triggers in ./chat-pubsub-ddl.ts) and fans payloads out
 * to the SSE streams subscribed in this process. 0 steady-state DB load.
 *
 * Robustness (the app and the DB run on different hosts — an idle LISTEN socket
 * can be dropped by a NAT/firewall WITHOUT any 'error'/'end' event, after which
 * events silently stop until the process restarts):
 *   - TCP keepalive on the socket (keepAlive + keepAliveInitialDelayMillis);
 *   - application health check: `SELECT 1` every 30s with a 5s timeout — also
 *     keeps NAT mappings warm;
 *   - on 'error' / 'end' / failed health check → tear down, reconnect with
 *     exponential backoff (re-apply DDL + LISTEN both channels). Callers that
 *     ask for the connection while a backoff is pending wait for that attempt
 *     instead of reconnecting at once;
 *   - setup never holds table locks for long: the session runs with a short
 *     lock_timeout / statement_timeout, triggers are only (re)created when
 *     missing or outdated (./chat-pubsub-ddl.ts), and the whole setup is capped
 *     by SETUP_TIMEOUT_MS (the connection — and any lock — is dropped on timeout);
 *   - after every successful (re)connect: drop the membership caches and emit a
 *     synthetic resync to every subscriber, so clients refetch what they missed.
 *
 * Single-process design (pm2 fork/1). Multi-replica works too: each replica
 * LISTENs and receives every NOTIFY.
 */

import { Client, type Notification } from "pg";
import {
  PUBSUB_FUNCTIONS_DDL,
  PUBSUB_TRIGGERS,
  PUBSUB_TRIGGER_VERSION,
  recreateTriggerSql,
} from "@/lib/chat-pubsub-ddl";

// ─── Event types (raw trigger payloads) ─────────────────────

export type ChatEvent =
  | { type: "new_message"; channelId: string; messageId: string; parentId: string | null; authorId: string }
  | { type: "edit_message"; channelId: string; messageId: string }
  | { type: "delete_message"; channelId: string; messageId: string }
  | { type: "reaction"; channelId: string; messageId: string; emoji: string; userId: string; added: boolean }
  | { type: "membership_changed"; userId: string; channelId: string }
  | { type: "channel_changed"; channelId: string; channelType: string; op: "INSERT" | "UPDATE" | "DELETE" }
  /** Chỉ báo "đang soạn…" (src/lib/chat-typing.ts phát bằng pg_notify, không có trigger). label null = tắt. */
  | { type: "typing"; channelId: string; userId: string; name: string; label: string | null; ttlMs: number }
  /** OGS-314: việc / việc con đổi trạng thái (trigger prisma/sql/2026-12-27-ogs314-task-status-notify.sql) — payload thô, chưa kiểm dạng. */
  | { type: "work_item_status"; kind: string; id: string; workItemId: string; spaceId: string | null; status: string };

export type NotificationEvent =
  | { type: "notification_new"; userId: string; notificationId: string }
  | { type: "notification_read"; userId: string; notificationId: string | null } // null = mark-all-read
  | { type: "notification_deleted"; userId: string; notificationId: string }
  /** Được mời vào cuộc họp riêng tư (src/lib/meet-transcript/meeting-privacy.ts phát bằng pg_notify, không có trigger). */
  | { type: "meeting_invite"; userId: string; recordingId: string };

type Subscriber = (event: ChatEvent) => void;

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {}); // nobody may be waiting — never an unhandled rejection
  return { promise, resolve, reject };
}
type NotificationSubscriber = (event: NotificationEvent) => void;
type ResyncSubscriber = () => void;

// ─── Tunables ───────────────────────────────────────────────

const KEEPALIVE_INITIAL_DELAY_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;
const HEALTH_INTERVAL_MS = 30_000;
const HEALTH_TIMEOUT_MS = 5_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const RECONNECT_JITTER_MS = 500;
const MAX_MEMBERSHIP_CACHE = 5000;
/** Functions + trigger check + LISTEN, after the TCP connect. */
const SETUP_TIMEOUT_MS = 20_000;
/**
 * Dedicated LISTEN connection → session-level settings are fine. A trigger
 * (re)create waits at most lock_timeout for its table instead of queueing
 * (and blocking every reader behind its ACCESS EXCLUSIVE request).
 */
const SESSION_SETUP_SQL = "SET lock_timeout = '3s'; SET statement_timeout = '15s'";

// ─── Global state (one per process; survives HMR + duplicated module copies) ─

interface PubSubState {
  client: Client | null;
  ready: Promise<void> | null;
  healthTimer: ReturnType<typeof setInterval> | null;
  healthInFlight: boolean;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  /** Settles with the scheduled reconnect attempt (set while reconnectTimer is pending). */
  nextAttempt?: Deferred | null;
  reconnectAttempt: number;
  subscribers: Set<Subscriber>;
  notifSubscribers: Set<NotificationSubscriber>;
  resyncSubscribers: Set<ResyncSubscriber>;
  /** userId -> channelIds the user is a MEMBER of. Invalidated by membership_changed. */
  memberships: Map<string, Set<string>>;
  /** Bumped per user on invalidation so an in-flight load can't store a stale set. */
  membershipEpochs: Map<string, number>;
  /** IDs of PUBLIC channels (readable by everyone). Invalidated by channel_changed. */
  publicChannels: Set<string> | null;
  /** Bumped on any full invalidation (reconnect, channel_changed). */
  cacheEpoch: number;
}

const globalForPubSub = globalThis as unknown as { __arenaChatPubSubV2?: PubSubState };

const state: PubSubState = (globalForPubSub.__arenaChatPubSubV2 ??= {
  client: null,
  ready: null,
  healthTimer: null,
  healthInFlight: false,
  reconnectTimer: null,
  nextAttempt: null,
  reconnectAttempt: 0,
  subscribers: new Set(),
  notifSubscribers: new Set(),
  resyncSubscribers: new Set(),
  memberships: new Map(),
  membershipEpochs: new Map(),
  publicChannels: null,
  cacheEpoch: 0,
});

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ─── Fan-out ────────────────────────────────────────────────

function fanOut<T>(subs: Set<(arg: T) => void>, arg: T, label: string): void {
  for (const sub of subs) {
    try {
      sub(arg);
    } catch (err) {
      console.error(`[chat-pubsub] ${label} subscriber threw:`, err);
    }
  }
}

function invalidateUser(userId: string): void {
  state.memberships.delete(userId);
  state.membershipEpochs.set(userId, (state.membershipEpochs.get(userId) ?? 0) + 1);
}

function invalidateAllCaches(): void {
  state.memberships.clear();
  state.publicChannels = null;
  state.cacheEpoch++;
}

function dispatch(msg: Notification): void {
  if (!msg.payload) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(msg.payload);
  } catch (err) {
    console.error("[chat-pubsub] bad payload:", errorMessage(err));
    return;
  }
  if (msg.channel === "chat_event") {
    const event = parsed as ChatEvent;
    if (event.type === "membership_changed") invalidateUser(event.userId);
    if (event.type === "channel_changed") {
      state.publicChannels = null;
      state.cacheEpoch++;
    }
    fanOut(state.subscribers, event, "chat");
  } else if (msg.channel === "notification_event") {
    fanOut(state.notifSubscribers, parsed as NotificationEvent, "notification");
  }
}

// ─── Lifecycle ──────────────────────────────────────────────

function stopHealthCheck(): void {
  if (state.healthTimer) clearInterval(state.healthTimer);
  state.healthTimer = null;
  state.healthInFlight = false;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function checkHealth(client: Client): Promise<void> {
  if (state.client !== client || state.healthInFlight) return;
  state.healthInFlight = true;
  try {
    await withTimeout(client.query("SELECT 1"), HEALTH_TIMEOUT_MS, "health check");
  } catch (err) {
    onConnectionLost(client, `health check failed: ${errorMessage(err)}`);
  } finally {
    state.healthInFlight = false;
  }
}

function startHealthCheck(client: Client): void {
  stopHealthCheck();
  state.healthTimer = setInterval(() => void checkHealth(client), HEALTH_INTERVAL_MS);
  state.healthTimer.unref?.();
}

/** Close a client without awaiting — a dead socket may never acknowledge. */
function discardClient(client: Client): void {
  client.removeAllListeners("notification");
  client.removeAllListeners("end");
  client.end().catch(() => { /* socket already broken */ });
}

function scheduleReconnect(): void {
  if (state.reconnectTimer) return;
  const attempt = state.reconnectAttempt++;
  const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt) + Math.random() * RECONNECT_JITTER_MS;
  const next = deferred();
  state.nextAttempt = next;
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    state.nextAttempt = null;
    // Failures are logged + rescheduled inside startConnect.
    (state.ready ?? startConnect()).then(next.resolve, next.reject);
  }, delay);
  state.reconnectTimer.unref?.();
}

function onConnectionLost(client: Client, reason: string): void {
  // Ignore stale clients and clients still connecting (connect() handles those).
  if (state.client !== client) return;
  console.error(`[chat-pubsub] LISTEN connection lost (${reason}) — reconnecting`);
  stopHealthCheck();
  state.client = null;
  state.ready = null;
  discardClient(client);
  scheduleReconnect();
}

async function connect(): Promise<void> {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    application_name: "arena-chat-pubsub",
    keepAlive: true,
    keepAliveInitialDelayMillis: KEEPALIVE_INITIAL_DELAY_MS,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  // An 'error' listener must stay attached for the client's whole life —
  // an unhandled 'error' event would crash the process.
  client.on("error", (err) => onConnectionLost(client, `error: ${err.message}`));
  client.on("end", () => onConnectionLost(client, "connection ended"));
  client.on("notification", dispatch);

  try {
    await client.connect();
    await withTimeout(setupClient(client), SETUP_TIMEOUT_MS, "pub-sub setup");
  } catch (err) {
    // Ends the session → releases any lock a stuck DDL statement holds or waits for.
    discardClient(client);
    throw err;
  }

  const isReconnect = state.reconnectAttempt > 0;
  state.client = client;
  state.reconnectAttempt = 0;
  startHealthCheck(client);
  // Membership changes may have been missed while disconnected.
  invalidateAllCaches();
  console.info(`[chat-pubsub] ${isReconnect ? "re" : ""}connected — listening on chat_event + notification_event`);
  // Streams that were open during the outage missed events → tell them to refetch.
  fanOut(state.resyncSubscribers, undefined, "resync");
}

async function setupClient(client: Client): Promise<void> {
  await client.query(SESSION_SETUP_SQL);
  await client.query(PUBSUB_FUNCTIONS_DDL);
  await ensureTriggers(client);
  await client.query("LISTEN chat_event");
  await client.query("LISTEN notification_event");
}

/**
 * Create the notify triggers that are missing, or refresh those whose version
 * marker is outdated. Steady state = one catalog SELECT, no table lock. A
 * refresh that can't get its table lock in time keeps the existing (working)
 * trigger and retries on the next connect; a MISSING trigger fails the connect
 * (events from that table would silently never arrive).
 */
async function ensureTriggers(client: Client): Promise<void> {
  const { rows } = await client.query<{ name: string; tbl: string; version: string | null }>(
    `SELECT t.tgname AS name, c.relname AS tbl, obj_description(t.oid, 'pg_trigger') AS version
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal AND pg_table_is_visible(c.oid) AND t.tgname = ANY($1::text[])`,
    [PUBSUB_TRIGGERS.map((t) => t.name)],
  );
  const installed = new Map(rows.map((r) => [`${r.tbl}.${r.name}`, r.version]));
  for (const trigger of PUBSUB_TRIGGERS) {
    const key = `${trigger.table}.${trigger.name}`;
    const exists = installed.has(key);
    if (exists && installed.get(key) === PUBSUB_TRIGGER_VERSION) continue;
    try {
      await client.query(recreateTriggerSql(trigger));
      console.info(`[chat-pubsub] trigger ${trigger.name} ${exists ? "updated" : "created"} (${PUBSUB_TRIGGER_VERSION})`);
    } catch (err) {
      if (!exists) throw err;
      console.warn(`[chat-pubsub] kept existing trigger ${trigger.name}, refresh failed: ${errorMessage(err)}`);
    }
  }
}

function startConnect(): Promise<void> {
  state.ready = connect().catch((err) => {
    state.ready = null;
    console.error("[chat-pubsub] connect failed:", errorMessage(err));
    scheduleReconnect();
    throw err;
  });
  return state.ready;
}

/**
 * Lazily (re)establish the shared LISTEN connection. Idempotent. While a
 * backoff reconnect is pending, callers wait for that attempt — every layout
 * render / SSE request must not trigger an immediate reconnect of its own.
 */
export function ensureChatPubSub(): Promise<void> {
  if (state.ready) return state.ready;
  if (state.reconnectTimer && state.nextAttempt) return state.nextAttempt.promise;
  return startConnect();
}

// ─── Subscriptions ──────────────────────────────────────────

function addTo<T>(set: Set<T>, fn: T): () => void {
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

export function subscribe(fn: Subscriber): () => void {
  return addTo(state.subscribers, fn);
}

export function subscribeNotifications(fn: NotificationSubscriber): () => void {
  return addTo(state.notifSubscribers, fn);
}

/** Called after every successful (re)connect of the LISTEN client. */
export function subscribeResync(fn: ResyncSubscriber): () => void {
  return addTo(state.resyncSubscribers, fn);
}

// ─── Channel visibility caches ──────────────────────────────

/**
 * Channel IDs the user is a member of. Cached in process memory, invalidated by
 * `membership_changed`; the loader hits the DB on a miss.
 */
export async function getUserChannels(
  userId: string,
  loader: (userId: string) => Promise<string[]>,
): Promise<Set<string>> {
  const cached = state.memberships.get(userId);
  if (cached) return cached;
  const epoch = `${state.cacheEpoch}:${state.membershipEpochs.get(userId) ?? 0}`;
  const set = new Set(await loader(userId));
  // Only cache if nothing invalidated this user while the query was in flight.
  if (epoch === `${state.cacheEpoch}:${state.membershipEpochs.get(userId) ?? 0}`) {
    if (state.memberships.size >= MAX_MEMBERSHIP_CACHE) {
      const oldest = state.memberships.keys().next().value;
      if (oldest !== undefined) state.memberships.delete(oldest);
    }
    state.memberships.set(userId, set);
  }
  return set;
}

/** IDs of PUBLIC channels, cached until the next `channel_changed` / reconnect. */
export async function getPublicChannels(loader: () => Promise<string[]>): Promise<Set<string>> {
  if (state.publicChannels) return state.publicChannels;
  const epoch = state.cacheEpoch;
  const set = new Set(await loader());
  if (epoch === state.cacheEpoch) state.publicChannels = set;
  return set;
}
