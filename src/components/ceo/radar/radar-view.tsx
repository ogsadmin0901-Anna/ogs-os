"use client";

import { useCallback, useRef, useState } from "react";
import { Check, Lock, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { RADAR_PERIOD_MODES, RADAR_YEARS, radarPeriodQuery, type RadarPeriod, type RadarView } from "@/lib/ceo/radar-model";
import { RadarHeader } from "@/components/ceo/radar/radar-header";
import { RadarPerformanceCard, RadarTargetClientCard } from "@/components/ceo/radar/radar-performance";
import { RadarClientList, RadarMonthlyCharts, RadarTierCards } from "@/components/ceo/radar/radar-tiers";
import { RadarModulesSoon, RadarSummaryTiles } from "@/components/ceo/radar/radar-summary";
import { RadarSettingsPanel } from "@/components/ceo/radar/radar-settings";
import { RADAR_CARD, useRadarFormat } from "@/components/ceo/radar/radar-ui";

// Màn CEO Radar (OGS-303) — tab Mục tiêu kinh doanh của Tổng quan CEO. Số lần đầu do máy chủ nạp (ceo-radar-tab.tsx); đổi kỳ / lưu cài đặt →
// gọi lại GET /api/v1/ceo/radar (chỉ CEO V6.3). Kỳ đang chọn giữ trên URL (?tab=goals&mode=…) để tải lại trang vẫn đúng kỳ.
// Đang tải: khung chờ không có số. Lỗi: câu báo + nút Thử lại.

type LoadState = "idle" | "loading" | "error";

function usePeriodLabel() {
  const t = useTranslations("components.ceo.radar.period");
  return (p: RadarPeriod) => {
    if (p.mode === "range") return t("labelRange");
    if (p.mode === "quarter") return t("labelQuarter", { quarter: p.quarter, year: p.year });
    if (p.mode === "month") return t("labelMonth", { month: p.month, year: p.year });
    return t("labelYear", { year: p.year });
  };
}

function syncUrl(p: RadarPeriod) {
  const params = new URLSearchParams(window.location.search);
  for (const k of ["mode", "year", "quarter", "month"]) params.delete(k);
  params.set("tab", "goals");
  for (const [k, v] of new URLSearchParams(radarPeriodQuery(p))) params.set(k, v);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
}

function PeriodPicker({ period, onChange, disabled }: { period: RadarPeriod; onChange: (p: RadarPeriod) => void; disabled: boolean }) {
  const t = useTranslations("components.ceo.radar.period");
  const modeOptions = RADAR_PERIOD_MODES.map((m) => ({ value: m, label: t(m) }));
  const yearOptions = RADAR_YEARS.map((y) => ({ value: String(y), label: String(y) }));
  const quarterOptions = [1, 2, 3, 4].map((q) => ({ value: String(q), label: t("quarterOption", { quarter: q }) }));
  const monthOptions = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: t("monthOption", { month: i + 1 }) }));
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("label")}>
      <span className="text-[12px] font-medium text-[#b9cdb9]">{t("label")}</span>
      <CustomSelect size="sm" aria-label={t("label")} value={period.mode} options={modeOptions} disabled={disabled} onChange={(v) => onChange({ ...period, mode: v as RadarPeriod["mode"] })} />
      {period.mode !== "range" && (
        <CustomSelect size="sm" aria-label={t("yearAria")} value={String(period.year)} options={yearOptions} disabled={disabled} onChange={(v) => onChange({ ...period, year: Number(v) as RadarPeriod["year"] })} />
      )}
      {period.mode === "quarter" && (
        <CustomSelect size="sm" aria-label={t("subAria")} value={String(period.quarter)} options={quarterOptions} disabled={disabled} onChange={(v) => onChange({ ...period, quarter: Number(v) })} />
      )}
      {period.mode === "month" && (
        <CustomSelect size="sm" aria-label={t("subAria")} value={String(period.month)} options={monthOptions} disabled={disabled} onChange={(v) => onChange({ ...period, month: Number(v) })} />
      )}
    </div>
  );
}

