import { z } from "zod";
import { CALENDAR_EVENT_COLORS } from "@/lib/calendar-event-colors";
import {
  addDays,
  blockSpan,
  isValidBlockRange,
  isYmd,
  MIN_BLOCK_MINUTES,
  MINUTES_PER_DAY,
  type Ymd,
} from "@/lib/calendar-time";

// Validation cho Calendar cá nhân (/calendar — server actions: src/actions/time-blocks.ts).
// File THƯỜNG (không "use server") → UI import được để kiểm tra trước khi gửi, cùng thông điệp lỗi.
// Parse bằng `parseInput` (src/lib/validations/goal.ts) → lỗi thành câu tiếng Việt dễ đọc.

export const TIME_BLOCK_TITLE_MAX = 200;
export const TIME_BLOCK_NOTES_MAX = 2000;
export const CALENDAR_QUERY_MAX = 200;
export const CALENDAR_TASK_LIMIT_DEFAULT = 30;
export const CALENDAR_TASK_LIMIT_MAX = 50;
/** Khoảng ngày dài nhất của 1 lần đọc lịch (tháng hiển thị 6 hàng × 7 ngày). */
export const CALENDAR_RANGE_MAX_DAYS = 42;
/** Số người tham gia tối đa của 1 sự kiện. */
export const CALENDAR_ATTENDEES_MAX = 50;
/** Số khối thời gian (mới nhất) trả về trong chi tiết 1 việc. */
export const CALENDAR_TASK_EVENTS_MAX = 50;

/** Lịch chỉ nhận năm trong khoảng này — chặn ngày "rác" (năm 9999…) trước khi chạm DB. */
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MINUTE_MS = 60 * 1000;

const INVALID_ID = "Mã không hợp lệ";
const INVALID_TIME = "Thời gian không hợp lệ";
const OUT_OF_RANGE = `Lịch chỉ hỗ trợ từ năm ${MIN_YEAR} đến ${MAX_YEAR}`;

const inYearRange = (year: number) => year >= MIN_YEAR && year <= MAX_YEAR;

/** Id nhận từ client (cùng luật assertId): chuỗi 1–40 ký tự — chặn object filter Prisma lọt vào `where`. */
export const calendarIdSchema = z.string(INVALID_ID).min(1, INVALID_ID).max(40, INVALID_ID);

/** Ngày lịch "YYYY-MM-DD" có thật, trong khoảng năm lịch hỗ trợ. */
const ymdSchema = (message: string) =>
  z
    .string(message)
    .refine(isYmd, { message, abort: true })
    .refine((ymd) => inYearRange(Number(ymd.slice(0, 4))), { message: OUT_OF_RANGE, abort: true });

/** Người tham gia: id người dùng, bỏ trùng (kiểm tồn tại ở server action — resolveAttendees). */
const attendeesSchema = z
  .array(calendarIdSchema, "Danh sách người tham gia không hợp lệ")
  .max(CALENDAR_ATTENDEES_MAX, `Tối đa ${CALENDAR_ATTENDEES_MAX} người tham gia`)
  .transform((ids) => [...new Set(ids)]);


/** Thời điểm ISO 8601 (có "Z" hoặc offset) → Date, bỏ giây / mili-giây (lưới lịch tính theo phút). */
const instantSchema = z.iso
  .datetime({ offset: true, error: INVALID_TIME })
  .transform((iso) => new Date(Math.floor(Date.parse(iso) / MINUTE_MS) * MINUTE_MS))
  .refine((date) => inYearRange(date.getUTCFullYear()), OUT_OF_RANGE);

const titleText = z
  .string("Tiêu đề không hợp lệ")
  .trim()
  .max(TIME_BLOCK_TITLE_MAX, `Tiêu đề tối đa ${TIME_BLOCK_TITLE_MAX} ký tự`);

/** undefined = không đổi · null / chuỗi rỗng = xoá ghi chú. */
const notesText = z
  .string("Mô tả không hợp lệ")
  .trim()
  .max(TIME_BLOCK_NOTES_MAX, `Mô tả tối đa ${TIME_BLOCK_NOTES_MAX} ký tự`)
  .nullish()
  .transform((notes) => (notes === undefined ? undefined : notes || null));

/**
 * Lỗi khoảng giờ của 1 block (null = hợp lệ). Cùng luật `isValidBlockRange` (≥ 15 phút, trọn 1 ngày
 * giờ VN, kết thúc muộn nhất 24:00) nhưng nói rõ sai ở đâu. UI dùng lại được trước khi gửi.
 */
export function blockRangeError(startAt: Date, endAt: Date): string | null {
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return INVALID_TIME;
  if (endAt.getTime() <= startAt.getTime()) return "Giờ kết thúc phải sau giờ bắt đầu";
  const { startMin, endMin } = blockSpan(startAt, endAt);
  if (endMin > MINUTES_PER_DAY) return "Khối thời gian phải nằm trong một ngày (kết thúc muộn nhất 24:00)";
  if (endMin - startMin < MIN_BLOCK_MINUTES) return `Khối thời gian tối thiểu ${MIN_BLOCK_MINUTES} phút`;
  return isValidBlockRange(startAt, endAt) ? null : INVALID_TIME;
}

