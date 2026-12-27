"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { reopenTaskFromButton } from "@/actions/complete-task";
import { REOPEN_STATUS, tickClickable, tickStateOf } from "@/lib/my-task-quick-model";
import { isReviewMode } from "@/lib/complete-task-model";
import { TICK_STALE_GRACE_MS, pendingHold, settledHold, tickShownStatus, type TickHold } from "@/lib/task-sync/tick-hold-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { useCompleteMode } from "@/components/complete-task/complete-eligibility";
import { useCompleteTask, type CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { SubmitReviewDialog } from "@/components/task-review/submit-review-dialog";

// OGS-189 — ô tick trên dòng việc của màn Việc của tôi, thay nút "Hoàn thành" 1 chạm (OGS-136). Luật: src/lib/my-task-quick-model.ts.
//  - Tick → luồng nút Hoàn thành (còn việc con → hỏi; thiếu minh chứng → mở chi tiết việc; có Người duyệt → hộp Trình) — báo "Đã hoàn thành.".
//  - Bỏ tick việc Hoàn thành → Cần làm (reopenTaskFromButton), báo "Đã mở lại việc.".
//  - Chờ duyệt: khoá với mọi người (rê chuột "Việc đang chờ duyệt"); Đã hủy / không có quyền: khoá.
// Màn cha nhận onCompleted (cả khi mở lại) để đổi trạng thái tại chỗ → 4 ô số, tiến độ, số Không gian đổi ngay, rồi tải lại.
// OGS-314: bấm là ô đổi NGAY (giữ trạng thái vừa bấm tới khi máy chủ trả lời); máy chủ lưu xong, bản tải gửi đi trước lúc tick về muộn (còn
// trạng thái cũ — trạng thái đang hiện lúc bấm hoặc trạng thái "từ" máy chủ trả) không bật ô lại trong TICK_STALE_GRACE_MS — luật: src/lib/task-sync/tick-hold-model.ts. Hết khoảng giữ → theo màn cha
// (máy khác bỏ tick vẫn thấy đúng).

/** Đủ để tick: việc / việc con + trạng thái + tên (OGS-306: dòng việc dùng chung của mọi danh sách, không chỉ Việc của tôi). */
export type TickEntry = Pick<MyWorkEntry, "kind" | "id" | "status" | "title">;

export function TaskTick({ entry, handlers, size = "md" }: { entry: TickEntry; handlers?: CompleteTaskHandlers; size?: "md" | "lg" }) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const task = { kind: entry.kind, id: entry.id };
  const mode = useCompleteMode(task);
  const { run, pending, asking, dialog } = useCompleteTask();
  const [reopening, setReopening] = useState(false);
  // Đang mở hộp Trình: trạng thái đang hiện lúc bấm (dữ liệu cũ khi trình xong); null = đóng.
  const [submitBase, setSubmitBase] = useState<WorkItemStatus | null>(null);
  // Trạng thái vừa bấm / vừa lưu (màn cha chưa kịp tải lại, hoặc bản tải cũ về muộn) — tick-hold-model.ts.
  const [hold, setHold] = useState<TickHold<WorkItemStatus> | null>(null);
  // Đang hỏi "Còn n việc con…" → hiện trạng thái cũ tới khi người chọn.
  const status = tickShownStatus(asking ? null : hold, entry.status);
  // Máy chủ đã trả lời → giữ thêm TICK_STALE_GRACE_MS rồi theo màn cha.
  useEffect(() => {
    if (!hold?.settled) return;
    const timer = setTimeout(() => setHold((cur) => (cur === hold ? null : cur)), TICK_STALE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [hold]);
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
    const base = status;
    if (state === "reopen") {
      setReopening(true);
      setHold(pendingHold(base, REOPEN_STATUS));
      reopenTaskFromButton({ task })
        .then((res) => {
          setHold(settledHold([base, res.from], res.to));
          toast.success(t("daMoLaiViec"));
          handlers?.onCompleted?.({ task, from: res.from, to: res.to });
        })
        .catch((err: unknown) => {
          setHold(null);
          toast.error(actionErrorMessage(err, t("khongMoLaiDuoc")));
        })
        .finally(() => setReopening(false));
      return;
    }
    // Có Người duyệt / HR & FIN → hộp Trình (bắt buộc kết quả) như nút cũ — ô chưa đổi tới khi trình xong.
    if (mode === "submit") {
      setSubmitBase(base);
      return;
    }
    setHold(pendingHold(base, isReviewMode(mode) ? "IN_REVIEW" : "DONE"));
    void run(
      task,
      mode,
      {
        onEvidence: handlers?.onEvidence,
        onCompleted: (change) => {
          setHold(settledHold([base, change.from], change.to));
          handlers?.onCompleted?.(change);
        },
        onUndone: (change) => {
          // Hoàn tác: giữ trạng thái cũ trước bản tải còn Xong.
          setHold(settledHold([base, change.from], change.to));
          handlers?.onUndone?.(change);
        },
      },
      { doneText: t("daHoanThanh") },
    ).then((change) => {
      // Không lưu (bỏ ở hộp hỏi, thiếu minh chứng, lỗi) → ô về trạng thái của màn cha.
      if (!change) setHold((cur) => (cur && !cur.settled ? null : cur));
    });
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
        open={submitBase !== null}
        workItemId={entry.id}
        title={entry.title}
        onCancel={() => setSubmitBase(null)}
        onSubmitted={(result) => {
          const from = result.from as WorkItemStatus;
          setHold(settledHold(submitBase ? [submitBase, from] : [from], result.to));
          setSubmitBase(null);
          toast.success(t("daTrinhDuyet"));
          handlers?.onCompleted?.({ task, from: result.from as WorkItemStatus, to: result.to });
        }}
      />
    </>
  );
}
