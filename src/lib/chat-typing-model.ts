// Chỉ báo "đang soạn…" trong chat: bot (vd Trợ lý) báo đang làm gì trong lúc người nhắn chờ trả lời. THUẦN — có test.
// Dùng chung mọi bot: bot gửi trạng thái có sẵn hoặc tự đặt chữ (POST /api/agent/v1/inbox/:channelId/typing), server phát qua realtime
// (pg NOTIFY chat_event → SSE), khung chat hiện "<tên> đang soạn…" + 3 chấm. Không lưu DB; tự tắt sau TYPING_TTL_MS hoặc khi tin
// của người đó tới.

/** Chỉ báo tự tắt nếu không được báo lại trong khoảng này (bot gửi lại ~20 s / lần khi còn đang làm). */
export const TYPING_TTL_MS = 30_000;
export const TYPING_LABEL_MAX = 60;

export const TYPING_STATUS_LABEL = {
  thinking: "đang suy nghĩ",
  reading: "đang xem số liệu",
  composing: "đang soạn",
} as const;

export type TypingStatus = keyof typeof TYPING_STATUS_LABEL | "off";

const isTypingStatus = (v: unknown): v is TypingStatus => v === "off" || (typeof v === "string" && v in TYPING_STATUS_LABEL);

/** Chữ hiện sau tên (`label` bot tự đặt ưu tiên hơn chữ mặc định của `status`); `off` → null (tắt). Sai → Error. */
export function resolveTypingLabel(input: { status?: unknown; label?: unknown }): string | null {
  if (input.status !== undefined && !isTypingStatus(input.status)) throw new Error("status phải là thinking / reading / composing / off");
  if (input.status === "off") return null;
  const custom = typeof input.label === "string" ? input.label.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, TYPING_LABEL_MAX) : "";
  if (custom) return custom;
  if (input.status) return TYPING_STATUS_LABEL[input.status];
  throw new Error("Cần status hoặc label");
}

export interface TypingEvent {
  type: "chat_typing";
  channelId: string;
  userId: string;
  name: string;
  /** null = tắt chỉ báo. */
  label: string | null;
  ttlMs: number;
}

export interface TypingEntry {
  userId: string;
  name: string;
  label: string;
  expiresAt: number;
}

/** State mới sau 1 sự kiện (không sửa `entries`). */
export function applyTypingEvent(entries: readonly TypingEntry[], event: TypingEvent, now: number): TypingEntry[] {
  const others = entries.filter((e) => e.userId !== event.userId);
  if (event.label === null) return others;
  return [...others, { userId: event.userId, name: event.name, label: event.label, expiresAt: now + event.ttlMs }];
}

export const nextTypingExpiry = (entries: readonly TypingEntry[]): number | null =>
  entries.length === 0 ? null : Math.min(...entries.map((e) => e.expiresAt));
