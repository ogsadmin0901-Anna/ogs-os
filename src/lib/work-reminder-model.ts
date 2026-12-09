// Nhắc hạn trong app qua Chuông (OGS-66) — luật THUẦN (không db), test ở work-reminder-model.test.ts.
//  - Nhắc 1 lần lúc 09:00 giờ VN (GMT+7) của ngày đến hạn. Việc: ngày của "Hạn (ngày giờ)" / ô Hạn (ngày). Mốc (Epic): Mốc bàn giao.
//  - Người nhận: việc → PIC; mốc → PIC của Epic. Chỉ tài khoản nội bộ còn quyền xem việc (không khoá, không phải bot / tài khoản duyệt
//    app — Ogs OS chưa có tài khoản khách riêng nên đây là nhóm "không phải nội bộ").
//  - Không có hạn / không PIC / việc đã Xong hoặc Hủy / ngày đến hạn đã qua → không có nhắc.
//  - Đồng bộ (lúc sửa việc, cùng giao dịch): nhắc Chờ gửi lệch với nhắc cần có → Đã hủy; thiếu nhắc cần có → tạo mới. Nhắc Đã gửi giữ
//    nguyên (không gửi lại cùng giờ nhắc).
// Ghi DB: src/lib/work-reminder.ts · Gửi: src/lib/work-item-reminder.ts (lần quét chung của OGS-35).

import { addDays, calendarWeekStart, vnToday, vnYmd, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";

export const DEADLINE_REMINDER_TYPE = "deadline_reminder";
/** Giờ nhắc (giờ VN). */
export const REMIND_HOUR_VN = 9;
/** Số nhắc tối đa gửi / hủy mỗi lần quét. */
export const DEADLINE_REMINDER_BATCH = 100;

export type ReminderStatus = "PENDING" | "SENT" | "CANCELLED";

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 09:00 giờ VN của ngày `ymd` (= 02:00 UTC). */
export function remindAtForDay(ymd: Ymd): Date {
  if (!YMD_RE.test(ymd)) throw new Error(`remindAtForDay: ngày không hợp lệ (${ymd})`);
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, REMIND_HOUR_VN - 7));
}

/** Cột @db.Date (UTC-midnight của ngày lịch) → "YYYY-MM-DD". */
const dateColumnYmd = (value: Date): Ymd => value.toISOString().slice(0, 10);

export interface ReminderItemFacts {
  isEpic: boolean;
  status: string;
  /** Việc đã quyết định làm (intake ACCEPTED) — mục còn ở Discovery không nhắc. */
  inDelivery: boolean;
  assigneeId: string | null;
  deadline: Date | null;
  deadlineAt: Date | null;
  deliveryDate: Date | null;
}

/** Ngày đến hạn (giờ VN) của việc / mốc; null = không có hạn. */
export function dueDayOf(item: Pick<ReminderItemFacts, "isEpic" | "deadline" | "deadlineAt" | "deliveryDate">): Ymd | null {
  if (item.isEpic) return item.deliveryDate ? dateColumnYmd(item.deliveryDate) : null;
  if (item.deadlineAt) return vnYmd(item.deadlineAt);
  return item.deadline ? dateColumnYmd(item.deadline) : null;
}

export interface DesiredReminder {
  recipientId: string;
  remindAt: Date;
}

/**
 * Nhắc cần có của việc lúc `now`; null = không nhắc. `recipientAllowed` = PIC là tài khoản nội bộ còn quyền xem việc
 * (hỏi DB ở lớp gọi). Ngày đến hạn là hôm nay mà đã quá 09:00 → vẫn nhắc (lần quét tới gửi ngay); ngày đã qua → không.
 */
export function desiredReminder(item: ReminderItemFacts, recipientAllowed: boolean, now: Date): DesiredReminder | null {
  if (!item.inDelivery || isClosedStatus(item.status) || !item.assigneeId || !recipientAllowed) return null;
  const day = dueDayOf(item);
  if (!day || day < vnToday(now)) return null;
  return { recipientId: item.assigneeId, remindAt: remindAtForDay(day) };
}

export interface ExistingReminder {
  id: string;
  recipientId: string;
  remindAt: Date;
  status: ReminderStatus;
}

