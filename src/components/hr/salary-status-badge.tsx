"use client";

import { useTranslations } from "next-intl";
import type { VersionStatus } from "@/lib/hr/salary-board-model";
import { cn } from "@/lib/utils";

// Nhãn trạng thái theo ngày hiệu lực (OGS-422): Đang áp dụng / Sắp áp dụng / Hết hiệu lực — dùng chung bảng lương, lịch sử, chính sách.

const STATUS_CLASS: Record<VersionStatus, string> = {
  current: "bg-emerald-50 text-emerald-700",
  upcoming: "bg-amber-50 text-amber-700",
  past: "bg-slate-100 text-slate-500",
};

export function SalaryStatusBadge({ status, className }: { status: VersionStatus; className?: string }) {
  const t = useTranslations("components.hr.salaryBoard.status");
  return (
    <span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium", STATUS_CLASS[status], className)}>
      {t(status)}
    </span>
  );
}