/**
 * Lỗi khoảng ngày xem lịch [from, to] (Ymd, tính cả 2 đầu) — null = hợp lệ. Ymd 4 chữ số năm
 * so sánh chuỗi đúng thứ tự ngày. UI dùng lại được trước khi gửi.
 */
export function calendarRangeError(from: Ymd, to: Ymd): string | null {
  if (!isYmd(from) || !isYmd(to)) return "Khoảng ngày không hợp lệ";
  if (to < from) return "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu";
  if (to > addDays(from, CALENDAR_RANGE_MAX_DAYS - 1)) {
    return `Chỉ xem được tối đa ${CALENDAR_RANGE_MAX_DAYS} ngày mỗi lần`;
  }
  return null;
}

// ==================== Đọc ====================

/** Trần số việc của bộ lọc "Chưa xếp lịch" (= trần việc 1 tuần của tab Công việc tuần). */
export const CALENDAR_FOCUS_MAX = 300;

export const calendarTaskSearchSchema = z.object({
  query: z
    .string("Từ khoá không hợp lệ")
    .trim()
    .max(CALENDAR_QUERY_MAX, `Từ khoá tối đa ${CALENDAR_QUERY_MAX} ký tự`)
    .nullish()
    .transform((query) => query ?? ""),
  /** "mine" (mặc định) = việc giao cho tôi / tôi báo cáo · "all" = mọi việc trong backlog tôi xem được. */
  scope: z.enum(["mine", "all"], "Phạm vi việc không hợp lệ").default("mine"),
  /** Chỉ việc của 1 space (bỏ trống = mọi space, không gồm CRM). */
  spaceId: calendarIdSchema.nullish(),
  /** "mine" của ai (lịch đang xem) — bỏ trống = mình. */
  person: calendarIdSchema.nullish(),
  /**
   * Chỉ các việc này (lọc "Chưa xếp lịch" của panel Việc cần làm): work item (kèm subtask của nó) + subtask. Bỏ trống =
   * không giới hạn.
   */
  focus: z
    .object({
      itemIds: z.array(calendarIdSchema).max(CALENDAR_FOCUS_MAX, "Quá nhiều việc"),
      subtaskIds: z.array(calendarIdSchema).max(CALENDAR_FOCUS_MAX, "Quá nhiều việc"),
    }, "Danh sách việc không hợp lệ")
    .nullish(),
  limit: z
    .number("Số lượng không hợp lệ")
    .int("Số lượng không hợp lệ")
    .min(1, "Số lượng tối thiểu là 1")
    .max(CALENDAR_TASK_LIMIT_MAX, `Số lượng tối đa ${CALENDAR_TASK_LIMIT_MAX}`)
    .default(CALENDAR_TASK_LIMIT_DEFAULT),
}, "Thiếu thông tin tìm công việc");

/** Khoảng ngày bất kỳ [from, to] (giờ VN, tính cả 2 đầu, ≤ 42 ngày) của lịch người xem. */
export const calendarRangeSchema = z
  .object({
    from: ymdSchema("Ngày bắt đầu không hợp lệ"),
    to: ymdSchema("Ngày kết thúc không hợp lệ"),
    /** Lịch của ai — bỏ trống / "me" = mình (kiểm quyền xem ở server action). */
    person: calendarIdSchema.nullish(),
  }, "Thiếu thông tin khoảng ngày cần xem")
  .superRefine((data, ctx) => {
    // Field sai định dạng đã có lỗi riêng → chỉ kiểm thứ tự / độ dài khi cả 2 đã là ngày hợp lệ.
    if (!isYmd(data.from) || !isYmd(data.to)) return;
    const rangeError = calendarRangeError(data.from, data.to);
    if (rangeError) ctx.addIssue({ code: "custom", message: rangeError, path: ["to"] });
  });

/** 1 việc của lịch: work item ("item") hoặc subtask. */
const calendarTaskRefSchema = z.object({
  kind: z.enum(["item", "subtask"], "Loại công việc không hợp lệ"),
  id: calendarIdSchema,
}, "Thiếu công việc");

/** Chi tiết 1 việc (tiến độ, checklist, thời gian) trên Calendar. */
export const calendarTaskDetailSchema = z.object({
  task: calendarTaskRefSchema,
}, "Thiếu thông tin công việc cần xem");

// ==================== Ghi ====================

