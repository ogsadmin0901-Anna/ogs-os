// Thông báo đẩy Web Push (OGS-266) — luật THUẦN (không db, không web-push), dùng chung máy chủ + giao diện. Test: web-push-model.test.ts.
// - Loại thông báo trong app nào được đẩy lên điện thoại (Giao việc, Hạn việc, Duyệt / yêu cầu sửa, Góp ý mới cho CEO/Admin).
// - Tin Chat nào được đẩy: tin riêng, tin nhóm có nhắc tên mình (cùng luật popup — desktop-notify-rules.ts).
// - Giờ yên lặng (giờ Việt Nam, qua đêm được): trong khung này không gửi, không gửi bù.
// - Nội dung: "X nhắn bạn" + 1 dòng ≤ 80 ký tự; space HR / FIN chỉ câu chung; không bao giờ có số tiền.
// Công tắc nhóm (Giao việc / Hạn việc / Chat) dùng chung trang Thông báo V6.3 — xem notification-model.ts.

import { z } from "zod";
import { messagePreview, previewText, type AttachmentLike, type ChatNotifyReason } from "@/lib/desktop-notify-rules";
import { ALL_DUE_TYPES, ASSIGN_TYPES, TASK_REVIEW_REQUEST_TYPE } from "@/lib/notifications/notification-model";
import { FEEDBACK_REPLY_TYPE, FEEDBACK_STATUS_TYPE, FEEDBACK_SUBMITTED_TYPE } from "@/lib/feedback-box-model";
import { chatPushReason, type ChatPushCandidate, type ChatPushMessage } from "@/lib/push/chat-push-model";

// ---------- Cấu hình VAPID (biến môi trường máy chủ) ----------

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Khoá VAPID dạng base64url (không đệm "="). */
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * Đọc VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT. Thiếu / sai dạng → null (máy chủ bỏ qua push). Subject phải là "mailto:…"
 * (hoặc https://…) theo chuẩn VAPID.
 */
export function parseVapidConfig(env: Readonly<Record<string, string | undefined>>): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey || !privateKey || !subject) return null;
  if (!BASE64URL.test(publicKey) || !BASE64URL.test(privateKey)) return null;
  if (!/^mailto:\S+@\S+$/i.test(subject) && !/^https:\/\/\S+$/i.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

// ---------- Đăng ký thiết bị ----------

export const WEB_PUSH_ENDPOINT_MAX = 2048;
/** Tối đa bấy nhiêu máy / người — quá thì xoá máy dùng lâu nhất (tránh rác khi trình duyệt cấp endpoint mới liên tục). */
export const WEB_PUSH_MAX_DEVICES_PER_USER = 20;

/** Máy chủ push được nhận: Google (Chrome / Android) và Apple (Safari / iPhone). Firefox, Edge… không bật được (chặn SSRF). */
const GOOGLE_PUSH_HOST = "fcm.googleapis.com";
const APPLE_PUSH_SUFFIX = ".push.apple.com";
export const UNSUPPORTED_PUSH_SERVICE =
  "Trình duyệt này chưa hỗ trợ thông báo đẩy của Ogs OS — dùng Chrome (Android / máy tính) hoặc Safari (iPhone đã thêm vào màn hình chính)";

/**
 * Địa chỉ đăng ký hợp lệ: https, cổng mặc định, không kèm tên / mật khẩu, máy chủ là fcm.googleapis.com hoặc *.push.apple.com.
 * Dùng cả lúc đăng ký (API) lẫn lúc gửi (bỏ + xoá đăng ký cũ không đạt).
 */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (typeof endpoint !== "string" || endpoint.length > WEB_PUSH_ENDPOINT_MAX || /\s/.test(endpoint)) return false;
  if (!/^https:\/\//i.test(endpoint)) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === GOOGLE_PUSH_HOST) return true;
  return host.endsWith(APPLE_PUSH_SUFFIX) && host.length > APPLE_PUSH_SUFFIX.length && /^[a-z0-9.-]+$/.test(host);
}

export const webPushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .max(WEB_PUSH_ENDPOINT_MAX)
    .refine(isAllowedPushEndpoint, UNSUPPORTED_PUSH_SERVICE),
  keys: z.object({
    p256dh: z.string().trim().min(1).max(255).regex(BASE64URL, "Khoá đăng ký thông báo không hợp lệ"),
    auth: z.string().trim().min(1).max(255).regex(BASE64URL, "Khoá đăng ký thông báo không hợp lệ"),
  }),
});

export type WebPushSubscriptionInput = z.infer<typeof webPushSubscriptionSchema>;

