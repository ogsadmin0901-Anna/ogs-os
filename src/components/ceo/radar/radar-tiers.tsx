"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { RADAR_TIERS, type RadarClientStats, type RadarMonthly, type RadarScenarioResult, type RadarTier, type RadarTierThresholds } from "@/lib/ceo/radar-model";
import { MoneyRow, RADAR_COLOR, RadarCard, RadarCollapsible, TierBar, useRadarFormat } from "@/components/ceo/radar/radar-ui";

// Khối khách theo Tier + biểu đồ theo tháng của CEO Radar (OGS-303 — mockup Anna): thẻ Target / Actual Client · Cơ cấu Tier, donut
// A/B/C, mục gập "Xem khách và doanh thu bình quân", mục gập "Biểu đồ theo tháng" (chỉ vẽ khi mở).

const TierDonut = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.TierDonut), { ssr: false });
const IncomeChart = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.IncomeChart), { ssr: false });
const ClientsChart = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.ClientsChart), { ssr: false });

const TierDot = ({ tier }: { tier: RadarTier }) => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RADAR_COLOR.tier[tier] }} />
);

export function RadarTierCards({
  clients,
  summary,
  thresholds,
}: {
  clients: RadarClientStats;
  summary: RadarScenarioResult;
  thresholds: RadarTierThresholds;
}) {
  const t = useTranslations("components.ceo.radar.tier");
  const f = useRadarFormat();
  const target = summary.targetClients;
  const targetTotal = summary.targetClientTotal;
  const share = (n: number, total: number) => (total > 0 ? (n / total) * 100 : null);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <RadarCard title={t("targetTitle")}>
        <TierBar counts={target} ariaLabel={t("barAria", { a: target.A, b: target.B, c: target.C })} />
        <ul className="mt-3">
          {RADAR_TIERS.map((tier) => (
            <li key={tier}>
              <MoneyRow
                label={
                  <span className="flex items-center gap-2">
                    <TierDot tier={tier} />
                    {t("name", { tier })}
                  </span>
                }
                value={f.pct(share(target[tier], targetTotal))}
                sub={t("clients", { count: target[tier] })}
              />
            </li>
          ))}
        </ul>
      </RadarCard>

      <RadarCard title={t("actualTitle")}>
        <TierBar counts={clients.tiers} ariaLabel={t("barAria", { a: clients.tiers.A, b: clients.tiers.B, c: clients.tiers.C })} />
        <ul className="mt-3 space-y-1">
          {RADAR_TIERS.map((tier) => (
            <li key={tier} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
              <span className="flex items-center gap-2 text-[#b9cdb9]">
                <TierDot tier={tier} />
                {t("name", { tier })}
                <span className="font-semibold tabular-nums text-[#e6f2df]">{f.pct(share(clients.tiers[tier], target[tier]))}</span>
              </span>
              <span className="text-right tabular-nums text-[#dbe9d6]">
                {t("ofTarget", { actual: clients.tiers[tier], target: target[tier] })}
                <span className="ml-2 text-[12px] text-[#9fb8a3]">{t("shareOfActual", { pct: f.pct(share(clients.tiers[tier], clients.actual)) })}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t border-[#2f4434] pt-2 text-[12px] text-[#9fb8a3]">
          <p>{t("unclassified", { count: clients.unclassified })}</p>
          <p>{t("thresholds", { a: f.money(thresholds.A), b: f.money(thresholds.B) })}</p>
          <p>{t("avgNote")}</p>
        </div>
      </RadarCard>

      <RadarCard title={t("donutTitle")} className="md:col-span-2 xl:col-span-1">
        {clients.actual > 0 ? (
          <div className="flex items-center gap-4">
            <div className="h-36 w-36 shrink-0">
              <TierDonut counts={clients.tiers} labelOf={(tier) => t("name", { tier })} />
            </div>
            <ul className="min-w-0 flex-1">
              {RADAR_TIERS.map((tier) => (
                <li key={tier}>
                  <MoneyRow
                    label={
                      <span className="flex items-center gap-2">
                        <TierDot tier={tier} />
                        {t("name", { tier })}
                      </span>
                    }
                    value={f.pct(share(clients.tiers[tier], clients.actual))}
                    sub={t("clients", { count: clients.tiers[tier] })}
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="py-6 text-center text-[13px] text-[#9fb8a3]">{t("donutEmpty")}</p>
        )}
      </RadarCard>
    </div>
  );
}

export function RadarClientList({ clients }: { clients: RadarClientStats }) {
  const t = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  return (
    <RadarCollapsible title={t("clientsList.title")} aside={<span className="text-[12px] font-normal tabular-nums text-[#9fb8a3]">{clients.actual}</span>}>
      {clients.rows.length === 0 ? (
        <p className="text-[13px] text-[#9fb8a3]">{t("clientsList.empty")}</p>
      ) : (
        <ul className="divide-y divide-[#2f4434]">
          {clients.rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-[13px] text-[#e6f2df]">
                <TierDot tier={r.tier} />
                <span className="min-w-0 break-words">{r.name}</span>
                <span className="shrink-0 text-[12px] text-[#9fb8a3]">· {t("tier.name", { tier: r.tier })}</span>
              </span>
              <span className="ml-auto whitespace-nowrap text-right text-[13px] tabular-nums text-[#dbe9d6]">
                {t("clientsList.row", { amount: f.money(r.avgMonthly), months: r.months })}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[12px] text-[#9fb8a3]">{t("clientsList.note")}</p>
    </RadarCollapsible>
  );
}

export function RadarMonthlyCharts({
  monthly,
  targetClients,
  fullMoneyAxis = false,
}: {
  monthly: RadarMonthly;
  targetClients: number;
  /** OGS-362: Tab 1 cấm «tr» / «tỷ» → trục tiền đủ chữ số kèm ₫. Mặc định (Tab 2) giữ trục rút gọn như cũ. */
  fullMoneyAxis?: boolean;
}) {
  const t = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const [open, setOpen] = useState(false);
  const multiYear = new Set(monthly.points.map((p) => p.month.slice(0, 4))).size > 1;
  const labelOf = (ym: string) => {
    const month = Number(ym.slice(5, 7));
    return multiYear ? t("charts.monthYearShort", { month, yy: ym.slice(2, 4) }) : t("charts.monthShort", { month });
  };
  const income = monthly.points.map((p) => ({ label: labelOf(p.month), received: p.received, expected: p.expected }));
  if (monthly.noDueExpected > 0) income.push({ label: t("charts.noDue"), received: 0, expected: monthly.noDueExpected });
  return (
    <RadarCollapsible title={t("charts.title")} open={open} onToggle={setOpen}>
      {open && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="mb-1 text-[13px] font-medium text-[#e6f2df]">{t("charts.income")}</p>
            <div className="flex flex-wrap gap-3 text-[12px] text-[#b9cdb9]">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: RADAR_COLOR.received }} />
                {t("performance.received")}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: RADAR_COLOR.expected }} />
                {t("performance.expected")}
              </span>
            </div>
            <div className="mt-2 h-56">
              <IncomeChart
                data={income}
                receivedLabel={t("performance.received")}
                expectedLabel={t("performance.expected")}
                formatMoney={(v) => f.money(v)}
                formatAxis={fullMoneyAxis ? (v) => f.money(v) : f.compact}
                axisWidth={fullMoneyAxis ? 100 : undefined}
              />
            </div>
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-[13px] font-medium text-[#e6f2df]">{t("charts.clients")}</p>
            <p className="text-[12px] text-[#c5f27a]">{t("charts.targetLine", { count: targetClients })}</p>
            <div className="mt-2 h-56">
              <ClientsChart
                data={monthly.points.map((p) => ({ label: labelOf(p.month), clients: p.clients }))}
                target={targetClients}
                targetLabel={t("charts.targetLine", { count: targetClients })}
                seriesLabel={t("charts.clientsSeries")}
              />
            </div>
          </div>
        </div>
      )}
    </RadarCollapsible>
  );
}