/** Đổi trạng thái (tiến độ) 1 việc / 1 mục checklist (subtask) từ Calendar. */
export const calendarTaskStatusSchema = z.object({
  task: calendarTaskRefSchema,
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"], "Trạng thái không hợp lệ"),
  /** Lý do khi chuyển sang Bị chặn (OGS-35) — bắt buộc, kiểm ở updateWorkItem. */
  blockedReason: z.string().max(2000).optional(),
  /** Việc đang mở trong popup (vd tick 1 subtask khi đang xem việc cha) — mặc định chính `task`. */
  view: calendarTaskRefSchema.optional(),
}, "Thiếu thông tin trạng thái");

/**
 * Tiêu đề bỏ trống được khi có subtaskId / workItemId → server lấy tên subtask (ưu tiên) / work item.
 * Có subtaskId → workItemId do server đặt = việc cha của subtask (giá trị gửi lên bị bỏ qua).
 */
const eventColorSchema = z.enum(CALENDAR_EVENT_COLORS, "Màu không hợp lệ");

export const createTimeBlockSchema = z
  .object({
    title: titleText.optional(),
    notes: notesText,
    startAt: instantSchema,
    endAt: instantSchema,
    attendeeIds: attendeesSchema.optional(),
    /** Lịch của ai — bỏ trống = người tạo; người khác cần Admin / “Xếp lịch cho người khác”. */
    userId: calendarIdSchema.nullish(),
    workItemId: calendarIdSchema.nullish(),
    subtaskId: calendarIdSchema.nullish(),
    /** Màu riêng của khối; bỏ trống / null = màu mặc định. */
    color: eventColorSchema.nullish(),
    /** Sản phẩm của sự kiện TỰ DO — gắn việc thì bỏ qua (sản phẩm theo việc, src/lib/time-block-product.ts). */
    productId: calendarIdSchema.nullish(),
    /** true = tạo Google Meet trên Google Calendar của người tạo (cần đã kết nối Google). */
    googleMeet: z.boolean("Tuỳ chọn Google Meet không hợp lệ").optional(),
    /** Ca live (OGS-64) — chỉ bật được khi gắn việc (kiểm sau khi ghép việc ở server action). */
    isLiveShift: z.boolean("Tuỳ chọn Ca live không hợp lệ").optional(),
  }, "Thiếu thông tin khối thời gian")
  .superRefine((data, ctx) => {
    // zod v4 vẫn chạy refine của object khi 1 field sai định dạng (giá trị còn là chuỗi gốc) → chỉ kiểm khi đã là Date.
    const rangeError =
      data.startAt instanceof Date && data.endAt instanceof Date ? blockRangeError(data.startAt, data.endAt) : null;
    if (rangeError) ctx.addIssue({ code: "custom", message: rangeError, path: ["endAt"] });
    if (!data.title && !data.workItemId && !data.subtaskId) {
      ctx.addIssue({ code: "custom", message: "Nhập tiêu đề hoặc chọn công việc", path: ["title"] });
    }
  });

/**
 * Sửa 1 phần block. undefined = giữ nguyên. title "" = lấy lại tên subtask / work item đang gắn;
 * workItemId null = gỡ công việc (và subtask); đổi sang work item khác = gỡ subtask;
 * subtaskId = gắn subtask (workItemId tự thành việc cha) · null = gỡ subtask, giữ việc cha.
 * Khoảng giờ kiểm sau khi ghép với giá trị hiện tại (server action).
 */
export const timeBlockPatchSchema = z.object({
  title: titleText.optional(),
  notes: notesText,
  startAt: instantSchema.optional(),
  endAt: instantSchema.optional(),
  /** Danh sách MỚI (thay toàn bộ) — undefined = giữ nguyên. */
  attendeeIds: attendeesSchema.optional(),
  workItemId: calendarIdSchema.nullish(),
  subtaskId: calendarIdSchema.nullish(),
  /** null = về màu mặc định; bỏ qua = giữ nguyên. */
  color: eventColorSchema.nullish(),
  /** Sản phẩm của sự kiện tự do: null = bỏ gắn; bỏ qua = giữ nguyên; gắn việc → luôn theo việc. */
  productId: calendarIdSchema.nullish(),
  /** true = thêm Google Meet (chưa có) · false = bỏ Meet + xoá sự kiện Google · bỏ qua = giữ nguyên. */
  googleMeet: z.boolean("Tuỳ chọn Google Meet không hợp lệ").optional(),
  /** Ca live (OGS-64): true = đánh dấu (phải gắn việc) · false = bỏ · bỏ qua = giữ nguyên (gỡ việc → tự bỏ). */
  isLiveShift: z.boolean("Tuỳ chọn Ca live không hợp lệ").optional(),
}, "Thiếu thông tin cần sửa");

export type CalendarTaskSearchQuery = z.infer<typeof calendarTaskSearchSchema>;
export type CalendarRangeQuery = z.infer<typeof calendarRangeSchema>;
export type CreateTimeBlockData = z.infer<typeof createTimeBlockSchema>;
export type TimeBlockPatchData = z.infer<typeof timeBlockPatchSchema>;
export type CalendarTaskStatusData = z.infer<typeof calendarTaskStatusSchema>;
