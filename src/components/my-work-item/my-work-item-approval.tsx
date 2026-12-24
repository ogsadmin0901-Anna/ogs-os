"use client";

import { Check, CircleDashed, MinusCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { TaskReviewHead } from "@/components/task-review/task-review-head";
import { approvalChain, type ApprovalChainState } from "@/lib/my-work-item/my-work-item-model";
import { cn } from "@/lib/utils";

// OGS-242: khối "Duyệt hai cấp" của màn việc gọn (Mockup V6.3: Quản lý rà → CEO duyệt cuối → Mở bước sau). Đang Chờ duyệt / vừa bị Trả
// sửa → dùng lại nguyên khối duyệt của chi tiết việc (TaskReviewHead — OGS-153 / OGS-172: Duyệt / Trả sửa, đúng luật quyền). Chưa trình
// → 3 bước tĩnh để người làm biết việc sẽ đi qua đâu. Màn cha chỉ hiện khối này khi việc cần duyệt (needsApproval).

export function MyWorkItemApproval({ workItemId, status, reviewerId, reviewerName, hrFin, onDecided }: {
  workItemId: string;
  status: string;
  reviewerId: string;
  reviewerName: string | null;
  hrFin: boolean;
  onDecided: (status: string) => void;
}) {
  const t = useTranslations("components.myWorkItem.approval");
  const inReview = status === "IN_REVIEW";
  const [manager, ceo, next] = approvalChain({ status, hrFin });
  // Chờ duyệt: khối 2 cấp có sẵn (Cấp 1 · Quản lý, Cấp 2 · CEO, nút Duyệt / Trả sửa) — tự có khung + tiêu đề.
  if (inReview) {
    return <TaskReviewHead key={`review:${workItemId}`} workItemId={workItemId} refreshKey={`${status}|${reviewerId}`} onDecided={onDecided} />;
  }
  return (
    <section aria-label={t("duyetHaiCap")} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-my-work-approval>
      <h2 className="text-[13px] font-semibold text-slate-800">{t("duyetHaiCap")}</h2>
      <ol className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-100">
        <Step index={1} label={t("quanLyRa")} who={hrFin ? null : (reviewerName ?? t("chuaChonNguoiDuyet"))} state={manager} />
        <Step index={2} label={t("ceoDuyetCuoi")} who={null} state={ceo} />
        <Step index={3} label={t("moBuocSau")} who={null} state={next} />
      </ol>
      {status !== "DONE" && status !== "CANCELLED" && <p className="text-[12px] text-slate-500">{t("chuaTrinh")}</p>}
      {/* Đang làm lại sau Trả sửa: hộp "Cần sửa: lý do — người, giờ". */}
      <TaskReviewHead key={`review:${workItemId}`} workItemId={workItemId} refreshKey={`${status}|${reviewerId}`} onDecided={onDecided} />
    </section>
  );
}

function Step({ index, label, who, state }: { index: number; label: string; who: string | null; state: ApprovalChainState }) {
  const t = useTranslations("components.myWorkItem.approval");
  const icon =
    state === "done" ? <Check size={13} className="text-emerald-600" aria-hidden />
    : state === "skipped" ? <MinusCircle size={13} className="text-slate-400" aria-hidden />
    : <CircleDashed size={13} className="text-slate-400" aria-hidden />;
  const stateText = state === "done" ? t("xong") : state === "skipped" ? t("boQua") : t("cho");
  return (
    <li className="flex items-center justify-between gap-2 px-2.5 py-2 text-[12px]" data-approval-chain={index} data-state={state}>
      <span className="min-w-0">
        <span className="font-medium text-slate-700">{index}. {label}</span>
        {who && <span className="block truncate text-slate-500">{who}</span>}
      </span>
      <span className={cn("inline-flex shrink-0 items-center gap-1", state === "done" ? "text-emerald-700" : "text-slate-500")}>
        {icon}{stateText}
      </span>
    </li>
  );
}
