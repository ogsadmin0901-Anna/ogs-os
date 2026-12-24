"use client";

import { useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { CeoPeriodSelect } from "@/components/ceo/ceo-period-select";
import { CEO_TASKS_INTERNAL, ceoTasksHref, monthOf, type CeoCustomerOption, type CeoTasksQuery } from "@/lib/ceo/ceo-tasks-model";

// Thanh lọc tab "Tasks Performance" (OGS-191): Năm + Tháng · Khách hàng (Tất cả, Nội bộ, khách người xem được). Giá trị nằm trên URL
// (?tab=tasks&month=YYYY-MM hoặc &year=YYYY khi cả năm, &customer=) — Quay lại / mở lại link giữ bộ lọc; đổi bộ lọc thì máy chủ tính lại
// toàn bộ số. OGS-240 (Anna bổ sung 24/12): ô tháng của trình duyệt (hiện "December 2026") + nút ‹ › thay bằng ô Năm + ô Tháng dùng
// chung với tab Điều hành (CeoPeriodSelect: "Cả năm", "Tháng 12/2026"…). Điện thoại: hàng lọc xuống dòng, mỗi ô không tràn.

const ALL = "all";

export function CeoTasksFilter({ query, today, customers }: { query: CeoTasksQuery; today: string; customers: readonly CeoCustomerOption[] }) {
  const t = useTranslations("components.ceo.ceoTasks.filter");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const options = useMemo(
    () => [
      { value: ALL, label: t("tatCa") },
      { value: CEO_TASKS_INTERNAL, label: t("noiBo") },
      ...customers.map((c) => ({ value: c.id, label: c.code ? `${c.code} · ${c.name}` : c.name })),
    ],
    [customers, t],
  );

  const go = (next: CeoTasksQuery) => startTransition(() => router.push(ceoTasksHref(next, today)));
  const thisMonth = monthOf(today);

  return (
    <div className="rounded-xl border border-os-line bg-os-surface p-3" aria-busy={pending}>
      <div className="flex flex-wrap items-end gap-3">
        <CeoPeriodSelect period={query.month} today={today} onChange={(v) => go({ ...query, month: v })} />
        {query.month !== thisMonth && (
          <button
            type="button"
            onClick={() => go({ ...query, month: thisMonth })}
            className="h-8 rounded-md px-2.5 text-[12px] font-medium text-os-accent-ink hover:bg-os-accent-soft"
          >
            {t("thangNay")}
          </button>
        )}
        <div className="flex w-full min-w-0 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-auto">
          <span>{t("khach")}</span>
          <CustomSelect
            variant="filter"
            label={t("khach")}
            value={query.customer || ALL}
            allValue={ALL}
            options={options}
            alwaysSearchable
            emptyText={t("khongTimThayKhach")}
            onChange={(v) => go({ ...query, customer: v === ALL ? "" : v })}
          />
        </div>
        {pending && <span className="h-8 text-[12px] leading-8 text-os-muted">{t("dangTai")}</span>}
      </div>
    </div>
  );
}
