// OGS-286 — OGS có giấy phép đầu tiên 09/01/2026: mọi ô chọn năm / kỳ, bộ lọc, báo cáo và bộ chọn khoảng ngày dùng chung chỉ bắt đầu
// từ năm này. KHÔNG dùng cho ô nhập ngày của dữ liệu (ngày vào làm, hợp đồng, lương hiệu lực…) — có thể cần ghi ngày trước 2026.
// Dữ liệu cũ trước 2026 (dữ liệu thử) vẫn giữ trong DB, chỉ không hiện trong lựa chọn. THUẦN, test: company-start.test.ts.

/** Năm đầu tiên được chọn trong ô năm / kỳ. */
export const COMPANY_START_YEAR = 2026;
/** Tháng đầu tiên được chọn ("YYYY-MM"). */
export const COMPANY_START_MONTH = `${COMPANY_START_YEAR}-01`;
/** Ngày đầu tiên được chọn ở bộ chọn khoảng ngày / tháng dùng chung ("YYYY-MM-DD"). */
export const COMPANY_START_DATE = `${COMPANY_START_YEAR}-01-01`;

/** Năm không nhỏ hơn năm bắt đầu. */
export const clampStartYear = (year: number): number => Math.max(year, COMPANY_START_YEAR);

/** Năm được phép hiện trong ô chọn năm (≥ năm bắt đầu). */
export const isSelectableYear = (year: number): boolean => Number.isFinite(year) && year >= COMPANY_START_YEAR;

/** Bỏ các năm trước năm bắt đầu khỏi danh sách (giữ thứ tự). */
export const selectableYears = <T extends number | string>(years: readonly T[]): T[] => years.filter((y) => isSelectableYear(Number(y)));

/** Tháng "YYYY-MM" trước tháng bắt đầu → tháng bắt đầu (kỳ đầu tiên hợp lệ); còn lại giữ nguyên. */
export const clampStartMonth = (month: string): string => (month < COMPANY_START_MONTH ? COMPANY_START_MONTH : month);

/** Năm + tháng (1–12) trước tháng bắt đầu → tháng 1 của năm bắt đầu (kỳ đầu tiên hợp lệ); năm không phải số → giữ nguyên. */
export function clampStartYearMonth(year: number, month: number): { year: number; month: number } {
  return Number.isFinite(year) && year < COMPANY_START_YEAR ? { year: COMPANY_START_YEAR, month: 1 } : { year, month };
}

/** Ngày "YYYY-MM-DD" trước ngày bắt đầu → ngày bắt đầu; còn lại giữ nguyên. */
export const clampStartDate = (ymd: string): string => (ymd < COMPANY_START_DATE ? COMPANY_START_DATE : ymd);

/** Mốc nhỏ nhất "YYYY-MM-DD" / "YYYY-MM" của bộ chọn: lấy mốc muộn hơn giữa mốc màn truyền vào và ngày bắt đầu. */
export function startFloor(min: string | undefined, kind: "date" | "month"): string {
  const floor = kind === "date" ? COMPANY_START_DATE : COMPANY_START_MONTH;
  return min && min > floor ? min : floor;
}
