"use server";

import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { ActionError } from "@/lib/action-error";
import { isYmd } from "@/lib/calendar-time";
import { requireCalendarAccess } from "@/lib/time-block-access";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { loadCalendarW14 } from "@/lib/calendar-w14/calendar-w14-server";
import { CALENDAR_W14_MAX_DAYS, rangeError, type CalendarW14Data, type GoogleCalendarRead } from "@/lib/calendar-w14/calendar-w14-model";
import { disconnectGoogleAccount } from "@/lib/google/account";
import { googleConfig } from "@/lib/google/config";
import { clearGoogleEventsCache, readGoogleEvents } from "@/lib/google/calendar-read";
import { scheduleReconcile } from "@/lib/google/os-push";
import { scheduleMeetingSync } from "@/lib/google/meeting-gsync";
import type { MyWorkScope } from "@/lib/my-work-types";

// OGS-208 — trang Lịch V6.3 (W14). Server action = endpoint POST public → mọi hàm tự kiểm đăng nhập + dữ liệu vào (zod).
//  - getCalendarW14: Việc / Việc con / Sự kiện OS / Live trong [from, to] — quyền xem theo màn Công việc (OGS-174).
//  - getGoogleCalendarEvents: sự kiện Google của CHÍNH người đăng nhập (không nhận userId từ trình duyệt), cache 5 phút / người.
//  - disconnectGoogleCalendar: xoá kết nối Google của chính mình (mất luôn tạo Google Meet) + xoá cache. Sự kiện OS đã đẩy giữ nguyên.
//  - OGS-217: đọc sự kiện Google (= mở trang Lịch) kèm bước tự rà lại chiều OS → Google cho chính người đó (src/lib/google/os-push.ts).
//  - OGS-372: cùng lúc rà đồng bộ Meeting ↔ lịch "OGS Meeting" của chính người đó (src/lib/google/meeting-gsync.ts, tối đa 1 lần / 10 phút).
// Đổi trạng thái trên Board: dùng lại setCalendarTaskStatus (src/actions/calendar-tasks.ts — kiểm quyền sửa).
// Tạo / sửa sự kiện (form W30): dùng lại createTimeBlock / updateTimeBlock (src/actions/time-blocks.ts — kiểm quyền người tạo).

const RANGE_MESSAGES = {
  invalid: "Khoảng ngày không hợp lệ",
  order: "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu",
  tooLong: `Chỉ xem được tối đa ${CALENDAR_W14_MAX_DAYS} ngày mỗi lần`,
} as const;

const rangeSchema = z
  .object(
    {
      from: z.string("Ngày bắt đầu không hợp lệ").refine(isYmd, "Ngày bắt đầu không hợp lệ"),
      to: z.string("Ngày kết thúc không hợp lệ").refine(isYmd, "Ngày kết thúc không hợp lệ"),
    },
    "Thiếu thông tin khoảng ngày cần xem",
  )
  .superRefine((data, ctx) => {
    if (!isYmd(data.from) || !isYmd(data.to)) return;
    const error = rangeError(data);
    if (error) ctx.addIssue({ code: "custom", message: RANGE_MESSAGES[error], path: ["to"] });
  });

const scopeSchema = z.enum(["mine", "team", "company"], "Phạm vi xem không hợp lệ").optional();

/**
 * Việc, Việc con, Sự kiện OS, Live trong [from, to] (giờ VN) — cùng bản ghi màn Công việc. OGS-239: `scope` thiếu = "Của tôi"; phạm vi
 * không được phép → máy chủ trả "Của tôi".
 */
export async function getCalendarW14(input: { from: string; to: string; scope?: MyWorkScope }): Promise<CalendarW14Data> {
  const { from, to } = parseInput(rangeSchema, input);
  const scope = parseInput(scopeSchema, input.scope);
  const session = await requireAuth();
  const access = await requireCalendarAccess();
  return loadCalendarW14(session, access, from, to, scope ?? "mine");
}

/** Sự kiện Google Calendar của người đăng nhập trong [from, to] — chỉ đọc. */
export async function getGoogleCalendarEvents(input: { from: string; to: string }): Promise<GoogleCalendarRead> {
  const { from, to } = parseInput(rangeSchema, input);
  const session = await requireAuth();
  const t = await getTranslations("components.calendar.w14.google");
  // OGS-217: mở trang Lịch → tự rà lại việc / ca Live của chính mình bên Google (chạy nền, tối đa 1 lần / 10 phút).
  scheduleReconcile(session.user.id);
  scheduleMeetingSync(session.user.id);
  return readGoogleEvents(session.user.id, from, to, { untitled: t("khongCoTieuDe"), failed: t("loiDocGoogle") });
}

/** Ngắt kết nối Google của chính mình: xoá kết nối (kể cả dùng để tạo Google Meet) + cache sự kiện. */
export async function disconnectGoogleCalendar(): Promise<{ configured: boolean }> {
  const session = await requireAuth();
  try {
    await disconnectGoogleAccount(session.user.id);
  } catch (err) {
    console.error("[google] ngắt kết nối thất bại", err);
    throw new ActionError("Không ngắt được kết nối Google, vui lòng thử lại");
  }
  await clearGoogleEventsCache(session.user.id);
  return { configured: googleConfig() !== null };
}
