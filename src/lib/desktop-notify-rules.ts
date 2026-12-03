/**
 * Desktop notifications — PURE rules (no DOM, no storage): which realtime
 * events become an OS popup and what the popup says. The browser side lives in
 * ./desktop-notify.ts (Notification API) and <DesktopNotifier/> (leader tab).
 *
 *   - Never for the user's own messages, never while the channel is open in a
 *     visible + focused tab (`channelActive`).
 *   - DM → `dm`; @mention of the user → `mention` (any visible channel);
 *     a thread reply in a thread the user started / replied in → `thread`
 *     (rides the `mention` switch); a top-level message in a channel the user
 *     is a MEMBER of → `group`. Public channels the user never joined: only mentions.
 *   - Bursts in one channel within COALESCE_WINDOW_MS collapse into one popup
 *     ("3 tin nhắn mới", tag per channel → the OS replaces it).
 */

export interface DesktopNotifySettings {
  /** Master switch for this device. */
  enabled: boolean;
  dm: boolean;
  mention: boolean;
  /** Top-level messages in groups / channels the user is a member of. */
  group: boolean;
  /** System notifications (bell). */
  system: boolean;
  sound: boolean;
}

export const DEFAULT_DESKTOP_NOTIFY_SETTINGS: Readonly<DesktopNotifySettings> = Object.freeze({
  enabled: true,
  dm: true,
  mention: true,
  group: true,
  system: true,
  sound: true,
});

const SETTING_KEYS = Object.keys(DEFAULT_DESKTOP_NOTIFY_SETTINGS) as (keyof DesktopNotifySettings)[];

/** Untrusted stored JSON → full settings (unknown / non-boolean fields fall back to the defaults). */
export function parseDesktopNotifySettings(raw: unknown): DesktopNotifySettings {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const entries = SETTING_KEYS.map((key) => {
    const value = source[key];
    return [key, typeof value === "boolean" ? value : DEFAULT_DESKTOP_NOTIFY_SETTINGS[key]] as const;
  });
  return Object.fromEntries(entries) as unknown as DesktopNotifySettings;
}

export type ChatNotifyReason = "dm" | "mention" | "thread" | "group";

export interface ChatMessageFacts {
  authorId: string;
  /** "DM" | "PRIVATE" | "PUBLIC" */
  channelType: string;
  isMember: boolean;
  parentId: string | null;
  content: string;
  /** Thread reply: users who started / replied in the thread (server-hydrated, optional). */
  threadUserIds?: readonly string[];
}

export interface NotifyViewer {
  userId: string;
  name: string | null;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Chat mentions are plain text `@Full Name` (the composer inserts `@${user.name} `).
 * Case-insensitive, Unicode-aware; `@Lan` does not match `@Lana`, `a@Lan` (email-like) does not count.
 */
export function mentionsUser(content: string, name: string | null | undefined): boolean {
  const target = name?.normalize("NFC").trim();
  if (!target || !content) return false;
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])@${escapeRegExp(target)}(?![\\p{L}\\p{N}_])`, "iu");
  return pattern.test(content.normalize("NFC"));
}

/** Từ khoá nhắc cả kênh (gõ trong ô soạn tin) — @all (và bí danh quen tay từ Slack / Teams). */
export const MENTION_ALL_KEYWORDS = ["all", "everyone", "channel"] as const;

/** Tin có `@all` (hoặc @everyone / @channel): nhắc MỌI thành viên của kênh. Cùng biên từ như mentionsUser. */
export function mentionsAll(content: string): boolean {
  if (!content) return false;
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])@(${MENTION_ALL_KEYWORDS.join("|")})(?![\\p{L}\\p{N}_])`, "iu");
  return pattern.test(content.normalize("NFC"));
}

/** Why this chat message should pop up for `viewer`, or null when it must not. */
export function chatNotifyReason(
  msg: ChatMessageFacts,
  viewer: NotifyViewer,
  settings: DesktopNotifySettings,
  channelActive: boolean,
): ChatNotifyReason | null {
  if (!settings.enabled || channelActive) return null;
  if (msg.authorId === viewer.userId) return null;
  if (msg.channelType === "DM") return settings.dm && msg.isMember ? "dm" : null;
  if (settings.mention && mentionsUser(msg.content, viewer.name)) return "mention";
  // @all chỉ cho THÀNH VIÊN kênh (kênh công khai: người chưa tham gia không bị nhắc).
  if (settings.mention && msg.isMember && mentionsAll(msg.content)) return "mention";
  if (msg.parentId) return settings.mention && !!msg.threadUserIds?.includes(viewer.userId) ? "thread" : null;
  return settings.group && msg.isMember ? "group" : null;
}

// ─── Preview text ───────────────────────────────────────────

export const PREVIEW_MAX_CHARS = 120;

