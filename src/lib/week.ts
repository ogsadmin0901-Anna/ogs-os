/**
 * Mốc thứ Hai đầu tuần (UTC, 00:00) của 1 ngày bất kỳ — dùng gom log theo tuần.
 * Dùng UTC để client (trình duyệt) và server (thường UTC) tính RA CÙNG một tuần,
 * tránh lệch mốc khi qua nửa đêm / khác timezone. Cột DB là @db.Date (chỉ ngày).
 */
export function weekStartOf(d: Date): Date {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay(); // 0=CN .. 6=T7
  const diff = (day === 0 ? -6 : 1) - day; // lùi về thứ Hai
  date.setUTCDate(date.getUTCDate() + diff);
  return date;
}

/** Nhãn "Tuần dd/MM" cho 1 mốc weekStart (đọc theo UTC cho khớp weekStartOf). */
export function formatWeekLabel(weekStart: Date | string): string {
  const d = typeof weekStart === "string" ? new Date(weekStart) : weekStart;
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `Tuần ${dd}/${mm}`;
}
