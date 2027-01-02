"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { ceoPeriodParam } from "@/lib/ceo/ceo-period-model";
import { ceoTabHref } from "@/lib/ceo/goal-business-model";
import { radarPeriodQuery, type RadarPeriod } from "@/lib/ceo/radar-model";
import { PLAN_SCENARIO_NO } from "@/lib/ceo/radar-plan-model";
import type { RadarCell, RadarDashboard } from "@/lib/ceo/radar-dashboard-model";
import type { RadarTodo } from "@/lib/ceo/radar-todo-model";
import type { CeoGroup } from "@/lib/finance/finance-catalog";
import { RadarSignal } from "@/components/ceo/radar/radar-header";
import { useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { KeepTogether } from "@/components/os/keep-together";
import { useKpiFitFixed } from "@/components/os/use-kpi-fit";
import { RadarCollectionCard, RadarRevenueCard, RadarRiskCard, RadarTierCard } from "@/components/ceo/radar/radar-blocks";
import { progressWidth, radarGrowth } from "@/components/ceo/radar/radar-tab2-model";
import { cn } from "@/lib/utils";

// Tab 2 «CEO Radar» của CEO Command Center (OGS-339 → OGS-363 dựng lại theo mockup Anna) — màn CHỈ XEM, không có ô nhập. Số lần đầu do
// máy chủ nạp (ceo-radar-tab.tsx) theo kỳ của bộ chọn kỳ CHUNG (đầu trang .hero — page.tsx, ngoài Suspense); «Làm mới» ở đầu trang = máy
// chủ vẽ lại; Thử lại khi lỗi → GET /api/v1/ceo/radar?ky=….
// Thứ tự khối (đúng mockup): banner xanh «Business pulse» → 4 thẻ số có thanh tiến độ → [Doanh thu so với mục tiêu | Client mix theo Tier]
// → [Tiến độ thu tiền | Việc cần CEO xử lý] → ô dẫn sang tab Mục tiêu kinh doanh → khối OS giữ (Chi tiết số liệu).
// Số = ĐÚNG số tab 1 cùng kỳ (radar-dashboard-model.ts) — không tính lại. Tiền đủ chữ số kèm ₫ (dài thì giảm cỡ chữ, không cắt, không
// rút gọn «tr / tỷ»). Thiếu nguồn → «Chưa có dữ liệu» (không hiện 0); lỗi đọc Tài chính → khối đó báo lỗi + 1 dòng Thử lại.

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

/** Khung chờ phần số (nền sáng, đúng bố cục mới): banner → 4 thẻ số → 2 hàng .grid → ô dẫn Tab 1. Chỉ dùng lớp Tailwind (đặt đâu cũng được). */
export function RadarBodySkeleton({ label }: { label: string }) {
  const box = "animate-pulse bg-[#e7ede4] motion-reduce:animate-none";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-[14px]">
      <span className="sr-only">{label}</span>
      <div className={cn(box, "h-[140px] rounded-[18px]")} />
      <div className="grid grid-cols-1 gap-3 min-[561px]:grid-cols-2 min-[1101px]:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn(box, "h-[118px] rounded-[14px]")} />
        ))}
      </div>
      {[0, 1].map((row) => (
        <div key={row} className="grid grid-cols-1 gap-[14px] min-[1101px]:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
          <div className={cn(box, "h-[290px] rounded-[16px]")} />
          <div className={cn(box, "h-[290px] rounded-[16px]")} />
        </div>
      ))}
      <div className={cn(box, "h-[84px] rounded-[16px]")} />
    </div>
  );
}

function useText() {
  const t = useTranslations("components.ceo.radar.tab2");
  const f = useRadarFormat();
  const noData = t("noData");
  const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
  return {
    noData,
    money: (v: number | null | undefined) => (ok(v) ? f.money(v) : noData),
    pct: (v: number | null | undefined) => (ok(v) ? f.pct(v) : noData),
    num: (v: number | null | undefined) => (ok(v) ? f.num(v) : noData),
    cell: (c: RadarCell) => (c.kind === "value" ? f.money(c.value) : c.kind === "missing" ? noData : t("readError")),
  };
}

function useGroupsText() {
  const t = useTranslations("components.ceo.plan.pnl.groups");
  return (groups: readonly CeoGroup[]) => groups.map((g) => t(g)).join(", ");
}

// ---------- Banner ----------

