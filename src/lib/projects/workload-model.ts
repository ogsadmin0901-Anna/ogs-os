// Tab "Workload" của space (OGS-79, spec 02.4) — luật THUẦN, test ở workload-model.test.ts. Mọi mốc ngày theo giờ VN.
//  - Việc được tính: loại Story / Task / Bug (không Epic, không Subtask, không Deal), còn mở (không Xong / Hủy). Quyền xem việc, việc
//    đề xuất chưa duyệt, việc còn ở Discovery lọc ở lớp đọc DB (src/actions/workload.ts).
//  - Lọc tuần (T2 00:00 → CN 23:59 giờ VN): việc có hạn thật trong tuần + việc có hạn trước tuần mà đã quá hạn (lúc xem) + việc không
//    có hạn. Bỏ việc có hạn sau tuần. Hạn thật = effectiveDeadline (chỉ có ô Hạn ngày → 23:59 ngày đó).
//  - Theo PIC: Việc mở = số việc · Giờ dự kiến = tổng estimate > 0 · Thiếu estimate = estimate trống hoặc 0 (không cộng giờ) ·
//    Quá hạn = hạn thật < bây giờ · Còn trống = Năng lực − Giờ dự kiến (chưa nhập năng lực → null = "—").
//  - Việc chưa giao → dòng "Chưa giao" ở cuối, không có năng lực; lọc team thì ẩn dòng này.
//  - Năng lực tuần (giờ): 1 số cho mọi tuần, lưu ở User.weeklyCapacityHours — 0–168, bước 0,5; ô trống = chưa nhập.
// Dữ liệu: src/actions/workload.ts · Giao diện: src/components/projects/workload/workload-view.tsx.

import type { AppLocale } from "@/i18n/locale";
import { addDays, calendarWeekStart, isYmd, vnToday, weekRange, type Ymd } from "@/lib/calendar-time";
import { effectiveDeadline } from "@/lib/crm/customer-work-model";
import { isClosedStatus } from "@/lib/work-item-status";

export const CAPACITY_MIN = 0;
export const CAPACITY_MAX = 168;
export const CAPACITY_STEP = 0.5;
export const CAPACITY_INVALID = "Năng lực phải là số giờ từ 0 đến 168, bước 0,5";
export const UNASSIGNED_LABEL = "Chưa giao";

/** Loại việc tính tải: Story, Task (đúng tên, không phân biệt hoa thường) hoặc tên có chữ "bug". */
export function isWorkloadTypeName(name: string | null | undefined): boolean {
  if (!name) return false;
  const n = name.trim().toLowerCase();
  return n === "story" || n === "task" || n.includes("bug");
}

export interface WorkloadPerson {
  id: string;
  name: string;
}

export interface WorkloadTask {
  id: string;
  spaceId: string | null;
  code: string;
  title: string;
  status: string;
  typeName: string | null;
  assignee: WorkloadPerson | null;
  /** Giờ ước tính (ô Estimate). null / 0 = thiếu. */
  estimate: number | null;
  /** Hạn thật (ISO) — null = không có hạn. */
  due: string | null;
  /** Dự án của Epic cha (null = không thuộc dự án / người xem không xem được dự án). */
  projectName: string | null;
}

export interface WorkloadRow {
  /** null = dòng "Chưa giao". */
  personId: string | null;
  name: string;
  open: number;
  hours: number;
  missing: number;
  overdue: number;
  /** Năng lực tuần (giờ) — null = chưa nhập / dòng Chưa giao. */
  capacity: number | null;
  /** Còn trống = năng lực − giờ dự kiến; null khi chưa có năng lực. Có thể âm. */
  free: number | null;
}

export interface WorkloadMissingTask {
  id: string;
  spaceId: string | null;
  code: string;
  title: string;
  projectName: string | null;
  assigneeName: string;
}

export interface WorkloadResult {
  rows: WorkloadRow[];
  /** Dòng "Chưa giao" (null = không có việc chưa giao, hoặc đang lọc team). */
  unassigned: WorkloadRow | null;
  /** Việc thiếu ước tính theo cùng bộ lọc (bảng phụ). */
  missing: WorkloadMissingTask[];
}

export interface WorkloadOptions {
  weekStart: Ymd;
  now: Date;
  /** Lọc team: id người thuộc team đã chọn; null = không lọc team. */
  teamUserIds: ReadonlySet<string> | null;
  /** Năng lực tuần theo người (thiếu / null = chưa nhập). */
  capacities: ReadonlyMap<string, number | null>;
}

/** Thứ Hai của tuần cần xem: tham số URL hợp lệ → T2 của tuần chứa ngày đó; không có / sai → tuần hiện tại (giờ VN). */
export function normalizeWeekStart(input: unknown, now: Date): Ymd {
  return calendarWeekStart(isYmd(input) ? input : vnToday(now));
}

/** Lùi / tiến `n` tuần. */
export function shiftWeek(weekStart: Ymd, n: number): Ymd {
  return addDays(weekStart, 7 * n);
}

/** Hạn thật (ISO) từ 2 cột hạn. */
export function workloadDueIso(task: { deadline: Date | null; deadlineAt: Date | null }): string | null {
  return effectiveDeadline(task)?.toISOString() ?? null;
}

