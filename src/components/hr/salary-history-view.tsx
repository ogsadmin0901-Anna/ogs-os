"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Wallet } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { SalaryTab } from "@/components/hr/salary-tab";
import type { EmployeeStatusValue } from "@/lib/hr/hr-model";

// Tab "Lịch sử hiệu lực lương" của People (OGS-204): ô chọn nhân viên + tab Lương của hồ sơ (SalaryTab — tự tải qua action
// getEmployeeSalary, máy chủ kiểm quyền hr.salary + ghi log XEM mỗi lần). Nhân viên đang chọn nằm trên URL (?employee=<id>) để tải lại /
// gửi link vẫn giữ.

export interface SalaryHistoryEmployee {
  id: string;
  fullName: string;
  code: string | null;
  status: EmployeeStatusValue;
}

export function SalaryHistoryView({ employees, selectedId }: { employees: SalaryHistoryEmployee[]; selectedId: string | null }) {
  const tr = useTranslations("components.hr.salaryHistory");
  const tlEmployeeStatus = useTranslations("common.employeeStatus");
  const router = useRouter();
  const options: CustomSelectOption[] = employees.map((e) => ({
    value: e.id,
    label: [e.code ? `${e.fullName} (${e.code})` : e.fullName, e.status === "RESIGNED" ? tlEmployeeStatus(e.status) : null]
      .filter(Boolean)
      .join(" · "),
  }));

  function choose(id: string) {
    if (!id || id === selectedId) return;
    router.replace(`/hr/salary?employee=${encodeURIComponent(id)}`, { scroll: false });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span id="salary-history-employee" className="text-[12px] font-medium text-slate-600">
          {tr("nhanVien")}
        </span>
        <div className="w-full sm:w-80">
          <CustomSelect
            size="sm"
            value={selectedId ?? ""}
            onChange={choose}
            options={options}
            placeholder={tr("chonNhanVien")}
            aria-labelledby="salary-history-employee"
            alwaysSearchable
            emptyText={tr("khongTimThay")}
            disabled={employees.length === 0}
          />
        </div>
      </div>
      {selectedId ? (
        <SalaryTab key={selectedId} employeeId={selectedId} />
      ) : (
        <div
          data-screen-state="empty"
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center"
        >
          <Wallet className="size-8 text-slate-300" aria-hidden />
          <p className="text-[13px] text-slate-500">{employees.length === 0 ? tr("chuaCoNhanVien") : tr("nhacChon")}</p>
        </div>
      )}
    </div>
  );
}
