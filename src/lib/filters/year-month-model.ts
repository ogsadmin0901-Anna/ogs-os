// OGS-229 — bộ lọc Năm + Tháng dùng chung (src/components/ui/year-month-filter.tsx). THUẦN, test: year-month-model.test.ts.
// Giá trị là tháng "YYYY-MM"; không có "Cả năm" (màn nào cần thì thêm sau, không đổi giá trị hiện có).
// OGS-286: ô Năm không đi dưới COMPANY_START_YEAR (2026); tháng trước 01/2026 (link cũ) → clampMonthKey về 01/2026.

import { COMPANY_START_YEAR, clampStartMonth } from "@/lib/company-start";

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "YYYY-MM" hợp lệ (tháng 01–12). */
export const isMonthKey = (value: unknown): value is string => typeof value === "string" && MONTH_RE.test(value);

/** Tách "YYYY-MM" → { year, month } (month 1–12). */
export function splitMonthKey(value: string): { year: number; month: number } {
  return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) };
}

/** Ghép năm + tháng → "YYYY-MM". */
export const monthKey = (year: number, month: number): string => `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;

/**
 * Năm trong ô Năm: từ (năm nay − before) tới (năm nay + after), luôn gồm năm đang chọn; mới nhất trước.
 * Không có năm nào trước COMPANY_START_YEAR (OGS-286), kể cả năm đang chọn. `today` = "YYYY-MM-DD" hoặc "YYYY-MM".
 */
export function yearOptions(value: string, today: string, before = 3, after = 1): number[] {
  const current = Number(today.slice(0, 4));
  const chosen = splitMonthKey(value).year;
  const from = Math.max(Math.min(current - before, chosen), COMPANY_START_YEAR);
  const to = Math.max(current + after, chosen);
  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}

/** Tháng hợp lệ của bộ lọc: trước 01/2026 → 01/2026 (kỳ đầu tiên hợp lệ — OGS-286); còn lại giữ nguyên. */
export const clampMonthKey = (value: string): string => clampStartMonth(value);

/** Đổi năm, giữ tháng. */
export const withYear = (value: string, year: number): string => monthKey(year, splitMonthKey(value).month);

/** Đổi tháng, giữ năm. */
export const withMonth = (value: string, month: number): string => monthKey(splitMonthKey(value).year, month);