/** User agent lưu kèm (chỉ để người dùng / quản trị nhận ra máy) — cắt 500 ký tự. */
export function cleanUserAgent(ua: unknown): string | null {
  if (typeof ua !== "string") return null;
  const v = ua.replace(/[\u0000-\u001f]/g, " ").trim();
  return v ? v.slice(0, 500) : null;
}

/** Máy chủ push trả 404 / 410 → đăng ký đã hết hạn, xoá. */
export const isGoneStatus = (status: number | null | undefined): boolean => status === 404 || status === 410;

/** Tài khoản Agent (bot, vai trò SYSTEM) không bao giờ nhận push. */
export const isAgentRole = (role: string | null | undefined): boolean => role === "SYSTEM";

// ---------- Giờ yên lặng ----------

const QUIET_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const QUIET_HOURS_MSG = {
  invalid: "Giờ yên lặng phải theo dạng giờ:phút, vd 22:00",
  both: "Nhập đủ giờ bắt đầu và giờ kết thúc, hoặc để trống cả hai",
  same: "Giờ bắt đầu và giờ kết thúc phải khác nhau",
} as const;

export type QuietHoursParse = { ok: true; start: string | null; end: string | null } | { ok: false; error: string };

/** "7:05" / "07:05" → "07:05"; trống → null; sai → undefined. */
export function normalizeQuietTime(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (v === "") return null;
  const padded = /^\d:\d{2}$/.test(v) ? `0${v}` : v;
  return QUIET_TIME.test(padded) ? padded : undefined;
}

/** Giờ yên lặng người dùng gửi lên: cả hai trống (= tắt) hoặc cả hai đúng dạng và khác nhau. */
export function parseQuietHours(start: unknown, end: unknown): QuietHoursParse {
  const s = normalizeQuietTime(start);
  const e = normalizeQuietTime(end);
  if (s === undefined || e === undefined) return { ok: false, error: QUIET_HOURS_MSG.invalid };
  if ((s === null) !== (e === null)) return { ok: false, error: QUIET_HOURS_MSG.both };
  if (s !== null && s === e) return { ok: false, error: QUIET_HOURS_MSG.same };
  return { ok: true, start: s, end: e };
}

const VN_OFFSET_MIN = 7 * 60;
const DAY_MIN = 24 * 60;

const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Phút trong ngày theo giờ Việt Nam (UTC+7, không đổi giờ mùa hè). */
export function vnMinuteOfDay(now: Date): number {
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMin + VN_OFFSET_MIN) % DAY_MIN;
}

/**
 * Đang trong giờ yên lặng không. Bắt đầu tính, kết thúc không tính ([start, end)). Bắt đầu > kết thúc = qua đêm (22:00 → 07:00).
 * Thiếu 1 trong 2, sai dạng hoặc bằng nhau → không dùng (false).
 */
