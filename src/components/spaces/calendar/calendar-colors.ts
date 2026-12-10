import { CALENDAR_EVENT_COLORS, DEFAULT_EVENT_COLOR, type CalendarEventColor } from "@/lib/calendar-event-colors";
import { hashString } from "@/lib/calendar-task-colors";
import type { CalendarEpicRef, CalendarWorkItemType } from "@/lib/time-block-types";
import type { Translate } from "@/i18n/translate";

// Màu khối lịch — kiểu Google Calendar: mặc định mọi khối 1 màu (xanh dương), người tạo / sửa tự chọn màu riêng cho từng
// khối ("Màu sự kiện"); người xem đổi được sang tô theo Epic / Loại việc / Người. KIỂU KHỐI trả lời "đang ở trạng thái
// nào" (calendar-block: chưa làm = viền, đang làm = đặc, xong = mờ + ✓ + gạch). Khối đặc: nền -600 / -700 + chữ trắng (≥ 4.5:1, WCAG AA); khối viền: nền trắng
// + viền và chữ cùng họ màu (-700 / -800). Không dùng vàng / hổ phách. Viết đủ tên class để Tailwind quét được.

export interface CalendarColor {
  /** Khối đặc: nền màu + chữ trắng. */
  fill: string;
  /** Hover khối đặc: đậm hơn 1 bậc. */
  hover: string;
  /** Khối viền (chưa làm): nền trắng, viền + chữ màu. */
  outline: string;
  /** Hover khối viền: nền nhạt cùng màu. */
  outlineHover: string;
  /** Chấm màu trong chú thích. */
  dot: string;
}

interface PaletteEntry extends CalendarColor {
  key: CalendarEventColor;
  /** Sắc độ -500 của cùng họ màu (hex) — mốc để quy màu loại việc về bảng. */
  anchor: string;
}

const PALETTE: readonly PaletteEntry[] = [
  { key: "blue", fill: "bg-azure-600 text-white", hover: "hover:bg-azure-700", outline: "border border-azure-600 bg-white text-azure-700", outlineHover: "hover:bg-azure-50", dot: "bg-azure-600", anchor: "#3b82f6" },
  { key: "emerald", fill: "bg-emerald-700 text-white", hover: "hover:bg-emerald-800", outline: "border border-emerald-700 bg-white text-emerald-800", outlineHover: "hover:bg-emerald-50", dot: "bg-emerald-700", anchor: "#10b981" },
  { key: "violet", fill: "bg-violet-600 text-white", hover: "hover:bg-violet-700", outline: "border border-violet-600 bg-white text-violet-700", outlineHover: "hover:bg-violet-50", dot: "bg-violet-600", anchor: "#8b5cf6" },
  { key: "rose", fill: "bg-rose-600 text-white", hover: "hover:bg-rose-700", outline: "border border-rose-600 bg-white text-rose-700", outlineHover: "hover:bg-rose-50", dot: "bg-rose-600", anchor: "#f43f5e" },
  { key: "cyan", fill: "bg-cyan-700 text-white", hover: "hover:bg-cyan-800", outline: "border border-cyan-700 bg-white text-cyan-800", outlineHover: "hover:bg-cyan-50", dot: "bg-cyan-700", anchor: "#06b6d4" },
  { key: "orange", fill: "bg-orange-700 text-white", hover: "hover:bg-orange-800", outline: "border border-orange-700 bg-white text-orange-800", outlineHover: "hover:bg-orange-50", dot: "bg-orange-700", anchor: "#f97316" },
  { key: "fuchsia", fill: "bg-fuchsia-700 text-white", hover: "hover:bg-fuchsia-800", outline: "border border-fuchsia-700 bg-white text-fuchsia-800", outlineHover: "hover:bg-fuchsia-50", dot: "bg-fuchsia-700", anchor: "#d946ef" },
  { key: "teal", fill: "bg-teal-700 text-white", hover: "hover:bg-teal-800", outline: "border border-teal-700 bg-white text-teal-800", outlineHover: "hover:bg-teal-50", dot: "bg-teal-700", anchor: "#14b8a6" },
  { key: "indigo", fill: "bg-indigo-600 text-white", hover: "hover:bg-indigo-700", outline: "border border-indigo-600 bg-white text-indigo-700", outlineHover: "hover:bg-indigo-50", dot: "bg-indigo-600", anchor: "#6366f1" },
  { key: "pink", fill: "bg-pink-700 text-white", hover: "hover:bg-pink-800", outline: "border border-pink-700 bg-white text-pink-800", outlineHover: "hover:bg-pink-50", dot: "bg-pink-700", anchor: "#ec4899" },
  { key: "lime", fill: "bg-lime-700 text-white", hover: "hover:bg-lime-800", outline: "border border-lime-700 bg-white text-lime-800", outlineHover: "hover:bg-lime-50", dot: "bg-lime-700", anchor: "#84cc16" },
];
/** Màu trung tính (xám): loại việc màu xám / gần trắng / đen; việc không có Epic khi tô theo Epic; màu "Xám" tự chọn. */
const NEUTRAL: CalendarColor = {
  fill: "bg-slate-600 text-white",
  hover: "hover:bg-slate-700",
  outline: "border border-slate-500 bg-white text-slate-700",
  outlineHover: "hover:bg-slate-50",
  dot: "bg-slate-500",
};
/** Độ bão hoà (HSL) dưới ngưỡng này coi là xám (slate-500 ≈ 0.16, gray-400 ≈ 0.2; màu -500 thật ≥ 0.6). */
const GRAY_SATURATION = 0.3;

