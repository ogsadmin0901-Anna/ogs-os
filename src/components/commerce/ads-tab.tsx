"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { AdsCampaignFormDialog } from "@/components/commerce/ads-campaign-form";
import { formatVnd } from "@/lib/finance/finance-format";
import { formatRoas, formatSignedVnd } from "@/lib/commerce/ads-model";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import type { CommerceLocale, CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import type { AdsCampaignRow, AdsFormOptions } from "@/lib/commerce/commerce-types";
import { cn } from "@/lib/utils";

// Tab Media Ads (OGS-81 mục 7): bảng chiến dịch — ngân sách duyệt, đã tiêu, chênh, CPA, ROAS + cờ đỏ "Vượt ngân sách", cờ vàng
// CPA / ROAS lệch ngưỡng. Nút Tạo chỉ khi có commerce.manage (action kiểm lại). Lọc khách / PIC / kỳ ở thanh lọc chung (URL).

export function AdsFlags({ row }: { row: AdsCampaignRow }) {
  const { t: ct } = useCommerceT();
  const f = row.facts;
  const chips = [
    f.overBudget && <StatusChip key="over" label={ct("ads.flag.overBudget")} tone="red" />,
    f.cpaWarn && <StatusChip key="cpa" label={ct("ads.flag.cpa")} tone="yellow" />,
    f.roasWarn && <StatusChip key="roas" label={ct("ads.flag.roas")} tone="yellow" />,
    row.archived && <StatusChip key="arch" label={ct("ads.flag.archived")} tone="gray" />,
  ].filter(Boolean);
  if (chips.length === 0) return <span className="text-slate-300">—</span>;
  return <div className="flex flex-wrap justify-end gap-1 md:justify-start">{chips}</div>;
}

const money = (n: number, locale: CommerceLocale) => <span className="tabular-nums">{formatVnd(n, locale)}</span>;

type Ct = (key: CommerceMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

export function VarianceCell({ value }: { value: number }) {
  const { locale } = useCommerceT();
  return <span className={cn("tabular-nums", value < 0 ? "font-semibold text-red-600" : "text-slate-700")}>{formatSignedVnd(value, locale)}</span>;
}

const columns = (ct: Ct, locale: CommerceLocale): OsColumn<AdsCampaignRow>[] => [
  {
    key: "name",
    header: ct("ads.col.name"),
    mobile: "title",
    cell: (r) => (
      <Link href={`/commerce/ads/${r.id}`} className="font-semibold text-[#1A2B20] hover:underline">
        {r.name}
      </Link>
    ),
  },
  { key: "customer", header: ct("ads.col.customer"), cell: (r) => r.customer?.name ?? "—" },
  { key: "project", header: ct("ads.col.project"), cell: (r) => (r.project ? `${r.project.code ? `${r.project.code} · ` : ""}${r.project.name}` : "—") },
  { key: "pic", header: ct("ads.col.pic"), cell: (r) => r.pic?.name ?? "—" },
  { key: "budget", header: ct("ads.col.budget"), className: "text-right", cell: (r) => money(r.facts.budget, locale) },
  { key: "spent", header: ct("ads.col.spent"), className: "text-right", cell: (r) => money(r.facts.spent, locale) },
  { key: "variance", header: ct("ads.col.variance"), className: "text-right", cell: (r) => <VarianceCell value={r.facts.variance} /> },
  { key: "cpa", header: ct("ads.col.cpa"), className: "text-right", cell: (r) => money(r.facts.cpa ?? NaN, locale) },
  { key: "roas", header: ct("ads.col.roas"), className: "text-right", cell: (r) => <span className="tabular-nums">{formatRoas(r.facts.roas, locale)}</span> },
  { key: "flags", header: ct("ads.col.flags"), mobile: "status", cell: (r) => <AdsFlags row={r} /> },
];

export function AdsTab({
  rows,
  canManage,
  formOptions,
  filtered,
  clearFiltersHref: onClearFilters,
}: {
  rows: AdsCampaignRow[];
  canManage: boolean;
  /** null khi không có quyền tạo. */
  formOptions: AdsFormOptions | null;
  /** Đang lọc khách / PIC (rỗng → "Không có kết quả" + Xóa bộ lọc thay vì trạng thái trống). */
  filtered: boolean;
  /** Link bỏ lọc khách / PIC (giữ kỳ). */
  clearFiltersHref?: string;
}) {
  const { t: ct, locale } = useCommerceT();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const addButton =
    canManage && formOptions ? (
      <button type="button" onClick={() => setCreating(true)} className={OS_ACTION_CLASS}>
        <Plus size={12} aria-hidden /> {ct("ads.add")}
      </button>
    ) : null;
  const dialog = creating && formOptions && <AdsCampaignFormDialog open onClose={() => setCreating(false)} initial={null} options={formOptions} />;

  if (rows.length === 0) {
    return (
      <>
        {filtered ? (
          <ScreenNoResults title={ct("ads.noResults")} onClear={onClearFilters ? () => router.push(onClearFilters) : undefined} />
        ) : (
          <ScreenEmpty title={ct("ads.emptyTitle")} hint={ct("ads.emptyHint")} action={addButton ?? undefined} />
        )}
        {dialog}
      </>
    );
  }

  const budget = rows.reduce((s, r) => s + r.facts.budget, 0);
  const spent = rows.reduce((s, r) => s + r.facts.spent, 0);
  const over = rows.filter((r) => r.facts.overBudget).length;
  return (
    <>
      <KpiGrid className="mb-4">
        <KpiCard label={ct("ads.col.budget")} value={formatVnd(budget, locale)} hint={ct("ads.count", { count: rows.length })} />
        <KpiCard label={ct("ads.col.spent")} value={formatVnd(spent, locale)} />
        <KpiCard
          label={ct("ads.col.variance")}
          value={formatSignedVnd(budget - spent, locale)}
          danger={budget - spent < 0 || over > 0}
          hint={over > 0 ? `${over} · ${ct("ads.flag.overBudget")}` : undefined}
        />
      </KpiGrid>
      <SectionCard title={ct("ads.sectionTitle")} subtitle={ct("ads.count", { count: rows.length })} action={addButton}>
        <OsTable columns={columns(ct, locale)} rows={rows} rowKey={(r) => r.id} openHref={(r) => `/commerce/ads/${r.id}`} openLabel={ct("ads.open")} mobileOpenLabel={ct("ads.open")} />
      </SectionCard>
      {dialog}
    </>
  );
}