const sameReminder = (a: { recipientId: string; remindAt: Date }, b: { recipientId: string; remindAt: Date }) =>
  a.recipientId === b.recipientId && a.remindAt.getTime() === b.remindAt.getTime();

/** Việc cần làm để nhắc của 1 việc khớp nhắc cần có: hủy các nhắc Chờ gửi lệch + tạo nhắc còn thiếu. */
export function planReminderSync(
  desired: DesiredReminder | null,
  existing: readonly ExistingReminder[],
): { cancelIds: string[]; create: DesiredReminder | null } {
  const cancelIds = existing.filter((r) => r.status === "PENDING" && !(desired && sameReminder(r, desired))).map((r) => r.id);
  const covered = desired !== null && existing.some((r) => r.status !== "CANCELLED" && sameReminder(r, desired));
  return { cancelIds, create: desired && !covered ? desired : null };
}

/**
 * Lúc quét: nhắc Chờ gửi đã tới giờ có gửi không. Gửi khi việc còn mở, người nhận vẫn là PIC + còn được nhận, và giờ nhắc vẫn đúng
 * 09:00 ngày đến hạn hiện tại (không ai mở app cả ngày → hôm sau vẫn gửi, Chuông ghi ngày hạn). Lệch (đổi hạn / PIC qua đường không
 * đồng bộ, Xong / Hủy, mất quyền, tài khoản khách) → hủy, không gửi.
 */
export function shouldSendReminder(row: { recipientId: string; remindAt: Date }, item: ReminderItemFacts, recipientAllowed: boolean): boolean {
  if (!item.inDelivery || isClosedStatus(item.status) || item.assigneeId !== row.recipientId || !recipientAllowed) return false;
  const day = dueDayOf(item);
  return day !== null && remindAtForDay(day).getTime() === row.remindAt.getTime();
}

/** Chữ trạng thái trên dòng "Nhắc hạn" của panel. Chưa có SENT thì không bao giờ là "Đã gửi". */
export function reminderStatusLabel(status: ReminderStatus, read: boolean | null): string {
  if (status === "PENDING") return "Chờ gửi";
  if (status === "CANCELLED") return "Đã hủy";
  return read ? "Đã gửi · Đã đọc" : "Đã gửi · Chưa đọc";
}

/** Nội dung Chuông nhắc hạn — tiêu đề có ngày đến hạn (dd/MM, giờ VN) để Chuông đến trễ vẫn đúng. */
export function deadlineReminderNotification(item: { isEpic: boolean; code: string; title: string; dueDay: Ymd }): { title: string; message: string } {
  const [, m, d] = item.dueDay.split("-");
  const what = item.isEpic ? `Mốc ${item.title}` : `Việc ${item.code}`;
  return { title: `Đến hạn ${d}/${m}: ${what}`.slice(0, 255), message: item.title };
}

/** Tài khoản nội bộ nhận được nhắc: không khoá, không phải bot / tài khoản hệ thống role SYSTEM, không phải tài khoản duyệt app. */
export function isInternalAccount(user: { role: string; locked: boolean; isReview: boolean }): boolean {
  return !user.locked && user.role !== "SYSTEM" && !user.isReview;
}

// ---------- Nhóm ngày của tab Tiến độ (giờ VN) ----------

export type ProgressBucket = "overdue" | "today" | "week";

/** Chủ nhật cuối tuần (tuần T2 → CN) chứa ngày `today`. */
export function vnWeekEnd(today: Ymd): Ymd {
  return addDays(calendarWeekStart(today), 6);
}

/**
 * Nhóm của 1 việc còn mở theo hạn thật `due` (thời điểm): đã qua → Quá hạn; còn lại theo ngày VN của hạn — hôm nay → Hôm nay;
 * sau hôm nay tới hết Chủ nhật → Tuần này. Xa hơn / không hạn → null.
 */
export function progressBucket(due: Date | null, now: Date): ProgressBucket | null {
  if (!due) return null;
  if (due.getTime() < now.getTime()) return "overdue";
  const day = vnYmd(due);
  const today = vnToday(now);
  if (day === today) return "today";
  return day <= vnWeekEnd(today) ? "week" : null;
}
