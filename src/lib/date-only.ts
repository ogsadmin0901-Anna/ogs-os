import { z } from "zod";

// Ngày lịch "YYYY-MM-DD" từ client cho cột @db.Date (sprint, release, epic…). Lưu UTC-midnight của đúng ngày đó
// (quy ước vn-time.ts: không lệch timezone). Năm 2000–2100 như Timeline (timeline-month.ts): ngày gõ nhầm năm
// (0202, 2206…) bị từ chối thay vì kéo giãn thang thời gian. Module thuần (không import db).

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const DATE_ONLY_MIN_YEAR = 2000;
export const DATE_ONLY_MAX_YEAR = 2100;
export const DATE_ONLY_ERROR = `Ngày phải có dạng YYYY-MM-DD, năm ${DATE_ONLY_MIN_YEAR}–${DATE_ONLY_MAX_YEAR}`;

/** "YYYY-MM-DD" là ngày có thật, năm 2000–2100 → Date UTC-midnight; còn lại null. */
export function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = YMD_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < DATE_ONLY_MIN_YEAR || year > DATE_ONLY_MAX_YEAR) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/**
 * Ngày trong bản vá: undefined → undefined (giữ nguyên), null / "" → null (xoá ngày),
 * còn lại phải là "YYYY-MM-DD" hợp lệ (lỗi DATE_ONLY_ERROR).
 */
export const dateOnlyPatch = z
  .string()
  .nullish()
  .transform((value, ctx): Date | null | undefined => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    const date = parseDateOnly(value);
    if (!date) {
      ctx.addIssue({ code: "custom", message: DATE_ONLY_ERROR });
      return z.NEVER;
    }
    return date;
  });

/** Ngày kết thúc không được trước ngày bắt đầu (chỉ so khi có đủ 2 ngày). */
export function isDateOrderValid(start: Date | null | undefined, end: Date | null | undefined): boolean {
  return !start || !end || end.getTime() >= start.getTime();
}
