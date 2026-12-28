"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Lock, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { ceoPeriodParam } from "@/lib/ceo/ceo-period-model";
import { ceoTabHref } from "@/lib/ceo/goal-business-model";
import { radarPeriodQuery, type RadarPeriod, type RadarView } from "@/lib/ceo/radar-model";
import { RadarHeader } from "@/components/ceo/radar/radar-header";
import { RadarSummaryTiles } from "@/components/ceo/radar/radar-summary";
import { RadarSettingsPanel } from "@/components/ceo/radar/radar-settings";
import { RADAR_CARD, useRadarFormat } from "@/components/ceo/radar/radar-ui";

// Màn CEO Radar (OGS-303) — tab CEO Radar của CEO Command Center (OGS-337). Số lần đầu do máy chủ nạp (ceo-radar-tab.tsx) theo kỳ của bộ
// chọn kỳ CHUNG trên đầu trang (đổi kỳ → máy chủ vẽ lại tab, trang gắn key theo kỳ nên màn này nạp lại từ đầu); lưu cài đặt / Thử lại →
// gọi lại GET /api/v1/ceo/radar?ky=… (chỉ CEO V6.3). Không còn bộ chọn kỳ riêng / chế độ "2026–2027".
// Đang tải: khung chờ không có số. Lỗi: câu báo + nút Thử lại.
// OGS-338: phần kế hoạch chi tiết (Performance, Target Client, Tier, danh sách khách, biểu đồ tháng — khối A; Headcount — B; Commission — C;
// P&L — D; Client Cashflow — E) chuyển sang tab 1 «Mục tiêu kinh doanh» (plan-screen.tsx) để 2 tab không hiện trùng. Tab Radar giữ chỉ số
// tổng quát (thẻ đồng bộ, 4 ô tóm tắt kịch bản Base, cảnh báo vượt budget nhân sự) + Cài đặt Radar + link sang tab 1.

type LoadState = "idle" | "loading" | "error";

/** Nhãn kỳ ("năm 2026", "quý 2/2026"…) — dùng chung tab Radar và tab 1 (plan-screen.tsx). */
export function usePeriodLabel() {
  const t = useTranslations("components.ceo.radar.period");
  return (p: RadarPeriod) => {
    if (p.mode === "ytd") return t("labelYtd", { year: p.year });
    if (p.mode === "quarter") return t("labelQuarter", { quarter: p.quarter, year: p.year });
    if (p.mode === "month") return t("labelMonth", { month: p.month, year: p.year });
    return t("labelYear", { year: p.year });
  };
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
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-3">
        <div className="flex items-baseline justify-between gap-2 sm:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("scenarioClients")}</dt>
          <dd className="text-right text-[15px] font-semibold tabular-nums text-[#e6f2df] sm:text-left">{f.num(view.summary.targetClientTotal)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 sm:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("cashflowClients")}</dt>
          <dd className="text-right text-[15px] font-semibold tabular-nums text-[#e6f2df] sm:text-left">{f.num(view.clients.cashflowClients)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 sm:block">
          <dt className="text-[12px] text-[#9fb8a3]">{t("totalIn")}</dt>
          <dd className="whitespace-nowrap text-right text-[15px] font-semibold tabular-nums text-[#c5f27a] sm:text-left">{f.money(view.performance.total)}</dd>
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
      <div className="grid grid-cols-1 gap-3 min-[431px]:grid-cols-2 xl:grid-cols-4">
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
  const period = initial.period;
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

  const label = periodLabel(view.period);
  return (
    <section data-screen="ceo-radar" className="space-y-5 overflow-hidden rounded-2xl bg-[#16231a] p-4 text-[#e6f2df] sm:p-6">
      <RadarHeader year={view.scenario.year} />
      <SyncCard view={view} />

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
          <RadarSummaryTiles
            summary={view.summary}
            inputs={view.scenario.inputs}
            year={view.scenario.year}
            profitMarginTarget={view.settings.profitMarginTarget}
            headcountBudgetPct={view.settings.headcountBudgetPct}
          />
          <Link
            href={ceoTabHref("goals", ceoPeriodParam(view.period))}
            data-radar-plan-link
            className={`${RADAR_CARD} flex min-h-11 items-center justify-between gap-3 text-[13px] text-[#dbe9d6] hover:border-[#c5f27a]/60`}
          >
            <span className="min-w-0">
              <span className="block font-semibold text-[#e6f2df]">{t("planLink.title", { label })}</span>
              <span className="block text-[12px] text-[#9fb8a3]">{t("planLink.hint")}</span>
            </span>
            <ArrowRight size={18} aria-hidden className="shrink-0 text-[#c5f27a]" />
          </Link>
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
