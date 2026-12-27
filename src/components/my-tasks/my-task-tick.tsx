"use client";

import { useState, type MouseEvent } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { reopenTaskFromButton } from "@/actions/complete-task";
import { tickClickable, tickStateOf } from "@/lib/my-task-quick-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { useCompleteMode } from "@/components/complete-task/complete-eligibility";
import { useCompleteTask, type CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { SubmitReviewDialog } from "@/components/task-review/submit-review-dialog";

// OGS-189 — ô tick trên dòng việc của màn Việc của tôi, thay nút "Hoàn thành" 1 chạm (OGS-136). Luật: src/lib/my-task-quick-model.ts.
//  - Tick → luồng nút Hoàn thành (còn việc con → hỏi; thiếu minh chứng → mở chi tiết việc; có Người duyệt → hộp Trình) — báo "Đã hoàn thành.".
//  - Bỏ tick việc Hoàn thành → Cần làm (reopenTaskFromButton), báo "Đã mở lại việc.".
//  - Chờ duyệt: khoá với mọi người (rê chuột "Việc đang chờ duyệt"); Đã hủy / không có quyền: khoá.
// Màn cha nhận onCompleted (cả khi mở lại) để đổi trạng thái tại chỗ → 4 ô số, tiến độ, số Không gian đổi ngay, rồi tải lại.

/** Đủ để tick: việc / việc con + trạng thái + tên (OGS-306: dòng việc dùng chung của mọi danh sách, không chỉ Việc của tôi). */
export type TickEntry = Pick<MyWorkEntry, "kind" | "id" | "status" | "title">;

export function TaskTick({ entry, handlers, size = "md" }: { entry: TickEntry; handlers?: CompleteTaskHandlers; size?: "md" | "lg" }) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const task = { kind: entry.kind, id: entry.id };
  const mode = useCompleteMode(task);
  const { run, pending, dialog } = useCompleteTask();
  const [reopening, setReopening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Trạng thái vừa đổi tại chỗ (màn cha chưa kịp tải lại) — màn cha gửi trạng thái mới thì dùng của màn cha.
  const [local, setLocal] = useState<{ base: WorkItemStatus; status: WorkItemStatus } | null>(null);
  const status = local && local.base === entry.status ? local.status : entry.status;
  const state = tickStateOf(status, mode === undefined ? undefined : mode !== null);
  const busy = pending || reopening;
  const checked = status === "DONE";

  const hint =
    state === "review" ? t("dangChoDuyet")
    : state === "cancelled" ? t("viecDaHuy")
    : state === "denied" ? t("khongCoQuyenTick")
    : state === "reopen" ? t("boTickMoLai", { title: entry.title })
    : t("tickHoanThanh", { title: entry.title });

  const click = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (busy || !tickClickable(state) || !mode) return;
    const base = entry.status;
    if (state === "reopen") {
      setReopening(true);
      reopenTaskFromButton({ task })
        .then((res) => {
          setLocal({ base, status: res.to });
          toast.success(t("daMoLaiViec"));
          handlers?.onCompleted?.({ task, from: res.from, to: res.to });
        })
        .catch((err: unknown) => toast.error(actionErrorMessage(err, t("khongMoLaiDuoc"))))
        .finally(() => setReopening(false));
      return;
    }
    // Có Người duyệt / HR & FIN → hộp Trình (bắt buộc kết quả) như nút cũ.
    if (mode === "submit") {
      setSubmitting(true);
      return;
    }
    void run(
      task,
      mode,
      {
        onEvidence: handlers?.onEvidence,
        onCompleted: (change) => {
          setLocal({ base, status: change.to });
          handlers?.onCompleted?.(change);
        },
        onUndone: (change) => {
          setLocal({ base, status: change.to });
          handlers?.onUndone?.(change);
        },
      },
      { doneText: t("daHoanThanh") },
    );
  };

  const box = size === "lg" ? "h-6 w-6" : "h-[18px] w-[18px]";
  return (
    <>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-disabled={!tickClickable(state) || busy}
        aria-busy={busy || state === "pending"}
        aria-label={hint}
        title={hint}
        onClick={click}
        onPointerDown={(e) => e.stopPropagation()}
        data-task-tick={state}
        className={cn(
          // Vùng chạm lớn hơn ô (after:-inset) — điện thoại ≥ 44px.
          "relative inline-flex shrink-0 items-center justify-center rounded-[5px] border transition-colors after:absolute after:content-['']",
          size === "lg" ? "after:-inset-2.5" : "after:-inset-1.5",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40",
          box,
          checked ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white text-transparent",
          tickClickable(state) && !busy
            ? checked
              ? "cursor-pointer hover:bg-emerald-700"
              : "cursor-pointer hover:border-emerald-500 hover:text-emerald-500"
            : "cursor-not-allowed opacity-60",
          state === "review" && "border-dashed border-violet-400 bg-violet-50",
        )}
      >
        {busy ? (
          <LoaderCircle size={12} aria-hidden className="animate-spin text-slate-500" />
        ) : (
          <Check size={size === "lg" ? 15 : 12} strokeWidth={3} aria-hidden />
        )}
      </button>
      {dialog}
      <SubmitReviewDialog
        open={submitting}
        workItemId={entry.id}
        title={entry.title}
        onCancel={() => setSubmitting(false)}
        onSubmitted={(result) => {
          const base = entry.status;
          setSubmitting(false);
          setLocal({ base, status: result.to });
          toast.success(t("daTrinhDuyet"));
          handlers?.onCompleted?.({ task, from: result.from as WorkItemStatus, to: result.to });
        }}
      />
    </>
  );
}
