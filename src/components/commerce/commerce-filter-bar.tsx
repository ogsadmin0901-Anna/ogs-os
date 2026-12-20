"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CustomSelect } from "@/components/custom-select";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import type { AdsFilterOptions, CommerceFilter } from "@/lib/commerce/commerce-types";

// Bộ lọc chung của Commerce (OGS-81 mục 7): Khách · PIC · Kỳ (tháng, mặc định tháng hiện tại) + "Hiện đã lưu trữ". Giữ trên URL
// (?month=&customer=&pic=&archived=1) — máy chủ lọc, F5 / gửi link giữ nguyên bộ lọc.

export function CommerceFilterBar({ filter, options, defaultMonth }: { filter: CommerceFilter; options: AdsFilterOptions; defaultMonth: string }) {
  const { t: ct } = useCommerceT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  function set(name: string, value: string, defaultValue = "") {
    const next = new URLSearchParams(params.toString());
    if (!value || value === defaultValue) next.delete(name);
    else next.set(name, value);
    const qs = next.toString();
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  const all = { value: "", label: ct("filter.all") };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" aria-busy={pending || undefined}>
      <CustomSelect
        variant="filter"
        label={ct("filter.month")}
        allValue={defaultMonth}
        value={filter.month}
        onChange={(v) => set("month", v, defaultMonth)}
        options={options.months}
        aria-label={ct("filter.month")}
      />
      <CustomSelect
        variant="filter"
        label={ct("filter.customer")}
        allValue=""
        value={filter.customerId}
        onChange={(v) => set("customer", v)}
        options={[all, ...options.customers]}
        aria-label={ct("filter.customer")}
      />
      <CustomSelect
        variant="filter"
        label={ct("filter.pic")}
        allValue=""
        value={filter.picUserId}
        onChange={(v) => set("pic", v)}
        options={[all, ...options.pics]}
        aria-label={ct("filter.pic")}
      />
      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 text-[12px] text-slate-600">
        <input type="checkbox" checked={filter.archived} onChange={(e) => set("archived", e.target.checked ? "1" : "")} className="size-3.5 accent-os-primary" />
        {ct("filter.archived")}
      </label>
      {pending && <span className="text-[11px] text-slate-400">…</span>}
    </div>
  );
}
