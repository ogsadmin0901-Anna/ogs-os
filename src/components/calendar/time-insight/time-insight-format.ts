import { formatHm } from "@/lib/calendar-task-metrics";
import { monthLabel, rangeLabel } from "@/lib/calendar-periods";
import type { MonthWeek, TimeKind } from "@/lib/time-insight/types";
import type { VerdictLevel } from "@/lib/time-insight/efficiency";
import type { Translate } from "@/i18n/translate";

// Nhãn + màu của tab "Phân bổ thời gian". Màu loại thời gian = bảng phân loại cố định (thứ tự TIME_KINDS — đã chạy bộ kiểm
// màu: tách biệt cho người mù màu ở các cặp kề nhau; vài màu dưới 3:1 trên nền trắng → luôn có nhãn chữ + chế độ Bảng).
// "Bận" = xám trung tính (không phải 1 loại thật — chỉ là phần không xem được).

export const KIND_META = (t: Translate): Record<TimeKind, { label: string; short: string; color: string }> => ({
  story: { label: t("userStory"), short: "US", color: "#2a78d6" },
  task: { label: t("task"), short: t("viecNgan"), color: "#eb6834" },
  bug: { label: t("bug"), short: t("loiNgan"), color: "#1baf7a" },
  subtask: { label: t("subtask"), short: t("viecConNgan"), color: "#eda100" },
  other: { label: t("viecLoaiKhac"), short: t("khac"), color: "#e87ba4" },
  logged: { label: t("viecTuLogKhongTask"), short: t("tuLog"), color: "#7c5cd6" },
  event: { label: t("hopCoNguoiThamGia"), short: t("hop"), color: "#008300" },
  busy: { label: t("banKhongXemDuoc"), short: t("ban"), color: "#a8a29e" },
});

/** Màu theo mức kết luận hiệu quả — nhãn đặc (như kết luận trang KPI) + chữ màu cho số tóm tắt. */
export const VERDICT_TONE: Record<VerdictLevel, { pill: string; text: string }> = {
  good: { pill: "bg-emerald-600 text-white", text: "text-emerald-700" },
  watch: { pill: "bg-amber-500 text-white", text: "text-amber-700" },
  attention: { pill: "bg-rose-600 text-white", text: "text-rose-700" },
  insufficient: { pill: "bg-slate-200 text-slate-700", text: "text-slate-600" },
};

/** Phút → "12h 30m" (gọn, như chi tiết việc trên Lịch). */
export const fmtHours = (minutes: number) => formatHm(minutes);

/** Phút → giờ thập phân gọn cho ô nhỏ: 435 → "7,3h" · 240 → "4h". */
export const fmtHoursShort = (minutes: number) => `${(Math.round((minutes / 60) * 10) / 10).toLocaleString("vi-VN")}h`;

/** 0.734 → "73%"; null → "—". */
export const fmtPercent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

/** Phần trăm của part / whole (0 khi whole = 0). */
export const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** "Tuần 44 · 1–4/10". */
export const weekLabel = (t: Translate, week: MonthWeek) => t("tuan", { number: week.number, value: rangeLabel(week.from, week.to) });

/** Nhãn trục ngắn: "T44". */
export const weekShort = (week: MonthWeek) => `T${week.number}`;

export { monthLabel };
