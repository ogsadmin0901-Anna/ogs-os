import type { WorkItemStatus } from "@prisma/client";

// 6 trạng thái việc (OGS-35) — 1 nguồn cho nhãn / màu / thứ tự cột Board / cách xét "đã đóng". Dùng được cả server lẫn client.
// Thứ tự = thứ tự cột Board (spec mục 5): Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy (Hủy ở cuối).

export const WORK_ITEM_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const satisfies readonly WorkItemStatus[];
export type WorkStatus = (typeof WORK_ITEM_STATUSES)[number];

/** Checklist (subtask) chỉ dùng 3 trạng thái gốc. */
export const SUBTASK_STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const satisfies readonly WorkItemStatus[];

/** "Đã đóng" = Xong hoặc Hủy: không tính là việc mở / quá hạn, không vào Việc của tôi đang mở. */
export const CLOSED_STATUSES = ["DONE", "CANCELLED"] as const satisfies readonly WorkItemStatus[];

export const STATUS_LABEL: Record<WorkStatus, string> = {
  TODO: "Cần làm",
  IN_PROGRESS: "Đang làm",
  IN_REVIEW: "Chờ duyệt",
  DONE: "Xong",
  BLOCKED: "Bị chặn",
  CANCELLED: "Hủy",
};

/** Chấm màu (bg-*) cạnh nhãn trạng thái. */
export const STATUS_DOT: Record<WorkStatus, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  IN_REVIEW: "bg-violet-500",
  DONE: "bg-green-500",
  BLOCKED: "bg-red-500",
  CANCELLED: "bg-slate-300",
};

/** Badge (nền + chữ + viền). */
export const STATUS_BADGE: Record<WorkStatus, string> = {
  TODO: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  IN_REVIEW: "bg-violet-50 text-violet-700 border-violet-200",
  DONE: "bg-green-50 text-green-700 border-green-200",
  BLOCKED: "bg-red-50 text-red-700 border-red-200",
  CANCELLED: "bg-slate-50 text-slate-500 border-slate-200 line-through",
};

/** Màu nhấn cột Board. */
export const STATUS_ACCENT: Record<WorkStatus, { accent: string; accentLight: string }> = {
  TODO: { accent: "#64748b", accentLight: "#f8fafc" },
  IN_PROGRESS: { accent: "var(--brand-500)", accentLight: "var(--brand-50)" },
  IN_REVIEW: { accent: "#8b5cf6", accentLight: "#f5f3ff" },
  DONE: { accent: "#22c55e", accentLight: "#f0fdf4" },
  BLOCKED: { accent: "#ef4444", accentLight: "#fef2f2" },
  CANCELLED: { accent: "#94a3b8", accentLight: "#f8fafc" },
};

export function isWorkStatus(value: unknown): value is WorkStatus {
  return typeof value === "string" && (WORK_ITEM_STATUSES as readonly string[]).includes(value);
}

/** Đã đóng (Xong / Hủy). Giá trị lạ / null → chưa đóng. */
export function isClosedStatus(status: string | null | undefined): boolean {
  return status === "DONE" || status === "CANCELLED";
}

/** Nhãn tiếng Việt; giá trị lạ → trả nguyên giá trị. */
export function statusLabel(status: string | null | undefined): string {
  return isWorkStatus(status) ? STATUS_LABEL[status] : (status ?? "");
}

export function statusDot(status: string | null | undefined): string {
  return isWorkStatus(status) ? STATUS_DOT[status] : STATUS_DOT.TODO;
}

export function statusBadge(status: string | null | undefined): string {
  return isWorkStatus(status) ? STATUS_BADGE[status] : STATUS_BADGE.TODO;
}

/** Lựa chọn cho CustomSelect / menu trạng thái. */
export const STATUS_OPTIONS: { value: WorkStatus; label: string }[] = WORK_ITEM_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }));
export const SUBTASK_STATUS_OPTIONS: { value: WorkStatus; label: string }[] = SUBTASK_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }));

// Bộ lọc Prisma — dùng thay { not: "DONE" } / "DONE" khi ý là "còn mở" / "đã đóng".
/** Việc còn mở (chưa Xong, chưa Hủy). */
export const OPEN_STATUS = { notIn: [...CLOSED_STATUSES] } satisfies { notIn: WorkItemStatus[] };
/** Việc đã đóng (Xong hoặc Hủy). */
export const CLOSED_STATUS = { in: [...CLOSED_STATUSES] } satisfies { in: WorkItemStatus[] };

/** Tiến độ theo task (OGS-35): số việc Xong / (tổng việc − Hủy). total = 0 → 0%. */
export function progressByTask(statuses: readonly string[]): { done: number; total: number; percent: number } {
  const total = statuses.filter((s) => s !== "CANCELLED").length;
  const done = statuses.filter((s) => s === "DONE").length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}
