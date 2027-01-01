"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { SalaryBoard } from "@/components/hr/salary-board";
import { SalaryTab } from "@/components/hr/salary-tab";

// Tab 6 "Lương & phúc lợi" của People (OGS-204 → OGS-422). Không chọn ai: bảng lương toàn công ty + Chính sách + Tỷ lệ BH (SalaryBoard).
// Có ?employee=<id> (bấm 1 dòng hoặc link cũ): lịch sử lương theo ngày hiệu lực của người đó (SalaryTab — tự tải qua action
// getEmployeeSalary, máy chủ kiểm quyền lương + ghi log XEM mỗi lần). Trang chỉ gửi tên / mã NV, không gửi số tiền nào.

export interface SalaryHistoryEmployee {
  id: string;
  fullName: string;
  code: string | null;
}

export function SalaryHistoryView({ selected }: { selected: SalaryHistoryEmployee | null }) {
  const tr = useTranslations("components.hr.salaryHistory");
  if (!selected) return <SalaryBoard />;
  const selectedId = selected.id;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          href="/hr/salary"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> {tr("quayLaiBangLuong")}
        </Link>
        <h2 className="min-w-0 break-words text-[15px] font-semibold text-slate-900">
          {selected.code ? `${selected.fullName} (${selected.code})` : selected.fullName}
        </h2>
      </div>
      <SalaryTab key={selectedId} employeeId={selectedId} />
    </div>
  );
}
