"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { WorkItemStatus } from "@prisma/client";
import { getCalendarTaskDetail, setCalendarTaskStatus } from "@/actions/calendar-tasks";
import { setTaskProgress } from "@/actions/work-week";
import { offerParentClose, useOnParentClosed } from "@/components/parent-close/parent-close-store";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import { checklistPercent, taskPercent } from "@/lib/work-week/progress";
import type { CalendarTaskDetail, CalendarTaskRef, TimeBlockItem } from "@/lib/time-block-types";
import { errorMessage } from "./calendar-constants";
import { useTranslations } from "next-intl";

// Dữ liệu popup chi tiết việc: tải getCalendarTaskDetail; đổi trạng thái / tick checklist LẠC QUAN (áp ngay, server
// trả chi tiết mới thì thay; lỗi → trả lại như cũ + toast). Mỗi lần chỉ 1 thay đổi đang gửi.

export interface TaskStatusChange {
  task: CalendarTaskRef;
  status: WorkItemStatus;
  /** Lý do khi chuyển sang Bị chặn (OGS-35). */
  blockedReason?: string;
}

/** % mới của 1 việc sau khi đổi trong popup → chip hạn chót / khối trên lưới cập nhật ngay. */
export interface TaskProgressUpdate {
  task: CalendarTaskRef;
  percent: number;
}

/**
 * % của mọi việc trong 1 chi tiết (cùng cách tính với server — taskPercent): chính việc, từng subtask trong checklist và
 * (đang xem subtask) việc cha = trung bình checklist.
 */
export function detailPercents(detail: CalendarTaskDetail): TaskProgressUpdate[] {
  const subtasks: TaskProgressUpdate[] = detail.checklist.map((item) => ({
    task: { kind: "subtask", id: item.id },
    percent: taskPercent({ status: item.status, manual: item.progress }),
  }));
  if (detail.ref.kind === "item") {
    const percent = taskPercent({ status: detail.status, manual: detail.progress, subtasks: detail.checklist });
    return [{ task: detail.ref, percent }, ...subtasks];
  }
  const own = { task: detail.ref, percent: taskPercent({ status: detail.status, manual: detail.progress }) };
  const parentPercent = checklistPercent(detail.checklist);
  const parent = detail.parent && parentPercent !== null ? [{ task: { kind: "item" as const, id: detail.parent.id }, percent: parentPercent }] : [];
  return [own, ...subtasks.filter((item) => item.task.id !== detail.ref.id), ...parent];
}

const sameRef = (a: CalendarTaskRef, b: CalendarTaskRef) => a.kind === b.kind && a.id === b.id;

/** Áp trạng thái mới lên chi tiết: chính việc đang xem và / hoặc 1 mục checklist (subtask). */
function withStatus(detail: CalendarTaskDetail, change: TaskStatusChange): CalendarTaskDetail {
  const checklist =
    change.task.kind === "subtask"
      ? detail.checklist.map((item) => (item.id === change.task.id ? { ...item, status: change.status } : item))
      : detail.checklist;
  return { ...detail, status: sameRef(detail.ref, change.task) ? change.status : detail.status, checklist };
}