function SyncCard({ view }: { view: RadarView }) {
  const t = useTranslations("components.ceo.radar.sync");
  const f = useRadarFormat();
  return (
    <section aria-label={t("aria")} className={`${RADAR_CARD} min-w-0 flex-1`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[#c5f27a]/15 px-2 py-0.5 text-[12px] font-medium text-[#c5f27a]">
          <Check size={13} aria-hidden />
          {t("synced")}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#3d5a44] px-2 py-0.5 text-[12px] text-[#b9cdb9]">
          <Lock size={12} aria-hidden />
          {t("private")}
        </span>
        <span className="text-[12px] text-[#9fb8a3]">{view.updatedAt ? t("updatedAt", { time: f.dateTime(view.updatedAt) }) : t("neverSaved")}</span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 min-[420px]:grid-cols-3">
        <div className="flex items-baseline justify-between gap-2 min-[420px]:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("scenarioClients")}</dt>
          <dd className="text-right text-[15px] font-semibold tabular-nums text-[#e6f2df] min-[420px]:text-left">{f.num(view.summary.targetClientTotal)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 min-[420px]:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("cashflowClients")}</dt>
          <dd className="text-right text-[15px] font-semibold tabular-nums text-[#e6f2df] min-[420px]:text-left">{f.num(view.clients.cashflowClients)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 min-[420px]:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("totalIn")}</dt>
          <dd className="whitespace-nowrap text-right text-[15px] font-semibold tabular-nums text-[#c5f27a] min-[420px]:text-left">{f.money(view.performance.total)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Khung chờ phần số (không có số). */
export function RadarBodySkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-4">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="h-72 animate-pulse rounded-xl bg-[#1f3024] lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-xl bg-[#1f3024]" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-44 animate-pulse rounded-xl bg-[#1f3024]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-[#1f3024]" />
        ))}
      </div>
    </div>
  );
}

export function RadarScreen({ initial }: { initial: RadarView }) {
  const t = useTranslations("components.ceo.radar");
  const periodLabel = usePeriodLabel();
  const [view, setView] = useState(initial);
  const [period, setPeriod] = useState(initial.period);
  const [state, setState] = useState<LoadState>("idle");
  const reqId = useRef(0);

  const load = useCallback(async (p: RadarPeriod) => {
    const id = ++reqId.current;
    setState("loading");
    try {
      const res = await fetch(`/api/v1/ceo/radar?${radarPeriodQuery(p)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { data: RadarView };
      if (id !== reqId.current) return;
      setView(body.data);
      setState("idle");
    } catch {
      if (id === reqId.current) setState("error");
    }
  }, []);

  const changePeriod = (p: RadarPeriod) => {
    setPeriod(p);
    syncUrl(p);
    void load(p);
  };

  const label = periodLabel(view.period);
  return (
    <section data-screen="ceo-radar" className="space-y-5 overflow-hidden rounded-2xl bg-[#16231a] p-4 text-[#e6f2df] sm:p-6">
      <RadarHeader year={view.scenario.year} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <SyncCard view={view} />
        <div className={`${RADAR_CARD} lg:w-auto`}>
          <PeriodPicker period={period} onChange={changePeriod} disabled={state === "loading"} />
        </div>
      </div>

      {state === "loading" && <RadarBodySkeleton label={t("loading")} />}
      {state === "error" && (
        <div role="alert" data-screen-state="error" className={`${RADAR_CARD} flex flex-col items-center gap-3 py-8 text-center`}>
          <p className="text-[14px] text-[#f1f8ec]">{t("loadError")}</p>
          <button
            type="button"
            onClick={() => void load(period)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#c5f27a] px-4 text-[13px] font-semibold text-[#14210f] hover:bg-[#d4f797]"
          >
            <RefreshCw size={15} aria-hidden />
            {t("retry")}
          </button>
        </div>
      )}
      {state === "idle" && (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <RadarPerformanceCard p={view.performance} label={label} undatedInvoices={view.undatedInvoices} />
            <RadarTargetClientCard clients={view.clients} summary={view.summary} />
          </div>
          <RadarTierCards clients={view.clients} summary={view.summary} thresholds={view.settings.tierThresholds} />
          <RadarClientList clients={view.clients} />
          <RadarMonthlyCharts monthly={view.monthly} targetClients={view.summary.targetClientTotal} />
          <RadarSummaryTiles
            summary={view.summary}
            inputs={view.scenario.inputs}
            year={view.scenario.year}
            profitMarginTarget={view.settings.profitMarginTarget}
            headcountBudgetPct={view.settings.headcountBudgetPct}
          />
          <RadarModulesSoon />
        </>
      )}
      <RadarSettingsPanel
        key={`${view.settings.version}-${view.settings.updatedAt ?? ""}`}
        view={view}
        onSaved={() => void load(period)}
        onReload={() => void load(period)}
      />
    </section>
  );
}
