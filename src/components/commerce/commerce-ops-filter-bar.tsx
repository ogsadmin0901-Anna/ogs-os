"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CustomSelect } from "@/components/custom-select";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import type { OpsFilter } from "@/lib/commerce/commerce-ops-model";
import type { OpsFilterOptions } from "@/lib/commerce/commerce-ops-types";

// Thanh lọc hồ sơ Commerce (OGS-80 mục 7): Khách · Dự án · PIC (chọn 1) + "Hiện đã lưu trữ". Giữ trên URL
// (?customer=&project=&pic=&archived=1; tab KOL / Video thêm &status=) — máy chủ lọc, F5 / gửi link giữ nguyên bộ lọc và tab.

export function CommerceOpsFilterBar({
  filter,
  options,
  status,
}: {
  filter: OpsFilter;
  options: OpsFilterOptions;
  /** Tab KOL / Video (OGS-82): thêm ô lọc Trạng thái (?status=). */
  status?: { value: string; options: readonly { value: string; label: string }[] };
}) {
  const { t } = useCommerceT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  function set(name: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (!value) next.delete(name);
    else next.set(name, value);
    const qs = next.toString();
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  const all = { value: "", label: t("filter.all") };
  const selects = [
    { name: "customer", label: t("filter.customer"), value: filter.customerId, options: options.customers },
    { name: "project", label: t("filter.project"), value: filter.projectId, options: options.projects },
    { name: "pic", label: t("filter.pic"), value: filter.picUserId, options: options.pics },
    ...(status ? [{ name: "status", label: t("filter.status"), value: status.value, options: [...status.options] }] : []),
  ];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" aria-busy={pending || undefined}>
      {selects.map((s) => (
        <CustomSelect
          key={s.name}
          variant="filter"
          label={s.label}
          allValue=""
          value={s.value}
          onChange={(v) => set(s.name, v)}
          options={[all, ...s.options]}
          aria-label={s.label}
          emptyText={t("form.noOptions")}
        />
      ))}
      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 text-[12px] text-slate-600">
        <input type="checkbox" checked={filter.archived} onChange={(e) => set("archived", e.target.checked ? "1" : "")} className="size-3.5 accent-os-primary" />
        {t("filter.archived")}
      </label>
      {pending && <span className="text-[11px] text-slate-400">…</span>}
    </div>
  );
}
