"use client";

import { useCallback, useMemo, useRef, useState, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { deleteMyTask, setMyTaskArchived } from "@/actions/my-task-archive";
import { actionErrorMessage } from "@/lib/action-error";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import {
  NO_TASK_ROW_OVERRIDES,
  taskRowKey,
  taskRowShown,
  withTaskRowOverrides,
  type TaskRowItem,
  type TaskRowOverrides,
} from "@/lib/task-row/task-row-model";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { useOnParentClosed } from "@/components/parent-close/parent-close-store";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { MyTaskQuickSheet } from "@/components/my-tasks/my-task-quick-sheet";
import { codeAndName } from "@/lib/trash/trash-model";
import type { TaskRowControls } from "./task-list-row";

// OGS-306 — thao tác của dòng việc dùng chung cho các danh sách dữ liệu máy chủ (trang Khách / Nhãn / Dự án): tick, Sửa (hộp sửa nhanh), Lưu trữ
// / Bỏ lưu trữ (riêng người xem — OGS-270), Xoá (hộp xác nhận). Dùng lại đúng action của màn Việc của tôi (setMyTaskArchived, deleteMyTask,
// updateWorkItem / updateSubItem trong hộp sửa, luồng tick) — không có luật mới. Bấm xong đổi tại chỗ (dòng ẩn / đổi trạng thái ngay) rồi tải lại
// dữ liệu máy chủ (router.refresh); máy chủ lỗi (đang chạy dây chuyền AI, thiếu quyền…) → báo lỗi, dòng giữ nguyên.

/** "Mở chi tiết" của hộp sửa nhanh: Task → màn việc gọn; loại khác → trang việc trong không gian; việc con → việc cha. */
export const taskRowDetailHref = (row: TaskRowItem): string =>
  workItemOpenHref({ spaceId: row.spaceId, workItemId: row.workItemId, typeName: row.kind === "item" ? row.typeName : undefined });

/** "Bây giờ" + hôm nay (giờ VN) của danh sách — lấy 1 lần lúc mở (tô đỏ trễ hạn, chữ Hôm nay / Ngày mai). */
export function useTaskRowClock(): { now: Date; today: Ymd } {
  const [now] = useState(() => new Date());
  return useMemo(() => ({ now, today: vnYmd(now) }), [now]);
}

export interface TaskRowActions {
  /** Dòng sau khi áp thay đổi vừa bấm (trạng thái, lưu trữ). */
  view: <R extends TaskRowItem>(row: R) => R;
  /** Dòng có hiện không (vừa xoá → ẩn; đã lưu trữ → chỉ khi bật "Hiện việc đã lưu trữ"). */
  shown: (row: TaskRowItem, showArchived: boolean) => boolean;
  controls: TaskRowControls;
  /** Luồng tick của 1 dòng. */
  complete: (row: TaskRowItem) => CompleteTaskHandlers;
  /** Hộp sửa nhanh + hộp xác nhận xoá — đặt 1 lần trong danh sách. */
  dialogs: ReactNode;
}

/**
 * `data` = dữ liệu máy chủ của danh sách (đổi khi tải lại) — thay đổi tại chỗ chỉ giữ tới khi dữ liệu mới về. `onOpen` = mở chi tiết việc
 * (khi tick gặp việc bắt buộc minh chứng). `watchIds` = id việc / việc con đang hiện (OGS-314): việc nào đổi trạng thái ở máy khác, hoặc người
 * dùng quay lại tab → tải lại dữ liệu máy chủ (router.refresh, các danh sách cùng trang gộp 1 lần).
 */
export function useTaskRowActions({
  data,
  onOpen,
  watchIds = [],
}: {
  data: unknown;
  onOpen: (row: TaskRowItem) => void;
  watchIds?: Iterable<string>;
}): TaskRowActions {
  const t = useTranslations("components.myTasks.myTasksView");
  const router = useRouter();
  const mobile = useMediaQuery(MY_WORK_MOBILE_QUERY, false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<TaskRowItem | null>(null);
  const [deleting, setDeleting] = useState<TaskRowItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  // Thay đổi tại chỗ gắn với bản dữ liệu đang hiện: dữ liệu máy chủ mới về (sau router.refresh) → tự bỏ.
  const [state, setState] = useState<{ data: unknown; o: TaskRowOverrides }>({ data, o: NO_TASK_ROW_OVERRIDES });
  const overrides = state.data === data ? state.o : NO_TASK_ROW_OVERRIDES;
  const patch = useCallback(
    (fn: (o: TaskRowOverrides) => TaskRowOverrides) => setState((cur) => ({ data, o: fn(cur.data === data ? cur.o : NO_TASK_ROW_OVERRIDES) })),
    [data],
  );
  const setStatus = useCallback(
    (row: TaskRowItem, status: WorkItemStatus) => patch((o) => ({ ...o, status: new Map(o.status).set(taskRowKey(row), status) })),
    [patch],
  );
  const refresh = useCallback(() => router.refresh(), [router]);
  // OGS-239: người vừa bấm Có ở hộp "Đóng luôn việc cha?" → tải lại.
  useOnParentClosed(refresh);
  // OGS-314: đồng bộ trạng thái giữa các máy — mọi danh sách dòng việc trên trang cùng router.refresh → gom chung 1 lần tải.
  useTaskStatusSync({ itemIds: watchIds, reload: refresh, shareKey: "router-refresh" });

  const archiveRef = useRef<(row: TaskRowItem, archived: boolean) => void>(() => {});
  const archive = useCallback(
    (row: TaskRowItem, archived: boolean) => {
      const key = taskRowKey(row);
      setOpenKey(null);
      patch((o) => ({ ...o, archived: new Map(o.archived).set(key, archived) }));
      setMyTaskArchived({ kind: row.kind, id: row.id, archived })
        .then(() => {
          toast.success(archived ? t("daLuuTru", { title: row.title }) : t("daBoLuuTru", { title: row.title }), {
            action: { label: t("hoanTac"), onClick: () => archiveRef.current(row, !archived) },
          });
          refresh();
        })
        .catch((err: unknown) => {
          patch((o) => {
            const next = new Map(o.archived);
            next.delete(key);
            return { ...o, archived: next };
          });
          toast.error(actionErrorMessage(err, archived ? t("chuaLuuTruDuoc") : t("chuaBoLuuTruDuoc")));
        });
    },
    [patch, refresh, t],
  );
  useEffect(() => {
    archiveRef.current = archive;
  }, [archive]);

  const cancelDelete = useCallback(() => {
    if (deleteBusy) return;
    setDeleting(null);
    setOpenKey(null);
  }, [deleteBusy]);
  const confirmDelete = useCallback(async () => {
    if (!deleting || deleteBusy) return;
    const row = deleting;
    setDeleteBusy(true);
    try {
      await deleteMyTask({ kind: row.kind, id: row.id });
      patch((o) => ({ ...o, removed: new Set(o.removed).add(taskRowKey(row)) }));
      toast.success(t("daXoaViec", { title: row.key || row.title }));
      refresh();
    } catch (err) {
      // Máy chủ chặn (đang chạy dây chuyền AI, thiếu quyền…) → báo lỗi, dòng còn nguyên.
      toast.error(actionErrorMessage(err, t("chuaXoaDuoc")));
    } finally {
      setDeleteBusy(false);
      setDeleting(null);
      setOpenKey(null);
    }
  }, [deleting, deleteBusy, patch, refresh, t]);

  const complete = useCallback(
    (row: TaskRowItem): CompleteTaskHandlers => ({
      onCompleted: (change) => {
        setStatus(row, change.to);
        refresh();
      },
      onUndone: (change) => {
        setStatus(row, change.to);
        refresh();
      },
      onEvidence: () => onOpen(row),
    }),
    [setStatus, refresh, onOpen],
  );

  const controls = useMemo<TaskRowControls>(
    () => ({ openKey, setOpenKey, onEdit: setEditing, onArchive: archive, onDelete: setDeleting }),
    [openKey, archive],
  );
  const view = useCallback(<R extends TaskRowItem>(row: R): R => withTaskRowOverrides(row, overrides), [overrides]);
  const shown = useCallback((row: TaskRowItem, showArchived: boolean) => taskRowShown(row, overrides, showArchived), [overrides]);

  const dialogs = (
    <>
      {editing && (
        <MyTaskQuickSheet
          key={taskRowKey(editing)}
          entry={editing}
          mobile={mobile}
          subtitle={editing.key || undefined}
          detailHref={taskRowDetailHref(editing)}
          onClose={() => setEditing(null)}
          onSaved={(row, saved) => {
            if (saved.status) setStatus(row, saved.status);
            refresh();
          }}
          onArchive={archive}
          onDelete={setDeleting}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? t("xoaViecHoi", { title: deleting.kind === "subtask" ? deleting.key || deleting.title : codeAndName(deleting.key || null, deleting.title) }) : ""}
        description={deleting ? (deleting.kind === "subtask" ? t("xoaViecConMoTa") : t("xoaViecMoTa")) : undefined}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        busy={deleteBusy}
        busyLabel={t("dangXoa")}
        variant="danger"
        onConfirm={() => void confirmDelete()}
        onCancel={cancelDelete}
      />
    </>
  );

  return { view, shown, controls, complete, dialogs };
}