const ENTITIES: Readonly<Record<string, string>> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** Plain one-line preview: HTML tags + common markdown removed, whitespace collapsed, ≤ `max` characters. */
export function previewText(content: string | null | undefined, max = PREVIEW_MAX_CHARS): string {
  if (!content) return "";
  const plain = content
    .replace(/<[^>]*>/g, " ")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(plain);
  return chars.length <= max ? plain : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

export interface AttachmentLike {
  kind: string;
}

const KIND_NOUN: Readonly<Record<string, string>> = { IMAGE: "ảnh", VIDEO: "video", FILE: "tệp" };

/** "đã gửi ảnh" / "đã gửi 3 ảnh" / "đã gửi video" / "đã gửi tệp" (mixed kinds → tệp). Empty when no files. */
export function attachmentPreview(attachments: readonly AttachmentLike[] | null | undefined): string {
  if (!attachments?.length) return "";
  const kinds = new Set(attachments.map((a) => a.kind));
  const noun = kinds.size === 1 ? (KIND_NOUN[attachments[0].kind] ?? "tệp") : "tệp";
  return attachments.length === 1 ? `đã gửi ${noun}` : `đã gửi ${attachments.length} ${noun}`;
}

export function messagePreview(content: string, attachments?: readonly AttachmentLike[] | null): string {
  return previewText(content) || attachmentPreview(attachments) || "Tin nhắn mới";
}

// ─── Coalescing ─────────────────────────────────────────────

export const COALESCE_WINDOW_MS = 10_000;

export interface CoalesceSlot {
  count: number;
  /** Time of the latest message in the burst. */
  lastAt: number;
  /** Distinct author names in the burst, in arrival order. */
  authors: readonly string[];
}

export type CoalesceState = Readonly<Record<string, CoalesceSlot>>;

/**
 * Add one message to the burst of `key` (sliding window: the burst continues
 * while messages arrive within `windowMs` of the previous one). Returns a new
 * state (stale bursts pruned) and the burst after this message.
 */
export function coalesce(
  state: CoalesceState,
  key: string,
  author: string,
  now: number,
  windowMs = COALESCE_WINDOW_MS,
): { state: CoalesceState; slot: CoalesceSlot } {
  const fresh = Object.entries(state).filter(([k, slot]) => k !== key && now - slot.lastAt <= windowMs);
  const prev = state[key];
  const continues = !!prev && now - prev.lastAt <= windowMs;
  const slot: CoalesceSlot = continues
    ? { count: prev.count + 1, lastAt: now, authors: prev.authors.includes(author) ? prev.authors : [...prev.authors, author] }
    : { count: 1, lastAt: now, authors: [author] };
  return { state: { ...Object.fromEntries(fresh), [key]: slot }, slot };
}

/** Forget the burst of `key` (the channel was just looked at). */
export function dropCoalesce(state: CoalesceState, key: string): CoalesceState {
  if (!(key in state)) return state;
  return Object.fromEntries(Object.entries(state).filter(([k]) => k !== key));
}

// ─── Popup content ──────────────────────────────────────────

export const APP_NOTIFY_ICON = "/icon-192.png";

export interface DesktopPopup {
  title: string;
  body: string;
  tag: string;
  url: string;
  icon: string;
  renotify: boolean;
}

export const chatNotifyTag = (channelId: string): string => `chat:${channelId}`;

/** "(N) " in front of the page title — replaced (or removed at 0) on every update. */
const TITLE_BADGE_RE = /^\(\d+\+?\) /;
const TITLE_BADGE_MAX = 99;

/** Page title with the unread badge applied: "(3) Ogs OS", "(99+) Ogs OS", or the bare title at 0. */
export function badgedTitle(title: string, total: number): string {
  const base = title.replace(TITLE_BADGE_RE, "");
  if (total <= 0) return base;
  return `(${total > TITLE_BADGE_MAX ? `${TITLE_BADGE_MAX}+` : total}) ${base}`;
}

/** /chat/<id> (and nested) → the channel id; anything else → null. */
export function chatChannelIdFromPath(pathname: string | null | undefined): string | null {
  const match = pathname?.match(/^\/chat\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

const isHttpUrl = (url: string | null | undefined): url is string => !!url && /^https?:\/\//i.test(url);

export interface ChatPopupInput {
  channelId: string;
  channelName: string | null;
  channelType: string;
  content: string;
  attachments?: readonly AttachmentLike[] | null;
  author: { name: string | null; avatarUrl?: string | null };
  reason: ChatNotifyReason;
  slot: CoalesceSlot;
}

export function buildChatPopup(input: ChatPopupInput): DesktopPopup {
  const { channelId, channelName, channelType, author, reason, slot } = input;
  const authorName = author.name?.trim() || "Người dùng";
  const isGroup = channelType !== "DM";
  const channelLabel = isGroup && channelName ? `#${channelName}` : "";
  const manyAuthors = slot.authors.length > 1;
  const title = manyAuthors && channelLabel ? channelLabel : channelLabel ? `${authorName} · ${channelLabel}` : authorName;
  const preview = messagePreview(input.content, input.attachments);
  const body = slot.count > 1 ? `${slot.count} tin nhắn mới` : reason === "thread" ? `Trả lời chủ đề: ${preview}` : preview;
  return {
    title,
    body,
    tag: chatNotifyTag(channelId),
    url: `/chat/${encodeURIComponent(channelId)}`,
    icon: !manyAuthors && isHttpUrl(author.avatarUrl) ? author.avatarUrl : APP_NOTIFY_ICON,
    renotify: true,
  };
}

export interface SystemPopupInput {
  notificationId: string;
  title?: string | null;
  message?: string | null;
  link?: string | null;
}

/** Internal path ("/…", not "//host") or http(s) URL; anything else → the notifications page. */
function safeLink(link: string | null | undefined): string {
  if (link && (/^\/(?![/\\])/.test(link) || isHttpUrl(link))) return link;
  return "/notifications";
}

export function buildSystemPopup(input: SystemPopupInput): DesktopPopup {
  return {
    title: previewText(input.title, 80) || "Thông báo mới",
    body: previewText(input.message),
    tag: `notif:${input.notificationId}`,
    url: safeLink(input.link),
    icon: APP_NOTIFY_ICON,
    renotify: false,
  };
}