/** Việc còn mở có hạn `due` thuộc tuần `weekStart` (lúc `now`) không — luật lọc tuần ở đầu file. */
export function inWorkloadWeek(due: Date | null, weekStart: Ymd, now: Date): boolean {
  if (!due) return true;
  const { from, to } = weekRange(weekStart);
  const t = due.getTime();
  if (t < from.getTime()) return t < now.getTime();
  return t < to.getTime();
}

export const hasEstimate = (estimate: number | null | undefined): estimate is number =>
  typeof estimate === "number" && Number.isFinite(estimate) && estimate > 0;

/** Còn trống = năng lực − giờ dự kiến (làm tròn 0,01 tránh lỗi số thực); chưa có năng lực → null. */
export function freeHours(capacity: number | null, hours: number): number | null {
  return capacity === null ? null : Math.round((capacity - hours) * 100) / 100;
}

const emptyRow = (personId: string | null, name: string): WorkloadRow => ({
  personId, name, open: 0, hours: 0, missing: 0, overdue: 0, capacity: null, free: null,
});

/** Việc nằm trong bộ lọc Workload (loại việc, còn mở, tuần, team). */
export function matchesWorkload(task: WorkloadTask, opts: Pick<WorkloadOptions, "weekStart" | "now" | "teamUserIds">): boolean {
  if (!isWorkloadTypeName(task.typeName) || isClosedStatus(task.status)) return false;
  if (!inWorkloadWeek(task.due ? new Date(task.due) : null, opts.weekStart, opts.now)) return false;
  if (opts.teamUserIds) return task.assignee !== null && opts.teamUserIds.has(task.assignee.id);
  return true;
}

/** Gom việc theo PIC → bảng chính (sắp theo tên) + dòng Chưa giao + bảng phụ việc thiếu ước tính. */
export function buildWorkload(tasks: readonly WorkloadTask[], opts: WorkloadOptions): WorkloadResult {
  const byPerson = new Map<string, WorkloadRow>();
  let unassigned: WorkloadRow | null = null;
  const missing: WorkloadMissingTask[] = [];
  const now = opts.now.getTime();
  for (const task of tasks) {
    if (!matchesWorkload(task, opts)) continue;
    let row: WorkloadRow;
    if (task.assignee) {
      row = byPerson.get(task.assignee.id) ?? emptyRow(task.assignee.id, task.assignee.name);
      byPerson.set(task.assignee.id, row);
    } else {
      row = unassigned ??= emptyRow(null, UNASSIGNED_LABEL);
    }
    row.open += 1;
    if (hasEstimate(task.estimate)) row.hours += task.estimate;
    else {
      row.missing += 1;
      missing.push({
        id: task.id,
        spaceId: task.spaceId,
        code: task.code,
        title: task.title,
        projectName: task.projectName,
        assigneeName: task.assignee?.name ?? UNASSIGNED_LABEL,
      });
    }
    if (task.due && new Date(task.due).getTime() < now) row.overdue += 1;
  }
  const rows = [...byPerson.values()]
    .map((r) => {
      const hours = Math.round(r.hours * 100) / 100;
      const capacity = opts.capacities.get(r.personId as string) ?? null;
      return { ...r, hours, capacity, free: freeHours(capacity, hours) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  if (unassigned) unassigned = { ...unassigned, hours: Math.round(unassigned.hours * 100) / 100 };
  const unassignedLast = (a: WorkloadMissingTask, b: WorkloadMissingTask) =>
    Number(a.assigneeName === UNASSIGNED_LABEL) - Number(b.assigneeName === UNASSIGNED_LABEL);
  missing.sort(
    (a, b) => unassignedLast(a, b) || a.assigneeName.localeCompare(b.assigneeName, "vi") || a.title.localeCompare(b.title, "vi"),
  );
  return { rows, unassigned, missing };
}

/**
 * Ô Năng lực người dùng gõ ("40", "37,5", "37.5", "" = xoá). Trả số giờ (null = xoá về "—") hoặc lỗi khi ngoài 0–168 / không phải
 * bội số 0,5 / không phải số.
 */
export function parseCapacityInput(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = raw.trim().replace(",", ".");
  if (text === "") return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(text)) return { ok: false, error: CAPACITY_INVALID };
  return validateCapacity(Number(text));
}

/** Kiểm số giờ năng lực (server + giao diện dùng chung). null = xoá. */
export function validateCapacity(value: number | null): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null) return { ok: true, value: null };
  if (!Number.isFinite(value) || value < CAPACITY_MIN || value > CAPACITY_MAX) return { ok: false, error: CAPACITY_INVALID };
  if (Math.abs(value / CAPACITY_STEP - Math.round(value / CAPACITY_STEP)) > 1e-9) return { ok: false, error: CAPACITY_INVALID };
  return { ok: true, value: Math.round(value / CAPACITY_STEP) * CAPACITY_STEP };
}

/** 8 → "8" · 7.5 → "7,5" · −2.25 → "−2,25" (VI: dấu phẩy thập phân; EN: "7.5", "−2.25" — OGS-73). */
export function formatHours(value: number, locale: AppLocale = "vi"): string {
  const rounded = String(Math.round(value * 100) / 100).replace("-", "−");
  return locale === "en" ? rounded : rounded.replace(".", ",");
}
