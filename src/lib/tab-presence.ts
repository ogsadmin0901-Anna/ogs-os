/**
 * Cross-tab "what is the user looking at" — lets the realtime leader tab (the
 * one that shows desktop popups, src/lib/realtime-client.ts) skip a popup for a
 * chat channel the user is reading right now in ANOTHER tab.
 *
 * Every tab announces { channelId, active } over a per-user BroadcastChannel,
 * where active = visible AND focused (at most one tab of the browser at a time).
 * An active tab re-announces every HEARTBEAT_MS (visible tabs are not timer-
 * throttled); a peer state older than STALE_MS counts as inactive, so a crashed
 * tab can never mute a channel forever. A tab joining asks the others to
 * re-announce; a tab leaving (pagehide) withdraws its state.
 *
 * No BroadcastChannel → only this tab's own state is known (the realtime client
 * then runs one stream per tab anyway).
 */

export interface TabView {
  /** Chat channel open in this tab (/chat/<id>), or null. */
  channelId: string | null;
  /** Visible AND focused. */
  active: boolean;
}

type PresenceMessage =
  | { kind: "state"; userId: string; tabId: string; channelId: string | null; active: boolean }
  | { kind: "gone"; userId: string; tabId: string }
  | { kind: "query"; userId: string };

const HEARTBEAT_MS = 10_000;
const STALE_MS = 30_000;

const presenceBusName = (userId: string) => `arena-tab-presence:${userId}`;

function parseMessage(data: unknown): PresenceMessage | null {
  if (!data || typeof data !== "object") return null;
  const { kind, userId, tabId, channelId, active } = data as Record<string, unknown>;
  if (typeof userId !== "string") return null;
  if (kind === "query") return { kind, userId };
  if (typeof tabId !== "string") return null;
  if (kind === "gone") return { kind, userId, tabId };
  if (kind === "state" && typeof active === "boolean" && (channelId === null || typeof channelId === "string")) {
    return { kind, userId, tabId, channelId, active };
  }
  return null;
}

type ActiveListener = (channelId: string) => void;

class TabPresence {
  readonly tabId = Math.random().toString(36).slice(2);
  private bus: BroadcastChannel | null = null;
  private local: TabView = { channelId: null, active: false };
  private peers = new Map<string, TabView & { at: number }>();
  private listeners = new Set<ActiveListener>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  constructor(readonly userId: string) {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      this.bus = new BroadcastChannel(presenceBusName(userId));
    } catch (err) {
      console.warn("[tab-presence] BroadcastChannel unavailable:", err);
      return;
    }
    this.bus.onmessage = (e: MessageEvent) => this.onMessage(e.data);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    this.post({ kind: "query", userId });
  }

  /** This tab's state changed (navigation, visibility, focus). */
  setLocal(view: TabView): void {
    const prev = this.local;
    this.local = view;
    if (prev.channelId !== view.channelId || prev.active !== view.active) this.announce();
    if (view.active && view.channelId && !(prev.active && prev.channelId === view.channelId)) this.fireActive(view.channelId);
    if (view.active && !this.heartbeat) this.heartbeat = setInterval(() => this.announce(), HEARTBEAT_MS);
    if (!view.active && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  /** The channel is open in a visible + focused tab of this browser (this one or another). */
  isChannelActive(channelId: string, now = Date.now()): boolean {
    if (this.local.active && this.local.channelId === channelId) return true;
    for (const peer of this.peers.values()) {
      if (peer.active && peer.channelId === channelId && now - peer.at <= STALE_MS) return true;
    }
    return false;
  }

  /** Called when a channel becomes active in any tab (close its popup, reset its burst). */
  onChannelActive(listener: ActiveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.post({ kind: "gone", userId: this.userId, tabId: this.tabId });
    this.bus?.close();
    this.bus = null;
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("pageshow", this.onPageShow);
    this.listeners.clear();
    this.peers.clear();
  }

  private onMessage(data: unknown): void {
    const msg = parseMessage(data);
    if (!msg || msg.userId !== this.userId) return;
    if (msg.kind === "query") return this.announce();
    if (msg.kind === "gone") {
      this.peers.delete(msg.tabId);
      return;
    }
    const prev = this.peers.get(msg.tabId);
    this.peers.set(msg.tabId, { channelId: msg.channelId, active: msg.active, at: Date.now() });
    const becameActive = msg.active && msg.channelId && !(prev?.active && prev.channelId === msg.channelId);
    if (becameActive) this.fireActive(msg.channelId!);
  }

  private fireActive(channelId: string): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(channelId);
      } catch (err) {
        console.error("[tab-presence] listener failed:", err);
      }
    }
  }

  private announce(): void {
    const { channelId, active } = this.local;
    this.post({ kind: "state", userId: this.userId, tabId: this.tabId, channelId, active });
  }

  private onPageHide = (): void => this.post({ kind: "gone", userId: this.userId, tabId: this.tabId });

  /** Restored from the back/forward cache → re-join. */
  private onPageShow = (e: PageTransitionEvent): void => {
    if (!e.persisted) return;
    this.announce();
    this.post({ kind: "query", userId: this.userId });
  };

  private post(message: PresenceMessage): void {
    try {
      this.bus?.postMessage(message);
    } catch (err) {
      console.warn("[tab-presence] broadcast failed:", err);
    }
  }
}

let instance: TabPresence | null = null;

/** The page-wide presence tracker of `userId` (an account switch replaces it). */
export function getTabPresence(userId: string): TabPresence {
  if (instance && instance.userId !== userId) {
    instance.destroy();
    instance = null;
  }
  instance ??= new TabPresence(userId);
  return instance;
}
