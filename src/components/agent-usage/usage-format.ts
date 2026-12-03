// Ngày giờ hiển thị ở tab Mức dùng — luôn giờ VN (server / trình duyệt ra cùng 1 chữ, không lệch khi hydrate).

const WHEN = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

/** ISO → "14:05 12/11". */
export function formatUsageWhen(iso: string): string {
  const parts = Object.fromEntries(WHEN.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}`;
}

/** "2026-11-12" → "12/11". */
export function formatUsageDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** ISO → "12/11 14:05" (ngày trước giờ — danh sách request lỗi). */
export function formatUsageStamp(iso: string): string {
  const parts = Object.fromEntries(WHEN.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}
