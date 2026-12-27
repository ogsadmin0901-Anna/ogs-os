"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { completeTaskFromButton, undoCompleteFromButton } from "@/actions/complete-task";
import { actionErrorMessage } from "@/lib/action-error";
import { isReviewMode, type CompleteMode, type CompleteTaskRef } from "@/lib/complete-task-model";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { offerParentClose } from "@/components/parent-close/parent-close-store";

// Thao tác nút "Hoàn thành" / "Gửi duyệt" dùng chung (OGS-136): còn việc con chưa xong → hỏi "Còn n việc con chưa xong, vẫn hoàn
// thành?"; thiếu minh chứng → báo lỗi + onEvidence (màn mở chi tiết việc); lưu được → toast ~5 giây có "Hoàn tác". Hoàn tác chạy
// cả khi nút đã gỡ khỏi màn (thẻ biến khỏi danh sách) — chỉ dùng callback màn cha truyền vào.

export const UNDO_TOAST_MS = 5000;

/** Kết quả 1 lần bấm: việc đổi từ `from` sang `to`. */
export interface CompleteTaskChange {
  task: CompleteTaskRef;
  from: WorkItemStatus;
  to: WorkItemStatus;
}

export interface CompleteTaskHandlers {
  /** Đã lưu (Xong / Chờ duyệt) — màn bỏ thẻ khỏi danh sách / cập nhật trạng thái. */
  onCompleted?: (change: CompleteTaskChange) => void;
  /** Đã hoàn tác — change.to là trạng thái hiện tại (= trạng thái cũ). */
  onUndone?: (change: CompleteTaskChange) => void;
  /** Loại việc bắt buộc minh chứng mà chưa có link — màn mở chi tiết việc. */
  onEvidence?: () => void;
}

type Ask = { count: number; mode: CompleteMode; resolve: (ok: boolean) => void };

export function useCompleteTask() {
  const t = useTranslations("components.completeTask");
  const [pending, setPending] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const busyRef = useRef(false);

  const confirmChildren = useCallback(
    (count: number, mode: CompleteMode) => new Promise<boolean>((resolve) => setAsk({ count, mode, resolve })),
    [],
  );

  const run = useCallback(
    // Trả thay đổi đã lưu (Xong / Chờ duyệt); null = không lưu (đang bận, bỏ ở hộp hỏi việc con, thiếu minh chứng, lỗi) — ô tick bỏ trạng
    // thái vừa bấm (OGS-314).
    async (
      task: CompleteTaskRef,
      mode: CompleteMode,
      handlers: CompleteTaskHandlers = {},
      opts: { doneText?: string } = {},
    ): Promise<CompleteTaskChange | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setPending(true);
      // Chữ dùng sau khi nút có thể đã gỡ (Hoàn tác trên toast).
      const text = {
        done: isReviewMode(mode) ? t("daGuiDuyet") : (opts.doneText ?? t("daHoanThanh")),
        undo: t("hoanTac"),
        undone: t("daHoanTac"),
        undoFailed: t("khongHoanTacDuoc"),
      };
      try {
        let res = await completeTaskFromButton({ task });
        if (res.result === "confirm") {
          setPending(false);
          const ok = await confirmChildren(res.openChildren, mode);
          if (!ok) return null;
          setPending(true);
          res = await completeTaskFromButton({ task, force: true });
        }
        if (res.result === "evidence") {
          toast.error(t("canLinkKetQua"));
          handlers.onEvidence?.();
          return null;
        }
        if (res.result !== "done") return null;
        const change: CompleteTaskChange = { task, from: res.from, to: res.to };
        const blockedReason = res.blockedReason;
        handlers.onCompleted?.(change);
        // OGS-239: việc con cuối cùng vừa xong → hỏi "Đóng luôn việc cha?" (việc cha không tự đóng).
        offerParentClose(res.parentReadyToClose);
        let undoing = false;
        toast.success(text.done, {
          duration: UNDO_TOAST_MS,
          action: {
            label: text.undo,
            onClick: () => {
              if (undoing) return;
              undoing = true;
              undoCompleteFromButton({ task, from: change.from, to: change.to, blockedReason })
                .then(() => {
                  toast.success(text.undone);
                  handlers.onUndone?.({ task, from: change.to, to: change.from });
                })
                .catch((err: unknown) => toast.error(actionErrorMessage(err, text.undoFailed)));
            },
          },
        });
        return change;
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongHoanThanhDuoc")));
        return null;
      } finally {
        busyRef.current = false;
        setPending(false);
      }
    },
    [confirmChildren, t],
  );

  const close = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };

  const dialog = (
    <ConfirmDialog
      open={ask !== null}
      title={(ask && isReviewMode(ask.mode)) ? t("conViecConGuiDuyet", { count: ask?.count ?? 0 }) : t("conViecCon", { count: ask?.count ?? 0 })}
      confirmLabel={(ask && isReviewMode(ask.mode)) ? t("vanGuiDuyet") : t("vanHoanThanh")}
      cancelLabel={t("huy")}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  );

  /** Đang hỏi "Còn n việc con chưa xong…" — ô tick tạm hiện trạng thái cũ. */
  return { run, pending, asking: ask !== null, dialog };
}
