/**
 * Giờ Việt Nam (Asia/Ho_Chi_Minh = UTC+7, KHÔNG có DST) cho điểm danh / check-in.
 *
 * Quy ước toàn hệ điểm danh: cột `@db.Date` (Checkin.date, Attendance.date) lưu
 * **UTC-midnight của NGÀY LỊCH VN**. Lưới đọc lại bằng `getUTCDate()`, seed dùng
 * `new Date(Date.UTC(y, m, d))`. Mọi tính toán "hôm nay / giờ / thứ / tháng" phải
 * theo giờ VN, KHÔNG phụ thuộc timezone của server (prod chạy UTC).
 */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface VnParts {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-31 */
  day: number;
  hour: number;
  minute: number;
  /** 0=CN … 6=T7 */
  dow: number;
}

/** Đồng hồ treo tường VN tại một thời điểm (mặc định: bây giờ). */
export function vnParts(instant: Date = new Date()): VnParts {
  const vn = new Date(instant.getTime() + VN_OFFSET_MS);
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
    day: vn.getUTCDate(),
    hour: vn.getUTCHours(),
    minute: vn.getUTCMinutes(),
    dow: vn.getUTCDay(),
  };
}

/** Date = UTC-midnight của NGÀY LỊCH VN tại `instant` — dùng để ghi cột `@db.Date`. */
export function vnDateOnly(instant: Date = new Date()): Date {
  const p = vnParts(instant);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

/** "HH:MM" theo giờ VN. */
export function vnTimeString(instant: Date = new Date()): string {
  const p = vnParts(instant);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** UTC-midnight của một ngày lịch VN cho trước (month 1-12) — dùng cho bound truy vấn / parse "YYYY-MM-DD". */
export function vnDateUTC(year: number, month1to12: number, day: number): Date {
  return new Date(Date.UTC(year, month1to12 - 1, day));
}

/** Parse "YYYY-MM-DD" thành UTC-midnight của đúng ngày đó (không lệch timezone). */
export function vnDateFromYMD(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Khoảng [đầu tháng, cuối tháng] theo UTC-midnight ngày lịch VN — cho truy vấn theo tháng. */
export function vnMonthRange(year: number, month1to12: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, month1to12 - 1, 1)),
    end: new Date(Date.UTC(year, month1to12, 0)),
  };
}

/** Số ngày trong tháng (month 1-12). */
export function vnDaysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}
