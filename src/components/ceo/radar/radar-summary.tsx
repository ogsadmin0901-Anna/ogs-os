"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { RadarScenarioResult, RadarScenarioInputs } from "@/lib/ceo/radar-model";
import { FitMoney, GrossTag, RADAR_CARD, RadarCollapsible, useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { cn } from "@/lib/utils";

// 4 ô tóm tắt của CEO Radar (OGS-303 — mockup Anna) tính từ kịch bản Base (computeScenario — radar-model.ts) + 5 mục 01–05 chỉ hiện tiêu
// đề kèm "Đang làm" (US2–US4 làm sau).
// OGS-308: màn ≤ 430px 4 ô xếp 1 cột (rộng hơn giữ 2 cột / 4 cột như cũ); số co cỡ theo bề rộng ô (FitMoney) nên không tràn, không cắt ₫.
// Ô Profit không gắn nhãn "gồm VAT, PIT" (chỉ ô doanh thu / chi phí).

function Tile({ label, value, hint, tone, gross = true }: { label: string; value: string; hint: ReactNode; tone?: "danger"; gross?: boolean }) {
  return (
    <div className={cn(RADAR_CARD, "flex min-w-0 flex-col gap-1")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-medium text-[#b9cdb9]">{label}</p>
        {gross && <GrossTag />}
      </div>
      <FitMoney value={value} maxPx={20} className={cn("text-right", tone === "danger" ? "text-rose-300" : "text-[#f1f8ec]")} />
      <p className={cn("text-right text-[12px]", tone === "danger" ? "text-rose-300" : "text-[#9fb8a3]")}>{hint}</p>
    </div>
  );
}

export function RadarSummaryTiles({
  summary,
  inputs,
  year,
  profitMarginTarget,
  headcountBudgetPct,
}: {
  summary: RadarScenarioResult;
  inputs: RadarScenarioInputs;
  year: number;
  profitMarginTarget: number;
  headcountBudgetPct: number;
}) {
  const t = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const overBudget = summary.headcountPct !== null && summary.headcountPct > headcountBudgetPct;
  return (
    <section aria-label={t("summary.aria")} className="space-y-2">
      <p className="text-[12px] text-[#9fb8a3]">{t("summary.fromBase", { year })}</p>
      <div className="grid grid-cols-1 gap-3 min-[431px]:grid-cols-2 xl:grid-cols-4">
        <Tile label={t("summary.scenarioYear")} value={f.money(summary.revenueYear)} hint={t("summary.pctTarget", { pct: f.pct(summary.targetPct) })} />
        <Tile
          label={t("summary.revenueMonth")}
          value={f.money(summary.avgRevenueMonth)}
          hint={t("summary.revenueMonthHint", { months: inputs.monthsWithRevenue })}
        />
        <Tile
          label={t("summary.profit")}
          value={f.money(summary.profit)}
          hint={t("summary.margin", { pct: f.pct(summary.marginPct), target: f.pct(profitMarginTarget) })}
          tone={summary.profit < 0 ? "danger" : undefined}
          gross={false}
        />
        <Tile
          label={t("summary.hrCost")}
          value={f.money(summary.headcountCostYear)}
          hint={
            <>
              {t("summary.hrPct", { pct: f.pct(summary.headcountPct), count: summary.headcount, budget: f.pct(headcountBudgetPct) })}
              {overBudget && <span className="block font-medium">{t("summary.overBudget")}</span>}
            </>
          }
          tone={overBudget ? "danger" : undefined}
        />
      </div>
      <p className="text-[12px] text-[#9fb8a3]">{t("performance.cashNote")}</p>
    </section>
  );
}

const MODULES = ["m01", "m02", "m03", "m04", "m05"] as const;

export function RadarModulesSoon() {
  const t = useTranslations("components.ceo.radar.modules");
  return (
    <div className="space-y-2">
      {MODULES.map((m) => (
        <RadarCollapsible
          key={m}
          title={t(m)}
          aside={<span className="rounded-full bg-[#2a3d2e] px-2 py-0.5 text-[11px] font-medium text-[#c5f27a]">{t("inProgress")}</span>}
        >
          <p className="text-[13px] text-[#9fb8a3]">{t("note")}</p>
        </RadarCollapsible>
      ))}
    </div>
  );
}
