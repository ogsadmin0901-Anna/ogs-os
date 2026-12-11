import { useTranslations } from "next-intl";
import type { PlanChip, PlanStatus } from "@/lib/projects/plan";
import { LIB_FORMAT_NS, planChipText } from "@/components/i18n/lib-format";
import { cn } from "@/lib/utils";

// Viên trạng thái việc PO đề xuất của dự án — trang dự án + dòng danh sách Projects (luật: planChipOf). Duyệt TỪNG việc nên không có
// "plan đã duyệt": "Agent PO đang đề xuất" (trung tính) chỉ khi bot đang làm, "Đã nhờ PO đề xuất thêm" (đỏ nhạt) khi vừa nhờ, còn lại
// "N việc chờ duyệt · M cần sửa" (hổ phách) — hết việc chờ thì không hiện viên nào.

const TONE: Readonly<Record<PlanChip["tone"], string>> = {
  working: "border-slate-200 bg-slate-50 text-slate-700",
  review: "border-amber-300 bg-amber-50 text-amber-800",
  asked: "border-rose-200 bg-rose-50 text-rose-700",
};

const DOT: Readonly<Record<PlanChip["tone"], string>> = {
  working: "bg-slate-400",
  review: "bg-amber-500",
  asked: "bg-rose-500",
};

export function PlanStatusChip({
  status,
  pending,
  needsChanges,
  className,
}: {
  status: PlanStatus | null;
  /** Số Epic + việc PO đề xuất đang chờ duyệt / cần sửa (planReviewCounts). */
  pending: number;
  needsChanges: number;
  className?: string;
}) {
  const tLib = useTranslations(LIB_FORMAT_NS);
  const chip = planChipText(tLib, status, { pending, needsChanges });
  if (!chip) return null;
  return (
    <span
      data-plan-status={status}
      data-plan-chip={chip.tone}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold tabular-nums",
        TONE[chip.tone],
        className,
      )}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", DOT[chip.tone])} />
      {chip.text}
    </span>
  );
}
