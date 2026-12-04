import type { CustomerEvent, CustomerTimelineFilter } from "@/actions/crm-customer-timeline";
import type { IconName } from "@/components/sales/customer/customer-icons";
import { vnParts } from "@/lib/vn-time";

// Biểu tượng / màu / nhãn cho từng loại sự kiện trên dòng thời gian + nhãn ngày ("Hôm nay", "Hôm qua",
// "Thứ 3, 14/10/2026") theo giờ VN (cố định UTC+7 → server và client in giống nhau).

/** Tiêu đề của hoạt động "chỉ là việc cần làm" (tạo từ khung soạn "Việc cần làm"). */
export const TODO_TITLE = "Việc cần làm";

export interface EventMeta {
  label: string;
  icon: IconName;
  /** Nền vòng tròn icon. */
  dot: string;
  /** Màu chữ nhãn loại. */
  text: string;
  /** Sự kiện phụ (đổi thông tin, đổi trạng thái deal) → dòng gọn, không thẻ. */
  compact?: boolean;
}

const ACTIVITY_META: Record<string, EventMeta> = {
  CALL: { label: "Gọi điện", icon: "phone", dot: "bg-emerald-500", text: "text-emerald-700" },
  MEETING: { label: "Gặp mặt", icon: "meeting", dot: "bg-violet-500", text: "text-violet-700" },
  EMAIL: { label: "Email", icon: "mail", dot: "bg-sky-500", text: "text-sky-700" },
  MESSAGE: { label: "Nhắn tin", icon: "message", dot: "bg-cyan-600", text: "text-cyan-700" },
  VISIT: { label: "Ghé thăm", icon: "visit", dot: "bg-orange-500", text: "text-orange-700" },
  NOTE: { label: "Ghi chú", icon: "note", dot: "bg-amber-500", text: "text-amber-700" },
};

export const TODO_META: EventMeta = { label: "Việc cần làm", icon: "todo", dot: "bg-blue-600", text: "text-blue-700" };

const KIND_META: Record<CustomerEvent["kind"], EventMeta> = {
  comment: { label: "Bình luận", icon: "comment", dot: "bg-slate-500", text: "text-slate-600" },
  deal_comment: { label: "Bình luận deal", icon: "comment", dot: "bg-indigo-400", text: "text-indigo-700" },
  deal_created: { label: "Deal mới", icon: "deal", dot: "bg-indigo-500", text: "text-indigo-700" },
  deal_change: { label: "Deal", icon: "stage", dot: "bg-indigo-400", text: "text-indigo-700", compact: true },
  activity: ACTIVITY_META.NOTE,
  change: { label: "Thông tin", icon: "pencil", dot: "bg-slate-400", text: "text-slate-600", compact: true },
};

export function isTodoEvent(e: CustomerEvent): boolean {
  return e.kind === "activity" && e.sub === "NOTE" && e.title === `Ghi chú: ${TODO_TITLE}` && !e.detail && !!e.followUp;
}

export function eventMeta(e: CustomerEvent): EventMeta {
  if (e.kind === "activity") return isTodoEvent(e) ? TODO_META : (ACTIVITY_META[e.sub ?? ""] ?? ACTIVITY_META.NOTE);
  return KIND_META[e.kind];
}

export function activityMeta(type: string): EventMeta {
  return ACTIVITY_META[type] ?? ACTIVITY_META.NOTE;
}

export const TIMELINE_FILTERS: { key: CustomerTimelineFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "activity", label: "Hoạt động" },
  { key: "comment", label: "Bình luận" },
  { key: "deal", label: "Deal" },
  { key: "change", label: "Thay đổi" },
];

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAY = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

/** ISO → "YYYY-MM-DD" theo ngày lịch VN. */
export function vnYmd(iso: string): string {
  const p = vnParts(new Date(iso));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function timeOf(iso: string): string {
  const p = vnParts(new Date(iso));
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Số ngày giữa 2 ngày "YYYY-MM-DD" (b − a). */
export function ymdDiffDays(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** "Hôm nay" · "Hôm qua" · "Thứ 3, 14/10/2026". */
export function dayLabel(ymd: string, today: string): string {
  const diff = ymdDiffDays(ymd, today);
  if (diff === 0) return "Hôm nay";
  if (diff === 1) return "Hôm qua";
  const [y, m, d] = ymd.split("-").map(Number);
  const weekday = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${pad(d)}/${pad(m)}/${y}`;
}

/** Hạn việc cần làm so với hôm nay: quá hạn / hôm nay / ngày mai / ngày cụ thể. */
export function dueState(ymd: string, today: string): { tone: "overdue" | "today" | "soon" | "later"; label: string } {
  const diff = ymdDiffDays(today, ymd);
  const [y, m, d] = ymd.split("-");
  const date = `${d}/${m}/${y}`;
  if (diff < 0) return { tone: "overdue", label: `Quá hạn ${-diff} ngày · ${date}` };
  if (diff === 0) return { tone: "today", label: "Hôm nay" };
  if (diff === 1) return { tone: "soon", label: "Ngày mai" };
  return { tone: "later", label: date };
}