export function inQuietHours(start: string | null | undefined, end: string | null | undefined, now: Date): boolean {
  if (!start || !end || !QUIET_TIME.test(start) || !QUIET_TIME.test(end) || start === end) return false;
  const m = vnMinuteOfDay(now);
  const s = minutesOf(start);
  const e = minutesOf(end);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

// ---------- Thông báo nào được đẩy ----------

/** Loại chi tiết "việc bị yêu cầu sửa" (task-approval-server.ts / approval-server.ts). */
export const TASK_REVIEW_CHANGES_TYPE = "task_review_changes";
/** Loại chi tiết "góp ý mới cho CEO/Admin" — OGS-265 tạo qua createNotifications (lib/feedback-box.ts); push tự đi theo, không có code gửi riêng. */
export { FEEDBACK_SUBMITTED_TYPE };
/** OGS-326: trả lời trong luồng góp ý + góp ý đổi trạng thái (Không làm / Đã duyệt / Đã xong) — tạo qua createNotifications (lib/feedback-thread.ts). */
export { FEEDBACK_REPLY_TYPE, FEEDBACK_STATUS_TYPE };

/**
 * Loại thông báo trong app có đẩy lên điện thoại: được giao việc, sắp tới hạn / nhắc việc / follow-up việc đang chờ (OGS-311), gửi mình
 * duyệt, bị yêu cầu sửa, góp ý mới.
 * Loại khác (bình luận, kết quả duyệt, tin hệ thống…) chỉ có trong app.
 */
export const WEB_PUSH_NOTIFICATION_TYPES: readonly string[] = [
  ...ASSIGN_TYPES,
  ...ALL_DUE_TYPES,
  TASK_REVIEW_REQUEST_TYPE,
  TASK_REVIEW_CHANGES_TYPE,
  FEEDBACK_SUBMITTED_TYPE,
  FEEDBACK_REPLY_TYPE,
  FEEDBACK_STATUS_TYPE,
];

export const isWebPushNotificationType = (type: string): boolean => WEB_PUSH_NOTIFICATION_TYPES.includes(type);

/** Tin Chat được đẩy: tin riêng + được nhắc tên (kể cả @all khi là thành viên). Tin nhóm thường / trả lời luồng: không. */
export const WEB_PUSH_CHAT_REASONS: readonly ChatNotifyReason[] = ["dm", "mention"];

export const isWebPushChatReason = (reason: ChatNotifyReason | null | undefined): reason is ChatNotifyReason =>
  !!reason && WEB_PUSH_CHAT_REASONS.includes(reason);

// ---------- Space nhạy cảm ----------

/** Space HR / FIN: loại space "HR & FIN" (OGS-148) hoặc space có mã HR / FIN. */
export function isSensitiveSpace(space: { type?: string | null; key?: string | null } | null | undefined): boolean {
  if (!space) return false;
  if (space.type === "HR_FIN") return true;
  const key = space.key?.trim().toUpperCase();
  return key === "HR" || key === "FIN";
}

// ---------- Nội dung ----------

export const WEB_PUSH_LINE_MAX = 80;
export const SENSITIVE_CHAT_TITLE = "Bạn có tin nhắn mới";
export const SENSITIVE_WORK_TITLE = "Bạn có việc mới";
export const WEB_PUSH_ICON = "/pwa-192.png";
const MONEY_MASK = "•••";

const CURRENCY_AFTER = "(?:đ|₫|vnđ|vnd|đồng|dong|k|nghìn|ngàn|tr|triệu|trieu|củ|tỷ|tỉ|ty|usd|eur|\\$|€)";
const MONEY_PATTERNS: readonly RegExp[] = [
  // $1,200 / € 50 / ₫500.000
  /[$€£₫]\s?\d[\d.,]*/gu,
  // 1.500.000đ / 2,5 triệu / 300k / 10 USD
  new RegExp(`\\d[\\d.,]*\\s?${CURRENCY_AFTER}(?![\\p{L}\\p{N}])`, "giu"),
  // 1.500.000 / 2,000,000 (có dấu phân cách hàng nghìn)
  /(?<![\p{L}\p{N}])\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?(?![\p{L}\p{N}])/gu,
  // 1500000 (từ 5 chữ số liền, không dính chữ / gạch — mã việc TASK-0012 giữ nguyên)
  /(?<![\p{L}\p{N}\-_/])\d{5,}(?![\p{L}\p{N}])/gu,
];

/** Che mọi chỗ trông như số tiền (spec: push không bao giờ có số tiền). */
export function redactMoney(text: string): string {
  return MONEY_PATTERNS.reduce((acc, re) => acc.replace(re, MONEY_MASK), text);
}

/** 1 dòng ngắn: bỏ HTML / markdown, che số tiền, ≤ `max` ký tự. */
export function pushLine(text: string | null | undefined, max = WEB_PUSH_LINE_MAX): string {
  return previewText(redactMoney(previewText(text, 2000)), max);
}

/** Dữ liệu gửi cho service worker (public/sw.js đọc đúng các trường này). */
export interface WebPushPayload {
  title: string;
  body: string;
  /** Đường dẫn nội bộ mở khi bấm vào. */
  url: string;
  /** Cùng tag → thay thông báo cũ (cùng tag với popup desktop-notify để không hiện 2 lần). */
  tag: string;
  icon: string;
  renotify?: boolean;
}

/** Link nội bộ ("/…", không phải "//host" hay "/\host"); còn lại → trang Thông báo. */
export function pushUrlOf(link: string | null | undefined): string {
  return link && /^\/(?![/\\])/.test(link) ? link : "/notifications";
}

export interface NotificationPushInput {
  id?: string | null;
  type: string;
  title: string;
  message: string;
  link?: string | null;
  workItemId?: string | null;
  /** Việc thuộc space HR / FIN → chỉ câu chung. */
  sensitive: boolean;
}

/** Push cho 1 thông báo trong app: tiêu đề + 1 dòng (đã che số tiền); HR / FIN → "Bạn có việc mới", không có dòng nội dung. */
export function buildNotificationWebPush(input: NotificationPushInput): WebPushPayload {
  const url = pushUrlOf(input.link);
  const tag = input.id ? `notif:${input.id}` : `notif:${input.type}:${input.workItemId ?? url}`;
  if (input.sensitive) return { title: SENSITIVE_WORK_TITLE, body: "", url, tag, icon: WEB_PUSH_ICON };
  return {
    title: pushLine(input.title) || SENSITIVE_WORK_TITLE,
    body: pushLine(input.message),
    url,
    tag,
    icon: WEB_PUSH_ICON,
  };
}

export interface ChatWebPushInput {
  channelId: string;
  channelName: string | null;
  /** "DM" | "PRIVATE" | "PUBLIC" */
  channelType: string;
  content: string;
  attachments?: readonly AttachmentLike[] | null;
  authorName: string | null;
  reason: ChatNotifyReason;
  /** Kênh gắn dự án thuộc space HR / FIN → chỉ câu chung. */
  sensitive: boolean;
}

/**
 * Push cho 1 tin Chat: "Thu Trang nhắn bạn" (tin riêng) / "Thu Trang nhắc bạn · #kênh" (nhóm) + đầu tin (≤ 80 ký tự, che số tiền).
 * HR / FIN → "Bạn có tin nhắn mới", không có dòng nội dung. Bấm vào mở /chat/<kênh>.
 */
export function buildChatWebPush(input: ChatWebPushInput): WebPushPayload {
  const url = `/chat/${encodeURIComponent(input.channelId)}`;
  const base = { url, tag: `chat:${input.channelId}`, icon: WEB_PUSH_ICON, renotify: true };
  if (input.sensitive) return { ...base, title: SENSITIVE_CHAT_TITLE, body: "" };
  const name = previewText(input.authorName, 40) || "Người dùng";
  const channel = input.channelType !== "DM" && input.channelName ? ` · #${previewText(input.channelName, 30)}` : "";
  const title = input.channelType === "DM" ? `${name} nhắn bạn` : `${name} nhắc bạn${channel}`;
  return { ...base, title: pushLine(title), body: pushLine(messagePreview(input.content, input.attachments)) };
}

export interface ChatWebPushCandidate extends ChatPushCandidate {
  /** Công tắc "Chat" của trang Thông báo (tắt → không đẩy). */
  chatEnabled: boolean;
}

/**
 * Ai nhận push cho tin Chat `msg`: mỗi người 1 lần, bỏ người gửi, bỏ người tắt "Chat", chỉ tin riêng / được nhắc tên. Lọc quyền khu
 * Dự án, tài khoản Agent và giờ yên lặng làm ở máy chủ (chat-web-push.ts / web-push.ts).
 */
export function planChatWebPush(
  msg: ChatPushMessage,
  candidates: readonly ChatWebPushCandidate[],
  sensitive: boolean,
): { userId: string; payload: WebPushPayload }[] {
  const seen = new Set<string>();
  const plan: { userId: string; payload: WebPushPayload }[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.userId) || candidate.userId === msg.author.id) continue;
    seen.add(candidate.userId);
    if (!candidate.chatEnabled) continue;
    const reason = chatPushReason(msg, candidate);
    if (!isWebPushChatReason(reason)) continue;
    plan.push({
      userId: candidate.userId,
      payload: buildChatWebPush({
        channelId: msg.channelId,
        channelName: msg.channelName,
        channelType: msg.channelType,
        content: msg.content,
        attachments: msg.attachments,
        authorName: msg.author.name,
        reason,
        sensitive,
      }),
    });
  }
  return plan;
}

