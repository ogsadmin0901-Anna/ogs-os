"use client";

// Xoá nhiều việc đã chọn (Backlog + Timeline — EXC-1729): hộp xác nhận + gọi deleteWorkItemsBulk + báo kết quả.
// Câu chữ / luật thông báo: src/lib/work-item-bulk-delete-model.ts.

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteWorkItemsBulk } from "@/actions/work-item-delete";
import { actionErrorMessage } from "@/lib/action-error";
import {
  BULK_DELETE_CONFIRM_DESCRIPTION,
  BULK_DELETE_MAX,
  bulkDeleteConfirmTitle,
  bulkDeleteLimitMessage,
  bulkDeleteMessage,
  type BulkDeleteResult,
} from "@/lib/work-item-bulk-delete-model";

/**
 * `request(ids)` mở hộp xác nhận; xác nhận xong gọi `onDone` (bỏ chọn + tải lại). Huỷ → không xoá gì, giữ nguyên lựa chọn (AC6).
 * `busy` = đang xoá: thanh hàng loạt khoá mọi nút.
 */
export function useBulkDelete(onDone: (result: BulkDeleteResult) => void) {
  const [pendingIds, setPendingIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const request = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length > BULK_DELETE_MAX) {
      toast.error(bulkDeleteLimitMessage());
      return;
    }
    setPendingIds(ids);
  }, []);

  const cancel = useCallback(() => setPendingIds(null), []);

  async function confirm() {
    if (!pendingIds || busy) return;
    setBusy(true);
    try {
      const result = await deleteWorkItemsBulk(pendingIds);
      const { kind, text } = bulkDeleteMessage(result);
      if (kind === "success") toast.success(text);
      else if (kind === "partial") toast.warning(text, { duration: 8000 });
      else toast.error(text, { duration: 8000 });
      setPendingIds(null);
      onDone(result);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được, vui lòng thử lại"));
      setPendingIds(null);
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={pendingIds !== null}
      title={bulkDeleteConfirmTitle(pendingIds?.length ?? 0)}
      description={BULK_DELETE_CONFIRM_DESCRIPTION}
      confirmLabel="Xoá"
      cancelLabel="Huỷ"
      variant="danger"
      busy={busy}
      busyLabel="Đang xoá…"
      onConfirm={confirm}
      onCancel={cancel}
    />
  );

  return { request, busy, dialog };
}
