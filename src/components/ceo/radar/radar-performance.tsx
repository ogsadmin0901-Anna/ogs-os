"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import type { RadarClientStats, RadarPerformance, RadarScenarioResult } from "@/lib/ceo/radar-model";
import { GrossTag, MoneyRow, RADAR_COLOR, RadarCard, useRadarFormat } from "@/components/ceo/radar/radar-ui";

// Khối Performance + Target Client của CEO Radar (OGS-303 — mockup Anna). Tiền gồm VAT, PIT; Dự thu tách dòng Cọc; % so target N/A khi
// chưa có target.

export function RadarPerformanceCard({ p, label, undatedInvoices }: { p: RadarPerformance; label: string; undatedInvoices: number }) {
  const t = useTranslations("components.ceo.radar.performance");
  const f = useRadarFormat();
  const expected = p.expectedService + p.expectedDeposit;
  const scale = Math.max(p.target ?? 0, p.total, 1);
  const w = (v: number) => `${Math.min((v / scale) * 100, 100)}%`;
  return (
    <RadarCard title={t("title", { label })} badge={<GrossTag />} className="lg:col-span-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[12px] text-[#9fb8a3]">{t("targetRevenue")}</p>
          <p className="mt-0.5 whitespace-nowrap text-[22px] font-bold tabular-nums text-[#f1f8ec] sm:text-[26px]">{f.money(p.target)}</p>
          <p className="text-[12px] text-[#9fb8a3]">{p.target === null ? t("noTarget") : t("targetOf", { label })}</p>
        </div>
        <div className="min-w-0 sm:text-right">
          <p className="text-[12px] text-[#9fb8a3]">{t("totalIn", { label })}</p>
          <p className="mt-0.5 whitespace-nowrap text-[22px] font-bold tabular-nums text-[#c5f27a] sm:text-[26px]">{f.money(p.total)}</p>
          <p className="text-[12px] text-[#9fb8a3]">{t("ofTarget", { pct: f.pct(p.totalPct) })}</p>
        </div>
      </div>

      <div
        role="img"
        aria-label={t("barAria", { received: f.money(p.received), expected: f.money(expected), target: f.money(p.target) })}
        className="relative mt-4 h-4 w-full rounded-full bg-[#2a3d2e]"
      >
        <div className="absolute inset-y-0 left-0 flex overflow-hidden rounded-full" style={{ width: w(p.total) }}>
          <span style={{ width: `${p.total ? (p.received / p.total) * 100 : 0}%`, background: RADAR_COLOR.received }} />
          <span style={{ width: `${p.total ? (expected / p.total) * 100 : 0}%`, background: RADAR_COLOR.expected }} />
        </div>
        {p.target !== null && (
          <span aria-hidden title={t("targetMark")} className="absolute -top-1 h-6 w-0.5 bg-[#f1f8ec]" style={{ left: `calc(${w(p.target)} - 1px)` }} />
        )}
      </div>

      <div className="mt-3 divide-y divide-[#2f4434]">
        <MoneyRow label={t("received")} dot={RADAR_COLOR.received} value={f.money(p.received)} sub={f.pct(p.receivedPct)} strong />
        <div className="py-1">
          <MoneyRow label={t("expected")} dot={RADAR_COLOR.expected} value={f.money(expected)} sub={f.pct(p.expectedPct)} strong />
          <div className="pl-5">
            <MoneyRow label={t("expectedService")} value={f.money(p.expectedService)} />
            <MoneyRow label={<span title={t("depositHint")}>{t("deposit")}</span>} value={f.money(p.expectedDeposit)} />
          </div>
        </div>
      </div>

      <div className="mt-3">
        <p className="mb-1 text-[12px] font-medium text-[#9fb8a3]">{t("agingTitle")}</p>
        <ul className="grid grid-cols-1 gap-x-4 min-[420px]:grid-cols-2">
          {p.aging.map((a) => (
            <li key={a.key}>
              <MoneyRow label={t(`aging.${a.key}`)} value={f.money(a.total)} />
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        {p.years.map((y) => (
          <div key={y.year} className="rounded-lg bg-[#182a1d] p-3">
            <p className="text-[12px] font-semibold text-[#c5f27a]">{t("actualYear", { year: y.year })}</p>
            <MoneyRow label={t("totalYear", { year: y.year })} value={f.money(y.total)} strong />
            <MoneyRow label={t("received")} value={f.money(y.received)} />
            <MoneyRow label={t("expected")} value={f.money(y.expected)} />
          </div>
        ))}
      </div>

      {p.shortfall !== null && (
        <p className="mt-3 text-[13px] font-medium text-[#f1f8ec]">
          {p.shortfall > 0 ? t("shortfall", { amount: f.money(p.shortfall) }) : t("reached")}
        </p>
      )}
      {undatedInvoices > 0 && (
        <p role="status" className="mt-2 flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
          <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0" />
          {t("undated", { count: undatedInvoices })}
        </p>
      )}
    </RadarCard>
  );
}

export function RadarTargetClientCard({ clients, summary }: { clients: RadarClientStats; summary: RadarScenarioResult }) {
  const t = useTranslations("components.ceo.radar.targetClient");
  const f = useRadarFormat();
  const target = summary.targetClientTotal;
  const pct = target > 0 ? (clients.actual / target) * 100 : null;
  const r = 42;
  const c = 2 * Math.PI * r;
  const filled = pct === null ? 0 : Math.min(pct, 100) / 100;
  return (
    <RadarCard title={t("title")}>
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 100 100" role="img" aria-label={t("ringAria", { pct: f.pct(pct) })} className="h-28 w-28 shrink-0 -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="#2a3d2e" strokeWidth="10" />
          <circle cx="50" cy="50" r={r} fill="none" stroke={RADAR_COLOR.accent} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * filled} ${c}`} />
          <text x="50" y="50" transform="rotate(90 50 50)" textAnchor="middle" dominantBaseline="central" className="fill-[#f1f8ec] text-[18px] font-bold">
            {f.pct(pct)}
          </text>
        </svg>
        <div className="min-w-0 flex-1">
          <MoneyRow label={t("target")} value={f.num(target)} strong />
          <MoneyRow label={t("actual")} value={f.num(clients.actual)} strong />
          <p className="pt-1 text-[13px] text-[#f1f8ec]">
            {clients.actual >= target ? t("enough") : t("missing", { count: target - clients.actual })}
          </p>
        </div>
      </div>
      <p className="mt-3 text-[12px] text-[#9fb8a3]">
        {t("mix", { a: summary.targetClients.A, b: summary.targetClients.B, c: summary.targetClients.C })}
      </p>
    </RadarCard>
  );
}
