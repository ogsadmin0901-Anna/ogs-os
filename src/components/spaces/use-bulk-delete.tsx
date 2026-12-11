"use client";

// Xoá nhiều việc đã chọn (Backlog + Timeline — EXC-1729): hộp xác nhận + gọi deleteWorkItemsBulk + báo kết quả.
// Câu chữ / luật thông báo: src/lib/work-item-bulk-delete-model.ts.

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteWorkItemsBulk } from "@/actions/work-item-delete";
import { actionErrorMessage } from "@/lib/action-error";
import { BULK_DELETE_MAX, type BulkDeleteResult, type BulkDeleteSkip, type BulkDeleteSkipReason } from "@/lib/work-item-bulk-delete-model";
import type { Translate } from "@/i18n/translate";
import { useTranslations } from "next-intl";

/** Khoá chữ của từng lý do bỏ qua — thứ tự cố định như skipReasonSummary (work-item-bulk-delete-model). */
const REASON_KEYS: readonly [BulkDeleteSkipReason, string][] = [
  ["no-permission", "reason.noPermission"],
  ["in-pipeline", "reason.inPipeline"],
  ["epic", "reason.epic"],
  ["not-found", "reason.notFound"],
  ["failed", "reason.failed"],
];

function reasonSummary(t: Translate, skipped: readonly BulkDeleteSkip[]): string {
  const counts = new Map<BulkDeleteSkipReason, number>();
  for (const s of skipped) counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1);
  return REASON_KEYS.filter(([r]) => counts.has(r)).map(([r, key]) => t(key, { count: counts.get(r) ?? 0 })).join(", ");
}

/** Thông báo kết quả theo ngôn ngữ giao diện — cùng luật bulkDeleteMessage (work-item-bulk-delete-model). */
function resultMessage(t: Translate, result: BulkDeleteResult): { kind: "success" | "partial" | "none"; text: string } {
  const deleted = result.deletedIds.length;
  const skipped = result.skipped.length;
  if (skipped === 0) return { kind: "success", text: t("deleted", { deleted }) };
  const reasons = reasonSummary(t, result.skipped);
  if (deleted === 0) return { kind: "none", text: t("noneDeleted", { reasons }) };
  const oneGroup = new Set(result.skipped.map((s) => s.reason)).size === 1;
  return { kind: "partial", text: oneGroup ? t("partialOne", { deleted, reasons }) : t("partialMany", { deleted, skipped, reasons }) };
}

/**
 * `request(ids)` mở hộp xác nhận; xác nhận xong gọi `onDone` (bỏ chọn + tải lại). Huỷ → không xoá gì, giữ nguyên lựa chọn (AC6).
 * `busy` = đang xoá: thanh hàng loạt khoá mọi nút.
 */
export function useBulkDelete(onDone: (result: BulkDeleteResult) => void) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.spaces.useBulkDelete");
  const [pendingIds, setPendingIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const request = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length > BULK_DELETE_MAX) {
      toast.error(t("limit", { max: BULK_DELETE_MAX }));
      return;
    }
    setPendingIds(ids);
  }, [t]);

  const cancel = useCallback(() => setPendingIds(null), []);

  async function confirm() {
    if (!pendingIds || busy) return;
    setBusy(true);
    try {
      const result = await deleteWorkItemsBulk(pendingIds);
      const { kind, text } = resultMessage(t, result);
      if (kind === "success") toast.success(text);
      else if (kind === "partial") toast.warning(text, { duration: 8000 });
      else toast.error(text, { duration: 8000 });
      setPendingIds(null);
      onDone(result);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocVuiLong")));
      setPendingIds(null);
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={pendingIds !== null}
      title={t("confirmTitle", { count: pendingIds?.length ?? 0 })}
      description={tlLibText("BULK_DELETE_CONFIRM_DESCRIPTION")}
      confirmLabel={t("xoa")}
      cancelLabel={t("huy")}
      variant="danger"
      busy={busy}
      busyLabel={t("dangXoa")}
      onConfirm={confirm}
      onCancel={cancel}
    />
  );

  return { request, busy, dialog };
}
