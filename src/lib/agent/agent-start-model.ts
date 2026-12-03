// Ô "Agent bắt đầu từ" của việc (owner 2026-11-27 — agent hết hạn mức Claude giữa buổi, cần hẹn giờ cho agent làm): ngày + giờ người hẹn.
// Trống = agent làm ngay như cũ. Có giờ ở tương lai = MỌI bot không thấy việc (GET /pending, việc mới giao, giao thẳng, subtask của việc)
// cho tới giờ đó — không nhận mới, không làm bước kế. Tới giờ là bot thấy lại (long-poll /pending kiểm lại mỗi ~2 s). Subtask theo giờ hẹn
// của việc cha. Khác Start date (chỉ có ngày, dùng cho kế hoạch / Calendar của người). Chỉ người đặt (panel); bot chỉ đọc. Luật thuần ở đây.

import type { Prisma } from "@prisma/client";

/** Nhãn ô trên panel + lịch sử việc. */
export const AGENT_START_LABEL = "Agent bắt đầu từ";
/** Tên trường trong lịch sử việc (task_activity.field). */
export const AGENT_START_ACTIVITY_FIELD = "agentStartAt";

export class AgentStartInputError extends Error {}

/** Giá trị người gửi (ISO, "" / null = bỏ hẹn) → Date | null; sai dạng → AgentStartInputError. THUẦN. */
export function parseAgentStartAt(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new AgentStartInputError("Giờ agent bắt đầu không hợp lệ");
  const text = value.trim();
  if (!text) return null;
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) throw new AgentStartInputError("Giờ agent bắt đầu không hợp lệ");
  return at;
}

/** Việc đang chờ tới giờ hẹn (bot chưa được làm). THUẦN. */
export function isWaitingForStart(at: Date | null, now: Date): boolean {
  return at !== null && at.getTime() > now.getTime();
}

/** Điều kiện Prisma: việc không hẹn giờ hoặc đã tới giờ — bot mới thấy. Subtask: { workItem: agentReadyWhere(now) }. THUẦN. */
export function agentReadyWhere(now: Date): Prisma.WorkItemWhereInput {
  return { OR: [{ agentStartAt: null }, { agentStartAt: { lte: now } }] };
}

const VN_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Chữ ghi lịch sử việc: "27/11/2026 12:30" (giờ Việt Nam); null = bỏ hẹn. THUẦN. */
export function agentStartActivityValue(at: Date | null): string | null {
  if (!at) return null;
  return VN_FORMAT.format(at).replace(",", "");
}
