"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { cn } from "@/lib/utils";

// Thanh lọc tab Tổng quan People (OGS-417): Tháng · Phòng ban · Trạng thái. Đổi lọc = đổi ?month=&department=&status= trên URL (máy chủ
// đọc lại, link chia sẻ được) — dùng chung cho /overview/people và /hr/overview. Giá trị đã được máy chủ kiểm (parsePeopleStudioFilters).

const ALL = "all";

export interface PeopleStudioFilterValue {
  month: string;
  departmentId: string | null;
  status: "all" | "PROBATION" | "ACTIVE";
}

export function PeopleStudioFilterBar({
  value,
  months,
  departments,
  currentMonth,
}: {
  value: PeopleStudioFilterValue;
  months: readonly string[];
  departments: readonly { id: string; name: string; depth: number }[];
  /** Tháng hiện tại (mặc định — không ghi lên URL). */
  currentMonth: string;
}) {
  const t = useTranslations("components.peopleHome.studio.filters");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, start] = useTransition();

  const go = (key: "month" | "department" | "status", next: string, fallback: string) => {
    const params = new URLSearchParams(search?.toString() ?? "");
    if (next === fallback) params.delete(key);
    else params.set(key, next);
    const q = params.toString();
    start(() => router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false }));
  };

  const monthLabel = (m: string) => {
    const [y, mm] = m.split("-");
    return t("monthValue", { month: mm, year: y });
  };
  const monthOptions: CustomSelectOption[] = months.map((m) => ({ value: m, label: monthLabel(m) }));
  const deptOptions: CustomSelectOption[] = [
    { value: ALL, label: t("allDepartments") },
    ...departments.map((d) => ({ value: d.id, label: d.name, depth: d.depth })),
  ];
  const statusOptions: CustomSelectOption[] = (["all", "PROBATION", "ACTIVE"] as const).map((s) => ({
    value: s,
    label: t(s === "all" ? "statusAll" : s === "PROBATION" ? "statusPROBATION" : "statusACTIVE"),
  }));
  const filtered = value.month !== currentMonth || value.departmentId !== null || value.status !== "all";

  return (
    <section
      aria-label={t("label")}
      aria-busy={pending}
      data-people-filters
      className={cn("min-w-0 rounded-xl border border-os-line bg-os-surface p-3 transition-opacity", pending && "opacity-70")}
    >
      <div className={cn("flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)}>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("month")}
            allValue="__none__"
            value={value.month}
            onChange={(v) => go("month", v, currentMonth)}
            options={monthOptions}
            fullWidth="belowLg"
          />
        </MobileFilterCell>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("department")}
            value={value.departmentId ?? ALL}
            onChange={(v) => go("department", v, ALL)}
            options={deptOptions}
            fullWidth="belowLg"
          />
        </MobileFilterCell>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("status")}
            value={value.status}
            onChange={(v) => go("status", v, ALL)}
            options={statusOptions}
            fullWidth="belowLg"
          />
        </MobileFilterCell>
        {filtered && (
          <div className={MOBILE_FILTER.actions}>
            <button
              type="button"
              onClick={() => start(() => router.replace(pathname, { scroll: false }))}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-os-muted hover:bg-slate-50 hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50"
            >
              <RotateCcw size={14} aria-hidden />
              {t("reset")}
            </button>
          </div>
        )}
      </div>
      <p className="mt-2 text-[12px] text-os-muted">{t("note")}</p>
    </section>
  );
}