export function useTaskDetail(
  ref: CalendarTaskRef,
  onChanged: (change: TaskStatusChange) => void,
  /** Đã lưu trạng thái / % → % mới của việc + checklist (+ việc cha) để lưới cập nhật. */
  onProgress?: (updates: TaskProgressUpdate[]) => void,
) {
  const t = useTranslations("components.spaces.calendar.useTaskDetail");
  const [detail, setDetail] = useState<CalendarTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  /** Id việc / subtask đang gửi thay đổi. */
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingRef = useRef(false);
  /** Đếm lần đổi (trạng thái / %) — bản tải gửi đi TRƯỚC một lần đổi về muộn thì bỏ, không đè thay đổi vừa lưu (OGS-314). */
  const changeSeqRef = useRef(0);
  const { kind, id } = ref;

  useEffect(() => {
    let cancelled = false;
    const seq = changeSeqRef.current;
    setLoading(true);
    getCalendarTaskDetail({ task: { kind, id } })
      .then((next) => {
        if (cancelled || seq !== changeSeqRef.current) return;
        setDetail(next);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err, t("khongTaiDuocChiTiet")));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, id, retryKey, t]);

  const retry = useCallback(() => setRetryKey((key) => key + 1), []);
  // OGS-239: người vừa bấm Có ở hộp "Đóng luôn việc cha?" → đọc lại chi tiết đang mở (trạng thái việc cha / checklist).
  useOnParentClosed(retry);
  // OGS-314: việc đang mở (việc cha, việc trong checklist) đổi trạng thái ở máy khác / quay lại tab → đọc lại ngầm (không đọc khi đang gửi
  // thay đổi — kết quả lưu sẽ thay chi tiết).
  useTaskStatusSync({
    itemIds: [id, detail?.parent?.id, ...(detail?.checklist.map((c) => c.id) ?? [])],
    reload: () => {
      if (!pendingRef.current) retry();
    },
  });

  const changeStatus = useCallback(
    async (change: TaskStatusChange): Promise<void> => {
      if (!detail || pendingRef.current) return;
      const before = detail;
      pendingRef.current = true;
      changeSeqRef.current += 1;
      setPendingId(change.task.id);
      setDetail(withStatus(before, change));
      try {
        const { parentReadyToClose, ...next } = await setCalendarTaskStatus({
          task: change.task,
          status: change.status,
          blockedReason: change.blockedReason,
          view: before.ref,
        });
        setDetail(next);
        onChanged(change);
        onProgress?.(detailPercents(next));
        // OGS-239: tick xong việc con cuối cùng → hỏi "Đóng luôn việc cha?" (việc cha không tự đóng).
        offerParentClose(parentReadyToClose);
      } catch (err) {
        setDetail(before);
        toast.error(errorMessage(err, t("khongDoiDuocTrangThai")));
      } finally {
        pendingRef.current = false;
        setPendingId(null);
      }
    },
    [detail, onChanged, onProgress, t],
  );

  /** % hoàn thành nhập tay (việc không có checklist / subtask) — lạc quan, lỗi thì trả lại + toast. */
  const changeProgress = useCallback(
    async (percent: number, target?: CalendarTaskRef): Promise<void> => {
      if (!detail || pendingRef.current) return;
      const before = detail;
      const ref = target ?? before.ref;
      // Subtask trong checklist → cập nhật dòng checklist (và chính việc nếu đang xem subtask đó).
      const patch = (d: CalendarTaskDetail, value: number): CalendarTaskDetail => ({
        ...d,
        progress: ref.kind === d.ref.kind && ref.id === d.ref.id ? value : d.progress,
        checklist: ref.kind === "subtask" ? d.checklist.map((c) => (c.id === ref.id ? { ...c, progress: value } : c)) : d.checklist,
      });
      pendingRef.current = true;
      changeSeqRef.current += 1;
      setPendingId(ref.id);
      setDetail(patch(before, percent));
      try {
        const { progress, parentReadyToClose } = await setTaskProgress({ kind: ref.kind, id: ref.id, percent });
        setDetail((d) => (d ? patch(d, progress) : d));
        onProgress?.(detailPercents(patch(before, progress)));
        offerParentClose(parentReadyToClose);
      } catch (err) {
        setDetail(before);
        toast.error(errorMessage(err, t("khongCapNhatDuocTien")));
      } finally {
        pendingRef.current = false;
        setPendingId(null);
      }
    },
    [detail, onProgress, t],
  );

  return { detail, loading, error, retry, pendingId, changeStatus, changeProgress };
}

/** Khối trên lưới sau khi % của việc / subtask gắn với nó đổi (giữ nguyên object nếu không liên quan). */
export function blockWithTaskProgress(block: TimeBlockItem, updates: readonly TaskProgressUpdate[]): TimeBlockItem {
  const find = (kind: CalendarTaskRef["kind"], id: string | undefined) =>
    id === undefined ? undefined : updates.find((u) => u.task.kind === kind && u.task.id === id)?.percent;
  const itemPercent = find("item", block.workItem?.id);
  const subtaskPercent = find("subtask", block.subtask?.id);
  const workItem = block.workItem && itemPercent !== undefined && block.workItem.progress !== itemPercent ? { ...block.workItem, progress: itemPercent } : block.workItem;
  const subtask = block.subtask && subtaskPercent !== undefined && block.subtask.progress !== subtaskPercent ? { ...block.subtask, progress: subtaskPercent } : block.subtask;
  return workItem === block.workItem && subtask === block.subtask ? block : { ...block, workItem, subtask };
}

/** Khối trên lưới sau khi việc / subtask gắn với nó đổi trạng thái (giữ nguyên object nếu không liên quan). */
export function blockWithTaskStatus(block: TimeBlockItem, change: TaskStatusChange): TimeBlockItem {
  const { kind, id } = change.task;
  if (kind === "subtask" && block.subtask?.id === id && block.subtask.status !== change.status) {
    return { ...block, subtask: { ...block.subtask, status: change.status } };
  }
  if (kind === "item" && block.workItem?.id === id && block.workItem.status !== change.status) {
    return { ...block, workItem: { ...block.workItem, status: change.status } };
  }
  return block;
}
