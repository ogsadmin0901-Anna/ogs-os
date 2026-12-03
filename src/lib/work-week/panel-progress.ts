import { checklistPercent, normalizePercent, resolveProgress } from "@/lib/work-week/progress";
import type { WeekTaskKind } from "@/lib/work-week/types";

// Ô "% tiến độ" ở side panel work item / subtask (src/components/spaces/task-progress-field.tsx) — phần THUẦN, có test
// (panel-progress.test.ts). Cùng cách tính với Công việc tuần (docs/calendar/WORK-WEEK.md §Cách tính, progress.ts):
// work item có subtask → trung bình % subtask (chỉ xem) · không có → % nhập tay · đã Xong (không checklist) → luôn 100.

/** 1 subtask trong checklist của work item (hàng Subtasks của panel — `progress` có thể thiếu). */
export interface PanelChecklistEntry {
  status: string;
  progress?: number | null;
  /** Giờ ước tính của subtask (trọng số % việc cha — QMSDEV-55). */
  estimate?: number | null;
}

export interface PanelProgressInput {
  kind: WeekTaskKind;
  /** Trạng thái hiện tại trên panel (đổi trạng thái → % đổi theo ngay, không chờ tải lại). */
  status: string;
  /** % nhập tay đã lưu (null / thiếu = chưa cập nhật). */
  progress: number | null | undefined;
  /** Subtask (checklist) của work item — bỏ qua với subtask. */
  subtasks?: readonly PanelChecklistEntry[] | null;
}

export type PanelProgress =
  /** Work item có subtask: % = trung bình % các subtask (Xong = 100) — cập nhật ở từng subtask, không nhập tay. */
  | { mode: "checklist"; percent: number; done: number; total: number }
  /** Đã Xong, không checklist: luôn 100 (% tay cũ không kéo lùi việc đã xong) — muốn sửa % thì đổi trạng thái trước. */
  | { mode: "done"; percent: number }
  /** % nhập tay 0..100 (chưa cập nhật → 0). */
  | { mode: "manual"; percent: number };

export function panelProgress(input: PanelProgressInput): PanelProgress {
  const subtasks = input.kind === "item" ? (input.subtasks ?? []) : [];
  const fromChecklist = checklistPercent(subtasks.map((sub) => ({ status: sub.status, progress: sub.progress ?? null, estimate: sub.estimate })));
  if (fromChecklist !== null) {
    const done = subtasks.filter((sub) => sub.status === "DONE").length;
    return { mode: "checklist", percent: fromChecklist, done, total: subtasks.length };
  }
  const { progress } = resolveProgress({ checklist: null, manual: input.progress ?? null, status: input.status });
  return input.status === "DONE" ? { mode: "done", percent: progress } : { mode: "manual", percent: progress };
}

/** Chữ hiện cạnh thanh tiến độ: "67% · theo checklist 4/6" · "100% · Đã xong" · "40%". */
export function panelProgressLabel(view: PanelProgress): string {
  if (view.mode === "checklist") return `${view.percent}% · theo checklist ${view.done}/${view.total}`;
  if (view.mode === "done") return `${view.percent}% · Đã xong`;
  return `${view.percent}%`;
}

export type PercentInputResult = { kind: "empty" } | { kind: "invalid" } | { kind: "value"; percent: number };

/** Chữ người dùng gõ vào ô % → số 0..100 (làm tròn, kẹp). Cho phép "60", "60%", "12,5". Rỗng / không phải số → báo riêng. */
export function parsePercentInput(text: string): PercentInputResult {
  const cleaned = text.replace("%", "").replace(",", ".").trim();
  if (cleaned === "") return { kind: "empty" };
  const percent = normalizePercent(Number(cleaned));
  return percent === null ? { kind: "invalid" } : { kind: "value", percent };
}
