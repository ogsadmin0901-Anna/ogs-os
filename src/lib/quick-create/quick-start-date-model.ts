// Nút nhanh dưới ô "Ngày làm" của hộp Tạo việc (OGS-300): Hôm nay / Mai / Thứ Hai tới — tính theo GIỜ VIỆT NAM (không theo múi giờ máy).
// "Thứ Hai tới" = Thứ Hai gần nhất SAU hôm nay (CN → ngày mai, T2 → T2 tuần sau; không bao giờ ra hôm nay). Thuần, dùng được ở client / test.

import { addDays, dayOfWeek, vnToday, type Ymd } from "@/lib/calendar-time";

export type QuickStartDateKey = "today" | "tomorrow" | "nextMonday";

export const QUICK_START_DATE_KEYS: readonly QuickStartDateKey[] = ["today", "tomorrow", "nextMonday"];

/** Thứ Hai gần nhất sau ngày `ymd` (1–7 ngày sau). */
export function nextMondayAfter(ymd: Ymd): Ymd {
  const dow = dayOfWeek(ymd); // 0 = CN … 6 = T7
  return addDays(ymd, dow === 0 ? 1 : 8 - dow);
}

/** Ngày "YYYY-MM-DD" của một nút nhanh, tại thời điểm `now`. */
export function quickStartDate(key: QuickStartDateKey, now: Date = new Date()): Ymd {
  const today = vnToday(now);
  if (key === "tomorrow") return addDays(today, 1);
  if (key === "nextMonday") return nextMondayAfter(today);
  return today;
}
