"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, CircleDashed, Clock, LoaderCircle, MessageSquareWarning, MinusCircle, RefreshCw, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { getTaskReviewState, type TaskApprovalStepView, type TaskReviewState } from "@/actions/task-review";
import { decideTaskReview } from "@/actions/work-items";
import { actionErrorMessage, actionErrorSource, isActionError } from "@/lib/action-error";
import { TASK_APPROVAL_MSG } from "@/lib/task-approval-model";
import { TASK_REVIEW_MSG } from "@/lib/task-review-model";
import { ChangeRequestDialog } from "./change-request-dialog";

// Khối duyệt ở đầu chi tiết việc (OGS-153 → OGS-172 duyệt 2 cấp), ngay dưới nút "Trình duyệt" / "Hoàn thành":
//   - Chờ duyệt: khối "Duyệt 2 cấp" — Cấp 1 · Manager, Cấp 2 · CEO; mỗi dòng: tên + Chờ / Đã duyệt + giờ / Bỏ qua. Nút Duyệt / Trả sửa
//     chỉ hiện với người được quyết ở cấp đang chờ; Trả sửa mở hộp nhập lý do (rỗng → nút Gửi khoá).
//   - Vừa bị Trả sửa: hộp "Cần sửa: [lý do] — [tên], [giờ]" (nút Trình duyệt để trình lại là nút chính phía trên).
//   - Đang tải / lỗi tải (nút Thử lại). Việc đã đổi trong lúc xem (máy chủ trả "Việc đã thay đổi, tải lại") → báo + nút Tải lại.
// Tự hỏi server (getTaskReviewState); `refreshKey` đổi (trạng thái / Người duyệt) → hỏi lại.

const STALE = new Set<string>([TASK_APPROVAL_MSG.stale, TASK_REVIEW_MSG.stale]);

export function TaskReviewHead({ workItemId, refreshKey, onDecided }: {
  workItemId: string;
  refreshKey: string;
  /** Đã Duyệt / Trả sửa — trạng thái mới của việc. */
  onDecided: (status: string) => void;
}) {
  const t = useTranslations("components.taskReview.head");
  const router = useRouter();
  const [state, setState] = useState<TaskReviewState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<"approve" | "changes" | null>(null);
  const [asking, setAsking] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    getTaskReviewState(workItemId)
      .then((next) => { setState(next); setStale(false); })
      .catch(() => setLoadFailed(true));
  }, [workItemId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  function reload() {
    load();
    router.refresh();
  }

  async function decide(decision: "approve" | "changes", reason?: string) {
    if (busy || !state) return;
    setBusy(decision);
    setDialogError(null);
    try {
      const result = await decideTaskReview({ workItemId, decision, reason, expectedLevel: state.pendingLevel });
      toast.success(decision === "changes" ? t("daTraSua") : result.status === "DONE" ? t("daDuyet") : t("daDuyetCapMot"));
      setAsking(false);
      onDecided(result.status);
      load();
    } catch (err) {
      const message = actionErrorMessage(err, t("khongLuuDuoc"));
      const isStale = STALE.has(actionErrorSource(err));
      if (isStale) {
        // Việc vừa bị người khác đổi (đã duyệt / trả sửa / đổi trạng thái) → không ghi đè, báo tải lại.
        setAsking(false);
        setStale(true);
      } else if (decision === "changes" && asking) setDialogError(message);
      else toast.error(message);
      if (isActionError(err) && !isStale) reload();
    } finally {
      setBusy(null);
    }
  }

  if (!state) {
    if (loadFailed) {
      return (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
          <span className="min-w-0 flex-1">{t("khongTaiDuoc")}</span>
          <button type="button" onClick={load} className="inline-flex h-9 items-center gap-1 rounded-md px-2 font-semibold hover:bg-red-100">
            <RefreshCw size={14} aria-hidden />{t("thuLai")}
          </button>
        </p>
      );
    }
    return null;
  }
  if (!state.reviewFlow || !state.notice) return null;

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

  const waitingFor = state.pendingLevel === 1 ? t("choManager") : state.pendingLevel === 2 ? t("choCeo") : null;
  return (
    <section aria-label={t("duyetHaiCap")} data-approval-block className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="text-[13px] font-semibold text-violet-900">{t("duyetHaiCap")}</h3>
        {waitingFor && <span className="text-[12px] font-medium text-violet-700" data-approval-waiting={state.pendingLevel}>{waitingFor}</span>}
      </div>
      {state.submittedAt && (
        <p className="flex items-center gap-1.5 text-[12px] text-violet-800">
          <Clock size={13} className="shrink-0 text-violet-500" aria-hidden />{t("daTrinhLuc", { time: state.submittedAt })}
        </p>
      )}
      <ul className="divide-y divide-violet-100 overflow-hidden rounded-md border border-violet-100 bg-white">
        {state.steps.map((step) => <StepRow key={step.level} step={step} hrFin={state.hrFin} />)}
      </ul>
      {stale && (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900">
          <span className="min-w-0 flex-1">{t("viecDaThayDoi")}</span>
          <button type="button" onClick={reload} className="inline-flex h-8 items-center gap-1 rounded-md px-2 font-semibold hover:bg-amber-100">
            <RefreshCw size={13} aria-hidden />{t("taiLai")}
          </button>
        </p>
      )}
      {state.canDecide && !stale && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void decide("approve")} disabled={busy !== null} aria-busy={busy === "approve"}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-[14px] font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 sm:h-9 sm:flex-none">
            {busy === "approve" ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Check size={15} aria-hidden />}
            {busy === "approve" ? t("dangLuu") : t("duyet")}
          </button>
          <button type="button" onClick={() => { setDialogError(null); setAsking(true); }} disabled={busy !== null}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-4 text-[14px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60 sm:h-9 sm:flex-none">
            <Undo2 size={15} aria-hidden />
            {t("traSua")}
          </button>
        </div>
      )}
      <ChangeRequestDialog open={asking} busy={busy === "changes"} error={dialogError}
        onCancel={() => setAsking(false)} onConfirm={(reason) => void decide("changes", reason)} />
    </section>
  );
}

function StepRow({ step, hrFin }: { step: TaskApprovalStepView; hrFin: boolean }) {
  const t = useTranslations("components.taskReview.head");
  const label = step.level === 1 ? t("capMotManager") : t("capHaiCeo");
  const who = step.name ?? (step.level === 2 ? t("ceo") : "—");
  let status: ReactNode;
  if (step.state === "approved") {
    status = (
      <span className="inline-flex items-center gap-1 text-emerald-700">
        <Check size={13} aria-hidden />{step.at ? t("daDuyetLuc", { time: step.at }) : t("daDuyetNgan")}
      </span>
    );
  } else if (step.state === "skipped") {
    status = (
      <span className="inline-flex items-center gap-1 text-slate-500">
        <MinusCircle size={13} aria-hidden />{hrFin ? t("boQuaHrFin") : t("boQuaTrinhThang")}
      </span>
    );
  } else {
    status = (
      <span className={`inline-flex items-center gap-1 ${step.state === "pending" ? "font-semibold text-violet-700" : "text-slate-500"}`}>
        {step.state === "pending" ? <Clock size={13} aria-hidden /> : <CircleDashed size={13} aria-hidden />}{t("cho")}
      </span>
    );
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-2.5 py-2 text-[12px]" data-approval-step={step.level} data-state={step.state}>
      <span className="min-w-0">
        <span className="font-medium text-slate-700">{label}</span>
        {step.state !== "skipped" && <span className="text-slate-500"> · {who}</span>}
      </span>
      {status}
    </li>
  );
}
