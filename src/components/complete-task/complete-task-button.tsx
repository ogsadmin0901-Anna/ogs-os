"use client";

import { useState, type MouseEvent } from "react";
import { Check, CheckCircle2, LoaderCircle, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { toast } from "sonner";
import { completeButtonVisible, isReviewMode, type CompleteTaskRef } from "@/lib/complete-task-model";
import { SubmitReviewDialog } from "@/components/task-review/submit-review-dialog";
import { useCompleteMode } from "./complete-eligibility";
import { useCompleteTask, type CompleteTaskChange, type CompleteTaskHandlers } from "./use-complete-task";

// Nút "Hoàn thành" / "Gửi duyệt" 1 chạm (OGS-136; OGS-153: việc có Người duyệt → nút "Gửi duyệt" mở hộp nhập kết quả) — đặt cạnh "Mở việc" trên thẻ việc và ở đầu chi tiết việc. Chỉ hiện khi server
// cho bấm (người làm / người phụ trách / Admin, không phải việc của Agent) và việc chưa Xong / Hủy. Đang lưu → khoá nút.
//   card    — thẻ điện thoại (cao 44 px, cạnh "Mở việc")
//   compact — dòng bảng / thẻ nhỏ (chữ + icon)
//   icon    — ô tick tròn (thẻ Kanban, dòng lịch)
//   primary — nút chính ở đầu chi tiết việc ("Đánh dấu hoàn thành" / "Gửi duyệt")

export type CompleteTaskButtonVariant = "card" | "compact" | "icon" | "primary";

interface CompleteTaskButtonProps extends CompleteTaskHandlers {
  task: CompleteTaskRef & { status: WorkItemStatus; title?: string };
  variant?: CompleteTaskButtonVariant;
  className?: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40";
const VARIANT_CLASS: Record<CompleteTaskButtonVariant, string> = {
  card: `inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[14px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 active:bg-emerald-100 ${FOCUS}`,
  compact: `inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 text-[12px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 active:bg-emerald-100 ${FOCUS}`,
  icon: `relative inline-flex h-7 w-7 shrink-0 after:absolute after:-inset-2 after:content-[''] items-center justify-center rounded-full border border-slate-300 bg-white text-slate-400 transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600 ${FOCUS}`,
  primary: `inline-flex h-11 sm:h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 active:bg-emerald-800 ${FOCUS}`,
};

export function CompleteTaskButton({ task, variant = "compact", className = "", onCompleted, onUndone, onEvidence }: CompleteTaskButtonProps) {
  const t = useTranslations("components.completeTask");
  const mode = useCompleteMode(task);
  const { run, pending, dialog } = useCompleteTask();
  // Trạng thái vừa đổi tại chỗ (màn cha chưa kịp tải lại) — màn cha gửi trạng thái mới thì dùng của màn cha.
  const [local, setLocal] = useState<{ base: WorkItemStatus; status: WorkItemStatus } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const status = local && local.base === task.status ? local.status : task.status;

  if (!mode || !completeButtonVisible(status, mode)) return dialog;

  const review = isReviewMode(mode);
  const label = review ? t("guiDuyet") : variant === "primary" ? t("danhDauHoanThanh") : t("hoanThanh");
  const aria = task.title ? (review ? t("guiDuyetViec", { title: task.title }) : t("hoanThanhViec", { title: task.title })) : label;
  const Icon = review ? Send : variant === "primary" ? CheckCircle2 : Check;

  const click = (e: MouseEvent<HTMLButtonElement>) => {
    // Thẻ / dòng bấm được (mở chi tiết, kéo thả) — nút không mở thẻ.
    e.stopPropagation();
    e.preventDefault();
    // OGS-153: việc có Người duyệt → mở hộp Gửi duyệt (bắt buộc kết quả), không đổi trạng thái 1 chạm.
    if (mode === "submit") {
      setSubmitting(true);
      return;
    }
    const base = task.status;
    void run(task, mode, {
      onEvidence,
      onCompleted: (change: CompleteTaskChange) => {
        setLocal({ base, status: change.to });
        onCompleted?.(change);
      },
      onUndone: (change: CompleteTaskChange) => {
        setLocal({ base, status: change.to });
        onUndone?.(change);
      },
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={click}
        onPointerDown={(e) => e.stopPropagation()}
        disabled={pending}
        aria-busy={pending}
        aria-label={variant === "icon" || task.title ? aria : undefined}
        title={variant === "icon" ? label : undefined}
        data-complete-task={mode}
        className={`${VARIANT_CLASS[variant]} disabled:cursor-wait disabled:opacity-60 ${className}`}
      >
        {pending ? <LoaderCircle size={variant === "icon" ? 14 : 15} aria-hidden className="animate-spin" /> : <Icon size={variant === "icon" ? 14 : 15} aria-hidden />}
        {variant !== "icon" && <span className="truncate">{pending ? t("dangLuu") : label}</span>}
      </button>
      {dialog}
      <SubmitReviewDialog
        open={submitting}
        workItemId={task.id}
        title={task.title}
        onCancel={() => setSubmitting(false)}
        onSubmitted={(result) => {
          const base = task.status;
          setSubmitting(false);
          setLocal({ base, status: result.to });
          toast.success(t("daGuiDuyet"));
          onCompleted?.({ task, from: result.from as WorkItemStatus, to: result.to });
        }}
      />
    </>
  );
}
