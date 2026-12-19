"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isClosedStatus } from "@/lib/work-item-status";
import { useCompleteMode } from "@/components/complete-task/complete-eligibility";
import { SubmitReviewDialog } from "./submit-review-dialog";

// Nút phụ "Trình duyệt" ở đầu chi tiết việc (OGS-172) cho việc CHƯA có Người duyệt (nút chính đang là "Hoàn thành"): mở hộp Trình — chọn
// Người duyệt cấp 1 + kết quả → Chờ duyệt (duyệt 2 cấp). Việc đã có Người duyệt / HR & FIN: nút chính đã là "Trình duyệt" nên không hiện.
// Chỉ hiện với người được bấm nút Hoàn thành (người làm / người phụ trách / Quản trị — server tính), việc chưa Chờ duyệt / chưa đóng.

export function TaskSubmitButton({ workItemId, title, status, onSubmitted }: {
  workItemId: string;
  title?: string;
  status: string;
  onSubmitted: (to: "IN_REVIEW") => void;
}) {
  const t = useTranslations("components.taskReview.submitButton");
  const mode = useCompleteMode({ kind: "item", id: workItemId });
  const [open, setOpen] = useState(false);
  if (mode !== "complete" && mode !== "review") return null;
  if (status === "IN_REVIEW" || isClosedStatus(status)) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-task-submit
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-violet-300 bg-white px-4 text-[14px] font-semibold text-violet-700 transition-colors hover:bg-violet-50 sm:h-10">
        <Send size={15} aria-hidden />{t("trinhDuyet")}
      </button>
      <SubmitReviewDialog open={open} workItemId={workItemId} title={title} onCancel={() => setOpen(false)}
        onSubmitted={(change) => {
          setOpen(false);
          toast.success(t("daTrinh"));
          onSubmitted(change.to);
        }} />
    </>
  );
}
