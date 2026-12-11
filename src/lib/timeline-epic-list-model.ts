// Danh sách epic của Timeline trên điện thoại (OGS-116, < md): mỗi dòng tên · % xong · ngày bắt đầu – kết thúc · thanh tiến độ.
// THUẦN (không React) → dễ kiểm. Test: src/lib/timeline-epic-list-model.test.ts.

import { progressByTask } from "@/lib/work-item-status";

type DateLike = Date | string | null | undefined;

export interface TimelineEpicListInput {
  id: string;
  title: string;
  status: string;
  startDate: DateLike;
  endDate: DateLike;
  children: readonly { status: string }[];
}

export interface TimelineEpicListRow {
  id: string;
  title: string;
  status: string;
  /** % việc con Xong (Hủy không tính — như thanh epic trên lưới). */
  pct: number;
  /** "d/M/yyyy – d/M/yyyy"; thiếu 1 đầu → "—" ở đầu đó; thiếu cả 2 → "—". */
  dateText: string;
}

/** Ký hiệu "chưa có ngày". */
export const NO_DATE = "—";

function toDate(d: DateLike): Date | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "d/M/yyyy" theo giờ máy (như thanh epic trên lưới). */
export function epicDateText(d: DateLike): string {
  const date = toDate(d);
  return date ? `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}` : NO_DATE;
}

export function epicDateRangeText(start: DateLike, end: DateLike): string {
  const s = epicDateText(start);
  const e = epicDateText(end);
  if (s === NO_DATE && e === NO_DATE) return NO_DATE;
  return `${s} – ${e}`;
}

/** Dòng của danh sách — giữ đúng thứ tự epic đang hiện trên Timeline (đã lọc / sắp). */
export function timelineEpicListRows(epics: readonly TimelineEpicListInput[]): TimelineEpicListRow[] {
  return epics.map((e) => ({
    id: e.id,
    title: e.title,
    status: e.status,
    pct: progressByTask(e.children.map((c) => c.status)).percent,
    dateText: epicDateRangeText(e.startDate, e.endDate),
  }));
}
