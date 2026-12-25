"use client";

import { useState } from "react";
import { FIELD_LABEL_CLASS, FIELD_LABEL_WIDTH_CLASS } from "@/components/panel/panel-kit";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setTaskProgress } from "@/actions/work-week";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import { Label } from "@/components/ui/label";
import { toastActionError } from "@/lib/toast-helpers";
import { panelProgress, parsePercentInput, type PanelChecklistEntry } from "@/lib/work-week/panel-progress";
import { PERCENT_MAX, PERCENT_MIN } from "@/lib/work-week/progress";
import type { WeekTaskKind } from "@/lib/work-week/types";
import { useTranslations } from "next-intl";
import { LIB_FORMAT_NS, progressLabel } from "@/components/i18n/lib-format";
import type { Translate } from "@/i18n/translate";

// Ô "% tiến độ" trong Details của side panel work item / subtask (owner 2026-11-03: "thiếu cho nhập % process").
// Cách tính = Công việc tuần (src/lib/work-week/panel-progress.ts): work item có subtask → theo checklist, chỉ xem ·
// không có → ô nhập 0..100 (lưu khi Enter / rời ô) · đã Xong → luôn 100. Lưu qua setTaskProgress (kiểm quyền sửa, chụp
// tiến độ hôm nay, lên 100 → tự Xong). Không sửa được → panel bọc <fieldset disabled> nên ô nhập tự khoá.

export const TASK_PROGRESS_LABEL = (t: Translate) => (t("tienDo"));

const CHECKLIST_HINT = (t: Translate) => (t("viecCoSubtaskTrungBinh"));
const DONE_HINT = (t: Translate) => (t("viecDaXongNenLuon"));
const INVALID_PERCENT = (t: Translate) => (t("tienDoPhaiLaSo"));

export interface TaskProgressFieldProps {
  task: { kind: WeekTaskKind; id: string };
  /** Trạng thái đang hiện trên panel (đổi trạng thái → % đổi theo ngay). */
  status: string;
  /** % nhập tay đã lưu (null / thiếu = chưa cập nhật). */
  progress: number | null | undefined;
  /** Subtask (checklist) của work item — có → % theo checklist, chỉ xem. */
  subtasks?: readonly PanelChecklistEntry[] | null;
  /** Đã lưu: panel cập nhật ô Status (lên 100% → có thể đã tự Xong). */
  onSaved?: (result: { progress: number; status: string }) => void;
}

export function TaskProgressField({ task, status, progress, subtasks, onSaved }: TaskProgressFieldProps) {
  const t = useTranslations("components.spaces.taskProgressField");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const router = useRouter();
  const [saved, setSaved] = useState<number | null>(progress ?? null);
  // Trang chi tiết: router.refresh() đưa % mới từ server xuống → lấy lại (side panel giữ prop cũ → dùng bản đã lưu).
  const [syncedFrom, setSyncedFrom] = useState(progress);
  if (syncedFrom !== progress) {
    setSyncedFrom(progress);
    setSaved(progress ?? null);
  }
  const [text, setText] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const view = panelProgress({ kind: task.kind, status, progress: saved, subtasks });

  async function save(percent: number) {
    const before = saved;
    setSaved(percent);
    setPending(true);
    try {
      const result = await setTaskProgress({ kind: task.kind, id: task.id, percent });
      setSaved(result.progress);
      onSaved?.(result);
      const completed = result.status === "DONE" && status !== "DONE";
      toast.success(completed ? t("tienDo100DaChuyen") : t("daCapNhatTienDo", { progress: result.progress }));
      router.refresh();
      offerParentClose(result.parentReadyToClose); // OGS-239: việc con cuối cùng lên 100% → hỏi "Đóng luôn việc cha?".
    } catch (err) {
      setSaved(before);
      toastActionError(err, t("khongCapNhatDuocTien"));
    } finally {
      setPending(false);
    }
  }

  function commit() {
    if (text === null) return;
    const parsed = parsePercentInput(text);
    setText(null);
    if (parsed.kind === "empty") return;
    if (parsed.kind === "invalid") {
      toast.error(INVALID_PERCENT(t));
      return;
    }
    if (parsed.percent !== view.percent) void save(parsed.percent);
  }

  if (view.mode !== "manual") {
    return (
      <div className="flex min-h-8 items-center gap-2.5 px-2" data-task-progress={view.mode} title={view.mode === "checklist" ? CHECKLIST_HINT(t) : DONE_HINT(t)}>
        <span className="shrink-0 text-[12px] font-medium tabular-nums text-slate-700">{progressLabel(tLib, view)}</span>
        <ProgressBar percent={view.percent} />
      </div>
    );
  }

  return (
    <div className="flex min-h-8 items-center gap-2.5" data-task-progress={view.mode}>
      <label className="inline-flex shrink-0 items-center gap-0.5 text-[13px] text-slate-500">
        <span className="sr-only">{TASK_PROGRESS_LABEL(t)}</span>
        <input
          type="text"
          inputMode="numeric"
          value={text ?? String(view.percent)}
          readOnly={pending}
          aria-busy={pending}
          onFocus={(e) => {
            setText(String(view.percent));
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              // Huỷ chữ đang gõ (giữ focus — blur ngay sẽ commit chữ cũ trong closure). preventDefault: SidePanel không đóng theo.
              e.preventDefault();
              setText(null);
            }
          }}
          data-task-progress-input
          className="h-8 w-12 rounded-md border border-transparent bg-transparent px-2 text-right text-[13px] tabular-nums text-slate-800 outline-none transition-colors hover:bg-slate-100 focus:border-blue-400 focus:bg-white disabled:cursor-not-allowed disabled:hover:bg-transparent"
        />
        %
      </label>
      <ProgressBar percent={view.percent} />
    </div>
  );
}

/** Hàng "% tiến độ" cùng kiểu hàng Details của work item panel (LayoutFields: nhãn 110px trái → giá trị phải). */
export function TaskProgressRow(props: TaskProgressFieldProps) {
  const t = useTranslations("components.spaces.taskProgressField");
  return (
    <div className="mt-1 flex items-center gap-3 rounded-lg px-1 py-1.5 transition-colors duration-150 hover:bg-slate-50/70 max-md:min-h-12 max-md:py-1">
      <Label className={`${FIELD_LABEL_WIDTH_CLASS} shrink-0 ${FIELD_LABEL_CLASS}`}>{TASK_PROGRESS_LABEL(t)}</Label>
      <div className="min-w-0 flex-1">
        <TaskProgressField {...props} />
      </div>
    </div>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  const t = useTranslations("components.spaces.taskProgressField");
  const full = percent >= PERCENT_MAX;
  return (
    <div
      role="progressbar"
      aria-label={TASK_PROGRESS_LABEL(t)}
      aria-valuemin={PERCENT_MIN}
      aria-valuemax={PERCENT_MAX}
      aria-valuenow={percent}
      className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-slate-200"
    >
      <div
        className={`h-full w-full origin-left transition-transform duration-300 ${full ? "bg-green-500" : "bg-blue-500"}`}
        style={{ transform: `scaleX(${percent / PERCENT_MAX})` }}
      />
    </div>
  );
}
