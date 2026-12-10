import type { CustomerEvent } from "@/actions/crm-customer-timeline";
import { INTERACTION_FILTERS } from "@/lib/crm/customer-activity-model";
import type { IconName } from "@/components/sales/customer/customer-icons";
import { vnParts } from "@/lib/vn-time";
import type { Translate } from "@/i18n/translate";

// Biểu tượng / màu / nhãn cho từng loại sự kiện trên dòng thời gian + nhãn ngày ("Hôm nay", "Hôm qua",
// "Thứ 3, 14/10/2026") theo giờ VN (cố định UTC+7 → server và client in giống nhau).

/** Tiêu đề của hoạt động "chỉ là việc cần làm" (tạo từ khung soạn "Việc cần làm"). */
/** Tiêu đề lưu DB của ghi chú "việc cần làm" (dữ liệu, không dịch — dùng để nhận ra loại ghi chú). */
export const TODO_TITLE = "Việc cần làm"; // i18n-ignore
/** Nhãn hiển thị của ghi chú việc cần làm. */
export const TODO_LABEL = (t: Translate) => t("viecCanLam");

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

const ACTIVITY_META = (t: Translate): Record<string, EventMeta> => ({
  CALL: { label: t("goi"), icon: "phone", dot: "bg-emerald-500", text: "text-emerald-700" },
  MEETING: { label: t("hop"), icon: "meeting", dot: "bg-violet-500", text: "text-violet-700" },
  EMAIL: { label: t("email"), icon: "mail", dot: "bg-sky-500", text: "text-sky-700" },
  MESSAGE: { label: t("nhanTin"), icon: "message", dot: "bg-cyan-600", text: "text-cyan-700" },
  VISIT: { label: t("gheTham"), icon: "visit", dot: "bg-orange-500", text: "text-orange-700" },
  NOTE: { label: t("ghiChu"), icon: "note", dot: "bg-amber-500", text: "text-amber-700" },
});

export const TODO_META = (t: Translate): EventMeta => ({ label: t("viecCanLam"), icon: "todo", dot: "bg-blue-600", text: "text-blue-700" });

const KIND_META = (t: Translate): Record<CustomerEvent["kind"], EventMeta> => ({
  comment: { label: t("binhLuan"), icon: "comment", dot: "bg-slate-500", text: "text-slate-600" },
  deal_comment: { label: t("binhLuanDeal"), icon: "comment", dot: "bg-indigo-400", text: "text-indigo-700" },
  deal_created: { label: t("dealMoi"), icon: "deal", dot: "bg-indigo-500", text: "text-indigo-700" },
  deal_change: { label: t("deal"), icon: "stage", dot: "bg-indigo-400", text: "text-indigo-700", compact: true },
  activity: ACTIVITY_META(t).NOTE,
  change: { label: t("thongTin"), icon: "pencil", dot: "bg-slate-400", text: "text-slate-600", compact: true },
});

export function isTodoEvent(t: Translate, e: CustomerEvent): boolean {
  return e.kind === "activity" && e.sub === "NOTE" && e.title === `Ghi chú: ${TODO_TITLE}` && !e.detail && !!e.followUp;
}

export function eventMeta(t: Translate, e: CustomerEvent): EventMeta {
  if (e.kind === "activity") return isTodoEvent(t, e) ? TODO_META(t) : (ACTIVITY_META(t)[e.sub ?? ""] ?? ACTIVITY_META(t).NOTE);
  return KIND_META(t)[e.kind];
}

export function activityMeta(t: Translate, type: string): EventMeta {
  return ACTIVITY_META(t)[type] ?? ACTIVITY_META(t).NOTE;
}

/** OGS-65: Tất cả / Họp / Gọi / Email / Ghi chú / Hệ thống. */
export const TIMELINE_FILTERS = INTERACTION_FILTERS;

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
export function dayLabel(t: Translate, ymd: string, today: string): string {
  const diff = ymdDiffDays(ymd, today);
  if (diff === 0) return t("homNay");
  if (diff === 1) return t("homQua");
  const [y, m, d] = ymd.split("-").map(Number);
  const weekday = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${pad(d)}/${pad(m)}/${y}`;
}

/** Hạn việc cần làm so với hôm nay: quá hạn / hôm nay / ngày mai / ngày cụ thể. */
export function dueState(t: Translate, ymd: string, today: string): { tone: "overdue" | "today" | "soon" | "later"; label: string } {
  const diff = ymdDiffDays(today, ymd);
  const [y, m, d] = ymd.split("-");
  const date = `${d}/${m}/${y}`;
  if (diff < 0) return { tone: "overdue", label: t("quaHanNgay", { value: -diff, date }) };
  if (diff === 0) return { tone: "today", label: t("homNay") };
  if (diff === 1) return { tone: "soon", label: t("ngayMai") };
  return { tone: "later", label: date };
}