/** Màu riêng của 1 người (theo băm id) — khối không gắn công việc, ảnh đại diện trong ô chọn người. */
export function personColor(userId: string): CalendarColor {
  return PALETTE[hashString(userId) % PALETTE.length];
}

/** "#22c55e" / "#2c5" → { hue 0–360, saturation 0–1 }; chuỗi không phải hex → null. */
function hexHueSaturation(hex: string): { hue: number; saturation: number } | null {
  const raw = hex.trim().replace(/^#/, "");
  const full = raw.length === 3 ? raw.replace(/./g, (c) => c + c) : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  if (delta === 0) return { hue: 0, saturation };
  const sector = max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: sector * 60, saturation };
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

const PALETTE_HUES = PALETTE.map((entry) => hexHueSaturation(entry.anchor)?.hue ?? 0);

/** Màu loại việc (hex tuỳ ý) → sắc đặc gần nhất trong bảng (giữ chữ trắng đọc được); hex hỏng → null. */
export function typeColor(hex: string): CalendarColor | null {
  const parsed = hexHueSaturation(hex);
  if (!parsed) return null;
  if (parsed.saturation < GRAY_SATURATION) return NEUTRAL;
  let best = 0;
  PALETTE_HUES.forEach((hue, index) => {
    if (hueDistance(hue, parsed.hue) < hueDistance(PALETTE_HUES[best], parsed.hue)) best = index;
  });
  return PALETTE[best];
}

/** Màu theo loại công việc gắn kèm; không gắn việc (hoặc loại hỏng màu) → màu người. */
export function itemColor(type: CalendarWorkItemType | null | undefined, userId: string): CalendarColor {
  return (type ? typeColor(type.color) : null) ?? personColor(userId);
}

/** Màu của 1 epic — theo thứ tự tạo trong space (server tính), 11 epic đầu luôn khác màu. */
export function epicColor(epic: Pick<CalendarEpicRef, "colorIndex">): CalendarColor {
  return PALETTE[Math.abs(epic.colorIndex) % PALETTE.length];
}

/** Màu riêng của khối (người dùng chọn); null = màu mặc định của lịch. */
export function eventColor(color: CalendarEventColor | null | undefined): CalendarColor {
  const key = color ?? DEFAULT_EVENT_COLOR;
  if (key === "slate") return NEUTRAL;
  return PALETTE.find((entry) => entry.key === key) ?? PALETTE[0];
}

/** Ô chọn màu trong form khối: mọi màu riêng theo thứ tự cố định. */
export const EVENT_COLOR_CHOICES: readonly { key: CalendarEventColor; color: CalendarColor }[] = CALENDAR_EVENT_COLORS.map((key) => ({
  key,
  color: eventColor(key),
}));

// ---- Chế độ "Tô màu theo" (người xem tự chọn, nhớ trên máy) ----

export type CalendarColorMode = "event" | "epic" | "type" | "person";

export const COLOR_MODES = (t: Translate): readonly { value: CalendarColorMode; label: string; hint: string }[] => ([
  { value: "event", label: t("mauSuKien"), hint: t("mauChonKhiTaoSua") },
  { value: "epic", label: t("epic"), hint: t("moiEpicMotMauKhoi") },
  { value: "type", label: t("loaiViec"), hint: t("storyTaskBugTheoMau") },
  { value: "person", label: t("nguoi"), hint: t("moiNguoiMotMau") },
]);

export const DEFAULT_COLOR_MODE: CalendarColorMode = "event";

export function isColorMode(value: unknown): value is CalendarColorMode {
  return value === "event" || value === "epic" || value === "type" || value === "person";
}

/** Thứ cần để tô 1 khối / chip hạn chót. */
export interface ColorSubject {
  /** Màu riêng của khối (chip hạn chót: không có → mặc định). */
  color?: CalendarEventColor | null;
  epic?: CalendarEpicRef | null;
  type?: CalendarWorkItemType | null;
  userId: string;
}

/** Màu khối theo chế độ đang chọn. */
export function subjectColor(subject: ColorSubject, mode: CalendarColorMode): CalendarColor {
  switch (mode) {
    case "event":
      return eventColor(subject.color);
    case "person":
      return personColor(subject.userId);
    case "type":
      return itemColor(subject.type, subject.userId);
    case "epic":
      return subject.epic ? epicColor(subject.epic) : NEUTRAL;
  }
}

/** Chấm xám "Không có Epic" trong chú thích. */
export const NO_EPIC_COLOR = NEUTRAL;
