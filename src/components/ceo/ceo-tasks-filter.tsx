"use client";

import { useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { CEO_TASKS_INTERNAL, ceoTasksHref, isYearMonth, monthOf, shiftMonth, type CeoCustomerOption, type CeoTasksQuery } from "@/lib/ceo/ceo-tasks-model";

// Thanh lọc tab "Tasks Performance" (OGS-191): Tháng · Khách hàng (Tất cả, Nội bộ, khách người xem được). Giá trị nằm trên URL
// (?tab=tasks&month=&customer=) — Quay lại / mở lại link giữ bộ lọc; đổi bộ lọc thì máy chủ tính lại toàn bộ số.

const ALL = "all";

const ICON_BUTTON =
  "inline-flex h-8 w-8 items-center justify-center rounded-md border border-os-line bg-os-surface text-os-muted hover:bg-os-soft hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";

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
        <div className="flex flex-col gap-1 text-[12px] font-medium text-os-muted">
          <label htmlFor="ceo-tasks-month">{t("thang")}</label>
          <div className="flex items-center gap-1">
            <button type="button" className={ICON_BUTTON} aria-label={t("thangTruoc")} onClick={() => go({ ...query, month: shiftMonth(query.month, -1) })}>
              <ChevronLeft size={15} aria-hidden />
            </button>
            <input
              id="ceo-tasks-month"
              type="month"
              value={query.month}
              onChange={(e) => {
                if (isYearMonth(e.target.value)) go({ ...query, month: e.target.value });
              }}
              className="h-8 rounded-md border border-os-line bg-os-surface px-2 text-[13px] text-os-ink focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20"
            />
            <button type="button" className={ICON_BUTTON} aria-label={t("thangSau")} onClick={() => go({ ...query, month: shiftMonth(query.month, 1) })}>
              <ChevronRight size={15} aria-hidden />
            </button>
          </div>
        </div>
        {query.month !== thisMonth && (
          <button
            type="button"
            onClick={() => go({ ...query, month: thisMonth })}
            className="h-8 rounded-md px-2.5 text-[12px] font-medium text-os-accent-ink hover:bg-os-accent-soft"
          >
            {t("thangNay")}
          </button>
        )}
        <div className="flex flex-col gap-1 text-[12px] font-medium text-os-muted">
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
