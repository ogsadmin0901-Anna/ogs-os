"use client";

import { StatusChip } from "@/components/os/os-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { attributionWindowText, crossBorderMargin, ecommerceFlags, formatMarginPct, formatNumber } from "@/lib/commerce/commerce-formulas";
import type { CrossBorderDetails, EcommerceDetails, SocialDetails } from "@/lib/commerce/commerce-ops-model";
import type { OpsRecordRow } from "@/lib/commerce/commerce-ops-types";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Ô tự tính + cờ đỏ của hồ sơ Commerce (OGS-80 mục 6.2). Số chưa có nguồn → "Chưa có"; biên cross-border luôn gắn nhãn "Ước tính"
// (không hiện như số thực tế), biên âm màu đỏ. Công thức: src/lib/commerce/commerce-formulas.ts.

export function EcommerceFlagChips({ details, archived }: { details: EcommerceDetails; archived?: boolean }) {
  const { t } = useCommerceT();
  const f = ecommerceFlags(details);
  const chips = [
    f.stockMissing && <StatusChip key="stock" label={t("flag.stockMissing")} tone="red" />,
    f.voucherNotApproved && <StatusChip key="voucher" label={t("flag.voucherNotApproved")} tone="red" />,
    archived && <StatusChip key="arch" label={t("flag.archived")} tone="gray" />,
  ].filter(Boolean);
  if (chips.length === 0) return <span className="text-slate-300">—</span>;
  return <div className="flex flex-wrap gap-1">{chips}</div>;
}

function EstimateTag() {
  const { t } = useCommerceT();
  return <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700">{t("calc.estimate")}</span>;
}

/** Ô biên trong bảng: "Ước tính 30,0%" hoặc "Chưa có". */
export function MarginCell({ details }: { details: CrossBorderDetails }) {
  const { t, locale } = useCommerceT();
  const m = crossBorderMargin(details);
  if (!m) return <span data-commerce-margin="none" className="text-slate-400">{t("calc.none")}</span>;
  return (
    <span data-commerce-margin={m.marginPct} className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <EstimateTag />
      <span className={cn("font-semibold tabular-nums", m.marginPct < 0 ? "text-red-600" : "text-slate-800")}>{formatMarginPct(m.marginPct, locale)}</span>
    </span>
  );
}

function CalcBox({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-[#E8F0EA] p-3">
      <p className="truncate text-[11px] font-medium text-slate-600">{label}</p>
      <div className="mt-1 text-[16px] font-bold leading-tight text-[#1A2B20]">{children}</div>
      {hint && <p className="mt-1 text-[10px] text-slate-500">{hint}</p>}
    </div>
  );
}

const None = () => {
  const { t } = useCommerceT();
  return <span data-commerce-none className="text-slate-400">{t("calc.none")}</span>;
};

function EcommerceCalc({ details }: { details: EcommerceDetails }) {
  const { t } = useCommerceT();
  return (
    <div className="space-y-2">
      <CalcBox label={t("calc.shopResult")} hint={t("calc.noSourceHint")}>
        <None />
      </CalcBox>
      <EcommerceFlagChips details={details} />
    </div>
  );
}

function SocialCalc({ details }: { details: SocialDetails }) {
  const { t } = useCommerceT();
  const window = attributionWindowText(details.attributionWindow);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <CalcBox label={t("calc.traffic")}>
          <None />
        </CalcBox>
        <CalcBox label={t("calc.ordersFromSource")}>
          <None />
        </CalcBox>
      </div>
      <p data-commerce-attribution className="text-[12px] text-slate-600">
        {window ? t("calc.attribution", { window }) : t("calc.attributionMissing")}
      </p>
      <p className="text-[10px] text-slate-500">{t("calc.noSourceHint")}</p>
    </div>
  );
}

function CrossBorderCalc({ details }: { details: CrossBorderDetails }) {
  const tr = useTranslations("components.commerce.commerceOpsCalc");
  const { t, locale } = useCommerceT();
  const m = crossBorderMargin(details);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <CalcBox label={t("calc.priceVnd")}>{m ? <span className="tabular-nums">{tr("d", { value: formatNumber(Math.round(m.priceVnd), locale) })}</span> : <None />}</CalcBox>
      <CalcBox label={t("calc.fee")}>{m ? <span className="tabular-nums">{tr("d", { value: formatNumber(Math.round(m.feeVnd), locale) })}</span> : <None />}</CalcBox>
      <CalcBox label={t("calc.margin")} hint={t("calc.marginHint")}>
        <MarginCell details={details} />
      </CalcBox>
    </div>
  );
}

export function OpsCalcBlock({ row }: { row: OpsRecordRow }) {
  switch (row.type) {
    case "ECOMMERCE":
      return <EcommerceCalc details={row.details} />;
    case "SOCIAL_DTC":
      return <SocialCalc details={row.details} />;
    case "CROSS_BORDER":
      return <CrossBorderCalc details={row.details} />;
  }
}