// ---------- Trạng thái của máy đang dùng (thẻ "Thông báo trên điện thoại") ----------

export type WebPushDeviceStatus = "notConfigured" | "unsupported" | "needInstall" | "blocked" | "on" | "off";

export interface WebPushDeviceFacts {
  /** Máy chủ đã đặt khoá VAPID. */
  configured: boolean;
  ios: boolean;
  /** Đang mở từ biểu tượng ngoài màn hình chính. */
  standalone: boolean;
  /** Trình duyệt có service worker + PushManager + Notification. */
  hasPush: boolean;
  permission: NotificationPermission | "unsupported";
  /** Máy đã đăng ký và đăng ký thuộc người đang đăng nhập. */
  subscribed: boolean;
}

/**
 * iPhone chưa thêm vào màn hình chính → hướng dẫn cài (Safari thường không có Web Push). iPhone đã cài mà vẫn không có PushManager
 * (bản cũ hơn 16.4) / trình duyệt không hỗ trợ → "unsupported". Quyền bị chặn → "blocked" (hướng dẫn mở lại).
 */
export function webPushDeviceStatus(f: WebPushDeviceFacts): WebPushDeviceStatus {
  if (!f.configured) return "notConfigured";
  if (f.ios && !f.standalone) return "needInstall";
  if (!f.hasPush || f.permission === "unsupported") return "unsupported";
  if (f.permission === "denied") return "blocked";
  return f.permission === "granted" && f.subscribed ? "on" : "off";
}

/** Khoá VAPID base64url → mảng byte cho pushManager.subscribe. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
