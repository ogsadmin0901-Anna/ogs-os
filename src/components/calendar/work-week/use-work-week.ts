"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getWorkWeek, setTaskProgress } from "@/actions/work-week";
import { updateSubtask } from "@/actions/work-items";
import { offerParentClose, useOnParentClosed } from "@/components/parent-close/parent-close-store";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import type { WeekChecklistItem, WeekTask, WorkWeekView } from "@/lib/work-week/types";
import { applyChecklistProgress, applyChecklistToTasks, applyManualProgress, clampPercent } from "./work-week-format";
import { useTranslations } from "next-intl";

// Dữ liệu tab "Tuần làm việc": tải theo (người, tuần), cập nhật LẠC QUAN (% tay, tick checklist) — lỗi thì
// trả lại giá trị cũ + toast.

interface WeekRequest {
  person: string;
  weekStart: Ymd;
}

interface UseWorkWeekOptions {
  request: WeekRequest;
  initialView: WorkWeekView | null;
  initialError: string | null;
}

const sameRequest = (a: WeekRequest, b: WeekRequest) => a.person === b.person && a.weekStart === b.weekStart;
const taskKey = (t: Pick<WeekTask, "kind" | "id">) => `${t.kind}:${t.id}`;

export function useWorkWeek({ request, initialView, initialError }: UseWorkWeekOptions) {
  const tr = useTranslations("components.calendar.workWeek.useWorkWeek");
  const [view, setView] = useState<WorkWeekView | null>(initialView);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const loadedRef = useRef<WeekRequest | null>(initialView ? request : null);
  const seqRef = useRef(0);
  // Bản đã hiển thị gần nhất — chụp lại trước khi tick checklist để trả về khi lỗi.
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const load = useCallback(async (req: WeekRequest, silent: boolean) => {
    const seq = ++seqRef.current;
    if (!silent) setLoading(true);
    try {
      const next = await getWorkWeek({ person: req.person, weekStart: req.weekStart });
      if (seq !== seqRef.current) return;
      loadedRef.current = req;
      setView(next);
      setError(null);
    } catch (err) {
      if (seq !== seqRef.current) return;
      if (silent) toast.error(actionErrorMessage(err, tr("khongTaiLaiDuocTuan")));
      else setError(actionErrorMessage(err, tr("khongTaiDuocTuanLam")));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [tr]);

  // Đổi người / tuần (hoặc bấm Thử lại) → tải; tuần đã có sẵn từ server thì bỏ qua lần đầu.
  useEffect(() => {
    if (version === 0 && loadedRef.current && sameRequest(loadedRef.current, request)) return;
    void load(request, false);
  }, [load, request, version]);

  const retry = useCallback(() => setVersion((v) => v + 1), []);
  // OGS-239: người vừa bấm Có ở hộp "Đóng luôn việc cha?" → tải lại tuần (trạng thái việc cha).
  useOnParentClosed(retry);

  /** Thay 1 việc theo hàm (giữ nguyên phần còn lại). */
  const patchTasks = useCallback((fn: (tasks: WeekTask[]) => WeekTask[]) => {
    setView((v) => (v ? { ...v, tasks: fn(v.tasks) } : v));
  }, []);

  const restoreTask = useCallback(
    (snapshot: WeekTask) => patchTasks((tasks) => tasks.map((t) => (taskKey(t) === taskKey(snapshot) ? snapshot : t))),
    [patchTasks],
  );

  const setProgress = useCallback(
    async (task: WeekTask, percent: number, today: Ymd) => {
      const value = clampPercent(percent);
      patchTasks((tasks) => tasks.map((t) => (taskKey(t) === taskKey(task) ? applyManualProgress(t, value, today) : t)));
      try {
        const res = await setTaskProgress({ kind: task.kind, id: task.id, percent: value });
        if (res.progress !== value) {
          patchTasks((tasks) => tasks.map((t) => (taskKey(t) === taskKey(task) ? applyManualProgress(t, res.progress, today) : t)));
        }
        offerParentClose(res.parentReadyToClose); // OGS-239: việc con cuối cùng xong → hỏi "Đóng luôn việc cha?".
      } catch (err) {
        restoreTask(task);
        toast.error(actionErrorMessage(err, tr("khongCapNhatDuocTien")));
      }
    },
    [patchTasks, restoreTask, tr],
  );

  const toggleChecklist = useCallback(
    async (item: WeekChecklistItem, done: boolean, today: Ymd) => {
      const before = viewRef.current?.tasks ?? null;
      patchTasks((tasks) => applyChecklistToTasks(tasks, item.id, done, today));
      try {
        const saved = await updateSubtask(item.id, { status: done ? "DONE" : "TODO" });
        offerParentClose(saved.parentReadyToClose);
      } catch (err) {
        // Trả lại đúng các việc liên quan (việc cha + subtask) theo bản chụp trước khi tick.
        if (before) {
          const touched = new Map(before.map((t) => [taskKey(t), t]));
          patchTasks((tasks) =>
            tasks.map((t) => {
              const old = touched.get(taskKey(t));
              const related = (t.kind === "subtask" && t.id === item.id) || t.checklistItems.some((c) => c.id === item.id);
              return old && related ? old : t;
            }),
          );
        }
        toast.error(actionErrorMessage(err, tr("khongCapNhatDuocChecklist")));
      }
    },
    [patchTasks, tr],
  );

  /** % 1 subtask trong checklist (lạc quan → setTaskProgress; lỗi trả lại các việc liên quan). */
  const setChecklistProgress = useCallback(
    async (item: WeekChecklistItem, percent: number, today: Ymd) => {
      const before = viewRef.current?.tasks ?? null;
      patchTasks((tasks) => applyChecklistProgress(tasks, item.id, percent, today));
      try {
        const res = await setTaskProgress({ kind: "subtask", id: item.id, percent });
        offerParentClose(res.parentReadyToClose);
      } catch (err) {
        if (before) patchTasks(() => before);
        toast.error(actionErrorMessage(err, tr("khongCapNhatDuocTien2")));
      }
    },
    [patchTasks, tr],
  );

  return { view, error, loading, retry, setProgress, toggleChecklist, setChecklistProgress };
}