function RadarBanner({ data, userId }: { data: RadarDashboard; userId: string }) {
  const t = useTranslations("components.ceo.radar.tab2.banner");
  const x = useText();
  const growth = radarGrowth(data.kpis.revenue.target, data.kpis.revenue.actual);
  return (
    <section className="cp-banner" data-radar-banner={growth.kind}>
      <div className="min-w-0">
        <div className="cp-eyebrow">{t("eyebrow")}</div>
        <h2>
          {growth.kind === "need"
            ? t.rich("need", {
                amount: x.money(growth.amount),
                m: (chunks) => <span className="whitespace-nowrap tabular-nums">{chunks}</span>,
              })
            : t(growth.kind)}
        </h2>
        <p>{t("desc")}</p>
      </div>
      <RadarSignal userId={userId} />
    </section>
  );
}

// ---------- 4 thẻ số ----------

function RadarKpi({
  id,
  label,
  value,
  sub,
  progress,
  up,
  warning,
}: {
  id: string;
  label: string;
  /** null → «Chưa có dữ liệu» (chữ xám). */
  value: string | null;
  sub: string;
  /** % độ dài thanh; null → thanh để trống (không hiện 0%). */
  progress: number | null;
  up?: boolean;
  warning?: boolean;
}) {
  const x = useText();
  const width = progressWidth(progress);
  const tone = value !== null && (up ? "cp-up" : warning ? "cp-warning" : undefined);
  return (
    <div className="cp-kpi" data-radar-kpi={id}>
      <div className="cp-label">{label}</div>
      {/* OGS-442: mọi số (tiền, %, số khách) 1 dòng — khung .cp-kpis co chữ cả 4 thẻ khi số không vừa (useKpiFitFixed). */}
      <div className={cn("cp-value", value === null && "cp-empty", tone)} data-kpi-fit={value === null ? undefined : ""}>
        {value === null ? x.noData : value}
      </div>
      <small>
        <KeepTogether>{sub}</KeepTogether>
      </small>
      <div className={cn("cp-progress", warning && "cp-warning")} aria-hidden data-radar-progress={width === null ? "empty" : Math.round(width)}>
        {width !== null && <b style={{ width: `${width}%` }} />}
      </div>
    </div>
  );
}

function RadarKpis({ data }: { data: RadarDashboard }) {
  const t = useTranslations("components.ceo.radar.tab2.kpi");
  const x = useText();
  const k = data.kpis;
  const rev = k.revenue;
  const hasTarget = rev.target !== null && rev.target > 0;
  const clientsPct = k.clients.actualTotal !== null && k.clients.targetTotal > 0 ? (k.clients.actualTotal / k.clients.targetTotal) * 100 : null;
  const staffMissing = k.staff.cost.kind !== "value";
  const fit = useKpiFitFixed<HTMLElement>();
  return (
    <section ref={fit.ref} style={fit.style} className="cp-kpis" aria-label={t("aria")} data-radar-kpis>
      <RadarKpi
        id="revenue"
        label={t("revenue")}
        value={rev.actual.kind === "value" ? x.money(rev.actual.value) : null}
        sub={hasTarget ? t("revenueSub", { pct: x.pct(rev.pct), target: x.money(rev.target) }) : t("revenueNoTarget")}
        progress={hasTarget ? rev.pct : null}
      />
      <RadarKpi
        id="clients"
        label={t("clients")}
        value={k.clients.actualTotal === null ? null : x.num(k.clients.actualTotal)}
        sub={k.clients.targetTotal > 0 ? t("clientsSub", { pct: x.pct(clientsPct), target: x.num(k.clients.targetTotal) }) : t("clientsNoTarget")}
        progress={clientsPct}
      />
      <RadarKpi
        id="margin"
        label={t("margin")}
        value={k.margin.pct === null ? null : x.pct(k.margin.pct)}
        sub={
          k.margin.profit.kind === "value"
            ? t("marginSub", { threshold: x.pct(k.margin.threshold), profit: x.money(k.margin.profit.value) })
            : t("marginSubNoProfit", { threshold: x.pct(k.margin.threshold) })
        }
        progress={k.margin.pct === null || k.margin.threshold <= 0 ? null : (k.margin.pct / k.margin.threshold) * 100}
        up={k.margin.ok === true}
        warning={k.margin.ok === false}
      />
      <RadarKpi
        id="staff"
        label={t("staff")}
        value={staffMissing || k.staff.pct === null ? null : x.pct(k.staff.pct)}
        sub={
          k.staff.cost.kind === "value"
            ? t("staffSub", { threshold: x.pct(k.staff.threshold), cost: x.money(k.staff.cost.value) })
            : t("staffSubNoCost", { threshold: x.pct(k.staff.threshold) })
        }
        progress={staffMissing || k.staff.pct === null || k.staff.threshold <= 0 ? null : (k.staff.pct / k.staff.threshold) * 100}
        warning={k.staff.ok === false}
      />
    </section>
  );
}

