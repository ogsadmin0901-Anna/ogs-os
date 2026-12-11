import { isClosedStatus } from "@/lib/work-item-status";

// Dự án PRJ-01 (OGS-35 Phần B) — luật thuần, dùng được cả server lẫn client:
//  - Mã PRJ### theo space (bộ đếm crm_code_counter key "PRJ", chỉ tăng — cấp ở src/lib/projects/project-code.ts).
//  - Tiến độ "theo task" = số việc Xong / (tổng việc − Hủy).
//  - Mốc tiếp theo = mốc bàn giao gần nhất của Epic chưa đóng (chưa Xong / Hủy).
//  - Việc quá hạn = chưa đóng và hạn (ngày giờ, hoặc hết ngày của ô Hạn ngày) đã qua.

export const PROJECT_CODE_KEY = "PRJ" as const;
const PROJECT_CODE_DIGITS = 3;

/** Số → "PRJ007"; ≥ 1000 thì dài thêm ("PRJ1234"). Giống câu SQL đánh số bù (prisma/sql/2026-12-09-ogs35-project-code.sql). */
export function formatProjectCode(value: number): string {
  return `${PROJECT_CODE_KEY}${String(Math.trunc(value)).padStart(PROJECT_CODE_DIGITS, "0")}`;
}

/** "PRJ007" → 7; không phải mã PRJ → null. */
export function projectCodeNumber(code: string | null | undefined): number | null {
  const m = code ? /^PRJ(\d+)$/.exec(code) : null;
  return m ? Number(m[1]) : null;
}

// ── Đổi mã dự án (OGS-115) — chỉ Admin hệ thống; lõi ở project-code-change.ts, hộp ở components/projects/project-code-dialog.tsx.

/** Mã dự án Admin gõ vào: "PRJ" + đúng 3 chữ số, cho phép PRJ000 (dự án nội bộ "OGS AI OS"). */
export const PROJECT_CODE_INPUT_PATTERN = /^PRJ\d{3}$/;

/** Lý do không đổi được mã — khoá i18n `components.projects.projectCodeDialog.errors.<lý do>`. */
export type ProjectCodeErrorReason = "forbidden" | "format" | "same" | "taken" | "notFound";

/** Mã gõ vào → bỏ mọi khoảng trắng, viết hoa (" prj 000 " → "PRJ000"); không phải chuỗi → "". */
export function normalizeProjectCodeInput(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
}

/** Mã (đã chuẩn hoá) đúng dạng PRJ + 3 chữ số. */
export function isProjectCodeInput(code: string): boolean {
  return PROJECT_CODE_INPUT_PATTERN.test(code);
}

/**
 * Bộ đếm PRJ sau khi đổi mã = max(bộ đếm hiện tại, số PRJ lớn nhất đang có trong space) — không bao giờ lùi; đổi sang mã lớn hơn
 * bộ đếm thì bộ đếm lên bằng mã đó. Cùng phép tính với câu SQL GREATEST trong project-code-change-db.ts (chưa có bộ đếm → coi là 0).
 */
export function raisedProjectCounter(current: number | null | undefined, codes: readonly (string | null | undefined)[]): number {
  let max = current ?? 0;
  for (const code of codes) {
    const n = projectCodeNumber(code);
    if (n !== null && n > max) max = n;
  }
  return max;
}

/** Số việc của dự án theo trạng thái (con trực tiếp của các Epic dự án). */
export interface ProjectTaskTally {
  /** Chưa đóng (không phải Xong / Hủy). */
  open: number;
  done: number;
  /** Chưa đóng mà đã quá hạn. */
  overdue: number;
  cancelled: number;
}

export const EMPTY_TALLY: ProjectTaskTally = { open: 0, done: 0, overdue: 0, cancelled: 0 };

export function addTally(a: ProjectTaskTally, b: ProjectTaskTally): ProjectTaskTally {
  return { open: a.open + b.open, done: a.done + b.done, overdue: a.overdue + b.overdue, cancelled: a.cancelled + b.cancelled };
}

/** Cộng `n` việc trạng thái `status` vào bảng đếm (không đụng ô quá hạn — đếm riêng). */
export function tallyStatus(t: ProjectTaskTally, status: string, n = 1): ProjectTaskTally {
  if (status === "DONE") return { ...t, done: t.done + n };
  if (status === "CANCELLED") return { ...t, cancelled: t.cancelled + n };
  return { ...t, open: t.open + n };
}

/** Mẫu số tiến độ: tổng việc trừ việc Hủy (= mở + xong). */
export const progressTotal = (t: ProjectTaskTally): number => t.open + t.done;

/** Tiến độ theo task (%, làm tròn); null = chưa có việc nào tính được (mọi việc Hủy / chưa có việc). */
export function taskProgressPct(t: ProjectTaskTally): number | null {
  const total = progressTotal(t);
  return total > 0 ? Math.round((t.done / total) * 100) : null;
}

/** Hạn hiệu lực của việc: hạn ngày giờ; chỉ có ô Hạn (ngày) → hết ngày đó (23:59:59.999 GMT+7). */
export function taskDueInstant(task: { deadline: Date | null; deadlineAt: Date | null }): Date | null {
  if (task.deadlineAt) return task.deadlineAt;
  if (!task.deadline) return null;
  // Cột @db.Date = nửa đêm UTC của ngày đó → hết ngày GMT+7 = +1 ngày − 7 giờ − 1 ms.
  return new Date(task.deadline.getTime() + 17 * 3600_000 - 1);
}

export function isTaskOverdue(task: { status: string; deadline: Date | null; deadlineAt: Date | null }, now: Date): boolean {
  if (isClosedStatus(task.status)) return false;
  const due = taskDueInstant(task);
  return !!due && due.getTime() < now.getTime();
}

export interface EpicMilestone {
  id: string;
  title: string;
  status: string;
  /** "YYYY-MM-DD" — mốc bàn giao của Epic. */
  deliveryDate: string | null;
}

/** Mốc tiếp theo: Epic chưa đóng có mốc bàn giao sớm nhất (kể cả mốc đã qua mà Epic chưa xong); null = không có. */
export function nextMilestone<T extends EpicMilestone>(epics: readonly T[]): T | null {
  let best: T | null = null;
  for (const e of epics) {
    if (!e.deliveryDate || isClosedStatus(e.status)) continue;
    if (!best || e.deliveryDate < (best.deliveryDate as string) || (e.deliveryDate === best.deliveryDate && e.id < best.id)) best = e;
  }
  return best;
}
