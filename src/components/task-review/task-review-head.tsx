"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Clock, LoaderCircle, MessageSquareWarning, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { getTaskReviewState, type TaskReviewState } from "@/actions/task-review";
import { decideTaskReview } from "@/actions/work-items";
import { actionErrorMessage, isActionError } from "@/lib/action-error";
import { ChangeRequestDialog } from "./change-request-dialog";

// Khối Gửi duyệt ở đầu chi tiết task (OGS-153), ngay dưới nút "Gửi duyệt" / "Hoàn thành":
//   - Chờ duyệt: "Đã gửi cho [tên] lúc [giờ]"; Người duyệt / Admin thấy 2 nút "Duyệt" / "Yêu cầu sửa".
//   - Vừa bị Yêu cầu sửa: hộp "Cần sửa: [lý do] — [tên], [giờ]" (nút Gửi duyệt để gửi lại là nút chính phía trên).
// Tự hỏi server (getTaskReviewState); `refreshKey` đổi (trạng thái / Người duyệt) → hỏi lại.

export function TaskReviewHead({ workItemId, refreshKey, onDecided }: {
  workItemId: string;
  refreshKey: string;
  /** Đã Duyệt / Yêu cầu sửa — trạng thái mới của việc. */
  onDecided: (status: string) => void;
}) {
  const t = useTranslations("components.taskReview.head");
  const router = useRouter();
  const [state, setState] = useState<TaskReviewState | null>(null);
  const [busy, setBusy] = useState<"approve" | "changes" | null>(null);
  const [asking, setAsking] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(() => {
    getTaskReviewState(workItemId).then(setState).catch(() => setState(null));
  }, [workItemId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  async function decide(decision: "approve" | "changes", reason?: string) {
    if (busy) return;
    setBusy(decision);
    setDialogError(null);
    try {
      const result = await decideTaskReview({ workItemId, decision, reason });
      toast.success(decision === "approve" ? t("daDuyet") : t("daGuiYeuCauSua"));
      setAsking(false);
      onDecided(result.status);
      load();
    } catch (err) {
      const message = actionErrorMessage(err, t("khongLuuDuoc"));
      if (decision === "changes" && asking) setDialogError(message);
      else toast.error(message);
      // Server từ chối (vd việc đã bị người khác đổi — "Task đã thay đổi, tải lại") → tải lại khối, không ghi đè.
      if (isActionError(err)) {
        load();
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  if (!state?.reviewFlow || !state.notice) return null;

  if (state.notice === "changes" && state.changeRequest) {
    const { reason, by, at } = state.changeRequest;
    return (
      <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
        <p className="flex items-start gap-2">
          <MessageSquareWarning size={16} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
          <span className="min-w-0">
            <span className="font-semibold">{t("canSua")}</span>{" "}
            <span className="whitespace-pre-line break-words">{reason}</span>
            <span className="mt-0.5 block text-[12px] text-amber-700">— {by}, {at}</span>
          </span>
        </p>
      </div>
    );
  }
  if (state.notice !== "pending") return null;

  const name = state.reviewer?.name ?? "";
  return (
    <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5">
      <p className="flex items-start gap-2 text-[13px] text-violet-900">
        <Clock size={16} className="mt-0.5 shrink-0 text-violet-500" aria-hidden />
        <span>{state.submittedAt ? t("daGuiCho", { name, time: state.submittedAt }) : t("dangChoDuyet", { name })}</span>
      </p>
      {state.canDecide && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void decide("approve")} disabled={busy !== null} aria-busy={busy === "approve"}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-[14px] font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 sm:h-9 sm:flex-none">
            {busy === "approve" ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Check size={15} aria-hidden />}
            {busy === "approve" ? t("dangLuu") : t("duyet")}
          </button>
          <button type="button" onClick={() => { setDialogError(null); setAsking(true); }} disabled={busy !== null}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-4 text-[14px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60 sm:h-9 sm:flex-none">
            <Undo2 size={15} aria-hidden />
            {t("yeuCauSua")}
          </button>
        </div>
      )}
      <ChangeRequestDialog open={asking} busy={busy === "changes"} error={dialogError}
        onCancel={() => setAsking(false)} onConfirm={(reason) => void decide("changes", reason)} />
    </div>
  );
}