/** Có khối nào không đọc được Tài chính → 1 dòng báo + Thử lại (từng khối vẫn tự ghi lỗi của mình). */
function hasReadError(d: RadarDashboard): boolean {
  const k = d.kpis;
  return (
    k.revenue.actual.kind === "error" ||
    k.margin.profit.kind === "error" ||
    k.staff.cost.kind === "error" ||
    k.clients.actual === null ||
    k.cash === null ||
    d.charts.revenueMonthly === null
  );
}

function RadarReadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("components.ceo.radar");
  return (
    <div role="alert" data-screen-state="error" className="cp-alert">
      <span className="min-w-0 flex-1">{t("tab2.readError")}</span>
      <button type="button" onClick={onRetry} className="cp-btn">
        <RefreshCw size={14} aria-hidden />
        {t("retry")}
      </button>
    </div>
  );
}

// ---------- Ô dẫn sang tab Mục tiêu kinh doanh ----------

function RadarGoalsLink({ data, period }: { data: RadarDashboard; period: string }) {
  const t = useTranslations("components.ceo.radar.tab2.goto");
  const td = useTranslations("components.ceo.radar.dash");
  const tp = useTranslations("components.ceo.plan.scenario");
  const scenarioName = tp("label", { no: PLAN_SCENARIO_NO[data.scenario.kind], name: tp(`kind.${data.scenario.kind}`) });
  return (
    <section className="cp-card cp-goto" aria-label={t("title")} data-radar-goals-link>
      <div className="min-w-0">
        <h3>{t("title")}</h3>
        <p className="cp-sub mb-0" data-radar-scenario={data.scenario.kind}>
          {t("text", { scenario: scenarioName })}
          {data.scenario.version === 0 && ` (${td("scenarioDefault")})`}
        </p>
      </div>
      <Link href={ceoTabHref("goals", period)} data-radar-plan-link className="cp-btn cp-btn-primary">
        {t("button")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </section>
  );
}

// ---------- Khối OS giữ (mockup không có): Chi tiết số liệu ----------

function Rows({ caption, rows }: { caption: string; rows: [string, ReactNode, string?][] }) {
  return (
    <table className="cp-rows">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {rows.map(([label, value, cls]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td className={cn("cp-num", cls)}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RadarDetails({ data }: { data: RadarDashboard }) {
  const t = useTranslations("components.ceo.radar.tab2.details");
  const td = useTranslations("components.ceo.radar.dash");
  const tc = useTranslations("components.ceo.radar.charts");
  const x = useText();
  const groupsText = useGroupsText();
  const [open, setOpen] = useState(false);
  const k = data.kpis;
  const gapTone = k.revenue.gap === null ? undefined : k.revenue.gap < 0 ? "text-[#a84839]" : "text-[#35754f]";
  const monthly = data.charts.cashMonthly;
  return (
    <details className="cp-details" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} data-radar-details>
      <summary>
        <span className="min-w-0">
          {t("title")}
          <small className="cp-summary-sub">{t("sub")}</small>
        </span>
        <ChevronDown size={18} aria-hidden className="cp-chevron" />
      </summary>
      <div className="cp-details-body cp-detail-grid">
        <div className="min-w-0">
          <h4>{t("revenue")}</h4>
          <Rows
            caption={t("revenue")}
            rows={[
              [td("revenue.target"), x.money(k.revenue.target)],
              [td("revenue.actual"), x.cell(k.revenue.actual)],
              [td("revenue.pct"), x.pct(k.revenue.pct)],
              [td("revenue.gap"), x.money(k.revenue.gap), gapTone],
            ]}
          />
          <p className="cp-note mt-1">{td("revenue.note")}</p>
        </div>
        <div className="min-w-0">
          <h4>{t("margin")}</h4>
          <Rows
            caption={t("margin")}
            rows={[
              [td("margin.profit"), x.cell(k.margin.profit)],
              [td("margin.threshold"), x.pct(k.margin.threshold)],
            ]}
          />
          {k.margin.missingGroups.length > 0 && <p className="cp-note mt-1 text-[#a96d25]">{td("margin.missing", { groups: groupsText(k.margin.missingGroups) })}</p>}
          <h4 className="mt-4">{t("staff")}</h4>
          <Rows
            caption={t("staff")}
            rows={[
              [td("staff.cost"), x.cell(k.staff.cost)],
              [td("staff.budget"), x.money(k.staff.budget)],
              [td("staff.threshold"), x.pct(k.staff.threshold)],
            ]}
          />
          {k.staff.missingGroups.length > 0 && <p className="cp-note mt-1 text-[#a96d25]">{td("staff.missing", { groups: groupsText(k.staff.missingGroups) })}</p>}
        </div>
        <div className="min-w-0">
          <h4>{t("monthly")}</h4>
          {monthly === null || k.cash === null ? (
            <p role="alert" className="py-2 text-[13px] text-[#a84839]">
              {td("blockError")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="cp-rows">
                <caption className="sr-only">{t("monthly")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("month")}</th>
                    <th scope="col" className="cp-num">
                      {td("cash.received")}
                    </th>
                    <th scope="col" className="cp-num">
                      {td("cash.expected")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {monthly.points.map((p) => (
                    <tr key={p.month}>
                      <th scope="row" className="tabular-nums">{`${p.month.slice(5, 7)}/${p.month.slice(0, 4)}`}</th>
                      <td className="cp-num">{x.money(p.received)}</td>
                      <td className="cp-num">{x.money(p.expected)}</td>
                    </tr>
                  ))}
                  {monthly.noDueExpected > 0 && (
                    <tr>
                      <th scope="row">{tc("noDue")}</th>
                      <td className="cp-num">—</td>
                      <td className="cp-num">{x.money(monthly.noDueExpected)}</td>
                    </tr>
                  )}
                  <tr>
                    <th scope="row" className="font-semibold">
                      {tc("total")}
                    </th>
                    <td className="cp-num font-semibold">{x.money(k.cash.received)}</td>
                    <td className="cp-num font-semibold">{x.money(k.cash.expected)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="cp-note mt-1">
            {td("cash.total")}: <span className="tabular-nums">{k.cash ? x.money(k.cash.total) : x.noData}</span>
          </p>
        </div>
      </div>
    </details>
  );
}

// ---------- Màn ----------

export function RadarScreen({ initial, todo, userId }: { initial: RadarDashboard; todo: RadarTodo; userId: string }) {
  const t = useTranslations("components.ceo.radar");
  // Số tải lại bằng Thử lại gắn với bản máy chủ đã gửi; «Làm mới» (máy chủ vẽ lại) gửi bản mới → dùng bản mới.
  const [loaded, setLoaded] = useState<{ base: RadarDashboard; data: RadarDashboard } | null>(null);
  const data = loaded && loaded.base === initial ? loaded.data : initial;
  const [state, setState] = useState<LoadState>("idle");
  const reqId = useRef(0);
  const period = initial.period;
  const periodParam = ceoPeriodParam(period);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setState("loading");
    try {
      const res = await fetch(`/api/v1/ceo/radar?${radarPeriodQuery(period)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { data: RadarDashboard };
      if (id !== reqId.current) return;
      setLoaded({ base: initial, data: body.data });
      setState("idle");
    } catch {
      if (id === reqId.current) setState("error");
    }
  }, [period, initial]);

  if (state === "loading") return <RadarBodySkeleton label={t("loading")} />;
  if (state === "error") {
    return (
      <div role="alert" data-screen-state="error" className="cp-card flex flex-col items-center gap-3 py-8 text-center" data-screen="ceo-radar">
        <p className="text-[14px]">{t("loadError")}</p>
        <button type="button" onClick={() => void load()} className="cp-btn cp-btn-primary">
          <RefreshCw size={15} aria-hidden />
          {t("retry")}
        </button>
      </div>
    );
  }
  return (
    <div data-screen="ceo-radar" className="min-w-0">
      <RadarBanner data={data} userId={userId} />
      {hasReadError(data) && <RadarReadError onRetry={() => void load()} />}
      <RadarKpis data={data} />
      <div className="cp-grid">
        <RadarRevenueCard data={data} />
        <RadarTierCard data={data} />
      </div>
      <div className="cp-grid">
        <RadarCollectionCard data={data} />
        <RadarRiskCard todo={todo} period={periodParam} />
      </div>
      <RadarGoalsLink data={data} period={periodParam} />
      <RadarDetails data={data} />
    </div>
  );
}
