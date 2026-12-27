import { z } from "zod";
import { isYmd, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import type { WorkItemStatus } from "@prisma/client";

// OGS-311 — "Đang chờ" trên việc: đang chờ ai (người trong OS hoặc tên gõ tay), chờ gì (1 dòng), ngày follow-up. THUẦN (client + server),
// test: work-waiting-model.test.ts. Ghi: src/actions/work-item-waiting.ts · thông báo: src/lib/work-item-reminder.ts · giao diện:
// src/components/work-waiting/.
//  - 3 ô đều tuỳ chọn, không bắt buộc nhập đủ. Chỉ Task / Story / việc thường (không Epic, không việc con).
//  - 1 việc chỉ 1 người được chờ: chọn người trong OS → lưu id + chép tên lúc chọn (người bị xoá khỏi OS vẫn hiện tên); gõ tay → chỉ tên.
//  - Chia nhóm (dùng chung cho chế độ Focus của OGS-310 và nhóm / chip "Hôm nay" hiện có): việc chưa đóng đang chờ, ngày follow-up ≤ hôm
//    nay → "followUp" (vào Hôm nay, nhãn "Follow-up" — xét TRƯỚC nhóm chờ); đang chờ, chưa tới ngày hoặc không có ngày → "waiting" (nhóm
//    "Chờ người khác"). Việc đã đóng / không chờ → null.
//  - Thông báo: 1 lần, từ 09:00 (giờ VN) đúng ngày follow-up, cho người tạo + người làm (bỏ trùng). Quá ngày chỉ đổi màu, không báo lại.
//    Dời ngày → cờ "đã báo" về trống → báo lại vào ngày mới.
//  - "Đã nhận" = xoá cả 3 ô (lịch sử vẫn giữ).

export const WAITING_NAME_MAX = 100;
export const WAITING_WHAT_MAX = 200;
/** Giờ gửi thông báo follow-up (giờ VN) — cùng giờ nhắc hạn (OGS-66). */
export const FOLLOW_UP_HOUR_VN = 9;
/** Loại thông báo follow-up (nhóm "due" — tắt được ở Hồ sơ như nhắc hạn) = WAITING_FOLLOW_UP_TYPE của notification-model.ts. */
export const FOLLOW_UP_NOTIFICATION_TYPE = "waiting_follow_up";
/** Số việc tối đa gửi mỗi lượt quét (phần còn lại lượt sau). */
export const FOLLOW_UP_BATCH = 100;

// i18n-ignore — câu lỗi gốc của máy chủ (bảng dịch: src/i18n/server-error-sources.ts)
export const WAITING_MSG = {
  nameTooLong: "Tên người được chờ tối đa 100 ký tự",
  whatTooLong: "Chờ gì tối đa 200 ký tự",
  dateInvalid: "Ngày follow-up không hợp lệ",
  userNotFound: "Không tìm thấy người được chờ — chọn lại",
  epicNotAllowed: "Nhóm việc chưa dùng được Đang chờ",
} as const;

/** Trạng thái chờ của 1 việc. `name` = tên hiện (người trong OS: tên hiện tại, người đã bị xoá: tên đã lưu). */
export interface WorkWaiting {
  userId: string | null;
  name: string | null;
  what: string | null;
  followUpDate: Ymd | null;
}

export const NO_WAITING: WorkWaiting = { userId: null, name: null, what: null, followUpDate: null };

/** Việc có trạng thái chờ (ít nhất 1 ô có giá trị). */
export function hasWaiting(w: WorkWaiting | null | undefined): w is WorkWaiting {
  return !!w && (!!w.userId || !!w.name || !!w.what || !!w.followUpDate);
}

export type WaitingGroup = "followUp" | "waiting";

/** Nhóm của việc theo trạng thái chờ (xem đầu file). */
export function waitingGroupOf(entry: { status: WorkItemStatus; waiting?: WorkWaiting | null }, today: Ymd): WaitingGroup | null {
  if (isClosedStatus(entry.status) || !hasWaiting(entry.waiting)) return null;
  const date = entry.waiting.followUpDate;
  return date && date <= today ? "followUp" : "waiting";
}

/** Việc đang chờ người khác (chưa đóng, có trạng thái chờ) — bộ lọc "Chờ người khác". */
export const isWaitingEntry = (entry: { status: WorkItemStatus; waiting?: WorkWaiting | null }): boolean =>
  !isClosedStatus(entry.status) && hasWaiting(entry.waiting);

/** Màu ngày follow-up trên nhãn: quá ngày (cảnh báo) · hôm nay · sắp tới · không có ngày. */
export type FollowUpTone = "overdue" | "today" | "upcoming" | "none";

export function followUpTone(w: WorkWaiting | null | undefined, today: Ymd): FollowUpTone {
  const date = w?.followUpDate;
  if (!date) return "none";
  if (date < today) return "overdue";
  return date === today ? "today" : "upcoming";
}

/** "27/12" (cùng năm) / "27/12/2027" (khác năm). */
export function followUpShort(date: Ymd, today: Ymd): string {
  const [y, m, d] = date.split("-");
  return y === today.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/** "27/12/2026" — lịch sử thay đổi. */
export function followUpFull(date: Ymd | null): string | null {
  if (!date) return null;
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

// ---------- Nhập + kiểm ----------

const optionalText = (max: number, message: string) =>
  z
    .string()
    .max(max * 4, message)
    .nullish()
    .transform((v) => (v ?? "").replace(/\s+/g, " ").trim())
    .refine((v) => v.length <= max, message)
    .transform((v) => (v === "" ? null : v));

/** Dữ liệu gửi lên khi đặt / sửa trạng thái chờ (form Tạo việc, chi tiết việc, sửa nhanh). Ô trống = không có. */
export const waitingInputSchema = z.object({
  userId: z.string().trim().max(30).nullish().transform((v) => (v ? v : null)),
  name: optionalText(WAITING_NAME_MAX, WAITING_MSG.nameTooLong),
  what: optionalText(WAITING_WHAT_MAX, WAITING_MSG.whatTooLong),
  followUpDate: z
    .string()
    .nullish()
    .transform((v) => (v ? v.trim() : null))
    .refine((v) => v === null || isYmd(v), WAITING_MSG.dateInvalid),
});

export type WaitingInput = z.input<typeof waitingInputSchema>;
export type WaitingValue = z.output<typeof waitingInputSchema>;

/** Giá trị form → dữ liệu gửi (ô trống → null). */
export function waitingInputOf(form: { userId: string | null; name: string; what: string; followUpDate: string }): WaitingInput {
  return {
    userId: form.userId || null,
    name: form.name.trim() || null,
    what: form.what.trim() || null,
    followUpDate: form.followUpDate || null,
  };
}

// ---------- Dữ liệu DB ----------

/** Cột DB của trạng thái chờ. */
export interface WaitingColumns {
  waitingForUserId: string | null;
  waitingForName: string | null;
  waitingWhat: string | null;
  waitingFollowUpDate: Date | null;
}

const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);
/** Cột @db.Date (Date lúc 00:00 UTC; qua JSON có thể là chuỗi ISO) → "YYYY-MM-DD". */
const ymdOf = (d: Date | string | null | undefined): Ymd | null => {
  if (!d) return null;
  const iso = typeof d === "string" ? d : Number.isNaN(d.getTime()) ? "" : d.toISOString();
  return isYmd(iso.slice(0, 10)) ? iso.slice(0, 10) : null;
};

/** Hàng DB → trạng thái chờ hiện (tên người trong OS hiện tại thắng tên đã lưu). null = không chờ. */
export function waitingOfRow(row: {
  waitingForUserId?: string | null;
  waitingForName?: string | null;
  waitingWhat?: string | null;
  waitingFollowUpDate?: Date | string | null;
  waitingForUser?: { name: string } | null;
}): WorkWaiting | null {
  const w: WorkWaiting = {
    userId: row.waitingForUserId ?? null,
    name: row.waitingForUser?.name ?? row.waitingForName ?? null,
    what: row.waitingWhat ?? null,
    followUpDate: ymdOf(row.waitingFollowUpDate),
  };
  return hasWaiting(w) ? w : null;
}

/**
 * Dữ liệu ghi DB từ giá trị đã kiểm. `user` = người trong OS đã tra (null nếu không chọn / không thấy). Người trong OS → lưu id + chép tên
 * của họ; không → chỉ tên gõ tay. Đổi / xoá ngày follow-up → cờ đã báo về trống.
 */
export function waitingWriteData(
  before: Pick<WaitingColumns, "waitingFollowUpDate">,
  value: WaitingValue,
  user: { id: string; name: string } | null,
): WaitingColumns & { waitingNotifiedAt?: null } {
  const date = value.followUpDate;
  const data: WaitingColumns & { waitingNotifiedAt?: null } = {
    waitingForUserId: user?.id ?? null,
    waitingForName: user ? user.name.slice(0, WAITING_NAME_MAX) : value.name,
    waitingWhat: value.what,
    waitingFollowUpDate: date ? dbDate(date) : null,
  };
  if (ymdOf(before.waitingFollowUpDate) !== date) data.waitingNotifiedAt = null;
  return data;
}

/** "Đã nhận": xoá cả 3 ô + cờ đã báo. */
export const CLEARED_WAITING: WaitingColumns & { waitingNotifiedAt: null } = {
  waitingForUserId: null,
  waitingForName: null,
  waitingWhat: null,
  waitingFollowUpDate: null,
  waitingNotifiedAt: null,
};

// ---------- Lịch sử ----------

/** Tên trường ghi trong lịch sử việc (TaskActivity.field) — nhãn: src/lib/work-item-history-model.ts. */
export const WAITING_HISTORY_FIELDS = { who: "waitingFor", what: "waitingWhat", date: "waitingFollowUpDate" } as const;

export interface WaitingHistoryRow {
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

/** Dòng lịch sử cho các ô đã đổi (ô không đổi → không ghi). Người: ghi tên; ngày: dd/MM/yyyy. */
export function waitingHistory(before: WaitingColumns, after: WaitingColumns): WaitingHistoryRow[] {
  const rows: WaitingHistoryRow[] = [];
  const push = (field: string, oldValue: string | null, newValue: string | null) => {
    if ((oldValue ?? null) !== (newValue ?? null)) rows.push({ field, oldValue: oldValue || null, newValue: newValue || null });
  };
  push(WAITING_HISTORY_FIELDS.who, before.waitingForName, after.waitingForName);
  push(WAITING_HISTORY_FIELDS.what, before.waitingWhat, after.waitingWhat);
  push(WAITING_HISTORY_FIELDS.date, followUpFull(ymdOf(before.waitingFollowUpDate)), followUpFull(ymdOf(after.waitingFollowUpDate)));
  return rows;
}

// ---------- Thông báo follow-up ----------

/** Từ lúc này (09:00 giờ VN ngày follow-up) mới gửi. */
export function followUpSendFrom(day: Ymd): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, FOLLOW_UP_HOUR_VN - 7));
}

/** Người nhận: người tạo + người làm, bỏ trống / trùng (1 người vừa tạo vừa làm → 1 thông báo). */
export function followUpRecipients(reporterId: string | null, assigneeId: string | null): string[] {
  return [...new Set([reporterId, assigneeId].filter((id): id is string => !!id))];
}

/** Tiêu đề + nội dung thông báo follow-up (tiếng Việt như nhắc hạn). */
export function followUpNotification(item: { code: string; title: string; waitingName: string | null; what: string | null }): {
  title: string;
  message: string;
} {
  const title = `Follow-up ${item.code}`.slice(0, 255);
  const who = item.waitingName ? `Đang chờ ${item.waitingName}` : "Đang chờ";
  const message = `${who}${item.what ? `: ${item.what}` : ""} — ${item.title}`.slice(0, 5000);
  return { title, message };
}
