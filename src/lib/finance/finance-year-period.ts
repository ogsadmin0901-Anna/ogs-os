// OGS-434 — kỳ "Cả năm YYYY" của /finance (Tổng quan, Hóa đơn, Khoản chi, Ngân hàng & Đối soát). THUẦN (không DB, không giờ hệ thống —
// "tháng hiện tại" do người gọi truyền), dùng chung server + client. Test: finance-year-period.test.ts.
//  - Kỳ năm vẫn lưu trên URL bằng from / to = 01/01 – 31/12 (không thêm tham số mới) → link cũ có from / to bất kỳ mở đúng như trước.
//  - Năm chọn được: từ năm bắt đầu (2026 — company-start.ts) tới năm hiện tại, mới trước. Không có năm trước 2026.
//  - Tháng thiếu dữ liệu: chỉ xét tháng đã qua hoặc đang chạy — tháng chưa tới của năm đang chạy KHÔNG tính là thiếu (PO chốt Q2 = A).
// Hàm kỳ tháng cũ (bankPeriodOf, bankPeriodSummary, dashboardChartMonths…) giữ nguyên — CEO Command Center vẫn dùng.

import { COMPANY_START_YEAR } from "@/lib/company-start";

const YEAR_RE = /^\d{4}$/;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Kỳ là 1 năm "YYYY" (khác tháng "YYYY-MM"). */
export function isYearPeriod(period: string): boolean {
  return YEAR_RE.test(period);
}

/** Ngày đầu / cuối của năm: "2026" → 2026-01-01 … 2026-12-31. */
export function yearBounds(year: string | number): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Từ–Đến là trọn 1 năm (01/01 – 31/12 cùng năm) → năm "YYYY"; khoảng khác → null. */
export function fullYearOf(from: string, to: string): string | null {
  const y = from.slice(0, 4);
  return YEAR_RE.test(y) && from === `${y}-01-01` && to === `${y}-12-31` ? y : null;
}

/** 12 tháng của năm, tăng dần: "2026" → ["2026-01", …, "2026-12"]. */
export function yearMonths(year: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`);
}

/** Các tháng của 1 kỳ: năm → 12 tháng; tháng → chính nó. */
export function periodMonthsOf(period: string): string[] {
  return isYearPeriod(period) ? yearMonths(period) : [period];
}

/** Ngày "YYYY-MM-DD" nằm trong kỳ (tháng "YYYY-MM" hoặc năm "YYYY")? */
export function inPeriod(date: string, period: string): boolean {
  return date.slice(0, period.length) === period && (period.length === 4 || period.length === 7);
}

/**
 * Lựa chọn "Cả năm YYYY": năm của tháng hiện tại lùi về năm bắt đầu (2026), mới trước. Năm đang chọn ngoài khoảng (link tay tới năm sau)
 * → thêm vào cho ô vẫn hiện đúng. Tháng hiện tại trước năm bắt đầu → vẫn có năm bắt đầu.
 */
export function yearPeriodOptions(thisMonth: string, selected?: string | null, start: number = COMPANY_START_YEAR): string[] {
  const current = Math.max(Number(thisMonth.slice(0, 4)), start);
  const out: string[] = [];
  for (let y = current; y >= start && out.length < 100; y--) out.push(String(y));
  if (selected && isYearPeriod(selected) && Number(selected) >= start && !out.includes(selected)) return [...out, selected].sort().reverse();
  return out;
}

/**
 * Tháng thiếu dữ liệu của kỳ: tháng trong `months` đã qua hoặc đang chạy (≤ `currentMonth`) mà không có trong `present`. Tháng chưa tới
 * không liệt kê. Tăng dần.
 */
export function missingMonthsOf(present: Iterable<string>, months: readonly string[], currentMonth: string): string[] {
  const have = new Set(present);
  return months.filter((m) => m <= currentMonth && !have.has(m));
}

/** "2026-12" → "12/2026" (chữ ghi chú "Chưa có dữ liệu: 12/2026"). */
export function monthSlash(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(0, 4)}`;
}
