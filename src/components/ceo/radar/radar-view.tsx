"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { ceoPeriodParam } from "@/lib/ceo/ceo-period-model";
import { ceoTabHref } from "@/lib/ceo/goal-business-model";
import { RADAR_TIERS, radarPeriodQuery, type RadarPeriod } from "@/lib/ceo/radar-model";
import { PLAN_SCENARIO_NO } from "@/lib/ceo/radar-plan-model";
import type { RadarCell, RadarDashboard } from "@/lib/ceo/radar-dashboard-model";
import type { RadarTodo } from "@/lib/ceo/radar-todo-model";
import type { CeoGroup } from "@/lib/finance/finance-catalog";
import { RadarHeader } from "@/components/ceo/radar/radar-header";
import { FitMoney, MoneyRow, RADAR_CARD, RADAR_COLOR, TierBar, useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { cn } from "@/lib/utils";

// Tab 2 «CEO Radar» của CEO Command Center (OGS-339) — màn CHỈ XEM, không có ô nhập. Số lần đầu do máy chủ nạp (ceo-radar-tab.tsx) theo kỳ
// của bộ chọn kỳ CHUNG (đổi kỳ → máy chủ vẽ lại tab, gắn key theo kỳ nên mọi thẻ / biểu đồ đổi theo); Thử lại → GET /api/v1/ceo/radar?ky=….
// Bố cục: đầu màn (radar quét nhẹ, tắt được — nhớ theo người xem) · dòng «Theo kịch bản: …» + link «Chỉnh kế hoạch ở Tab 1» · hàng thẻ KPI ·
// 3 biểu đồ · «Việc cần CEO xử lý».
// Số = ĐÚNG số tab 1 cùng kỳ (radar-dashboard-model.ts). Tiền đủ chữ số, dấu chấm, canh phải; chỉ trục biểu đồ rút gọn. Thiếu nguồn →
// «Chưa có dữ liệu» (không hiện 0); Revenue = 0 → % hiện «—»; lỗi đọc Tài chính chỉ làm khối đó báo lỗi.
// Khung «Cài đặt Radar» đã chuyển sang cuối tab 1 (plan-screen.tsx).

const RevenueTargetChart = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.RevenueTargetChart), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});
const TierMixChart = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.TierMixChart), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});
const IncomeChart = dynamic(() => import("@/components/ceo/radar/radar-charts").then((m) => m.IncomeChart), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});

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

function ChartSkeleton() {
  return <div aria-hidden className="h-full w-full animate-pulse rounded-lg bg-[#1a2b1f]" />;
}

/** Khung chờ phần số (không có số): hàng thẻ + 3 biểu đồ + việc cần xử lý. */
export function RadarBodySkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-4">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={cn("h-44 animate-pulse rounded-xl bg-[#1f3024]", i === 0 && "xl:col-span-2")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-72 animate-pulse rounded-xl bg-[#1f3024]" />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded-xl bg-[#1f3024]" />
    </div>
  );
}

// ---------- Khối dùng chung ----------

function Card({
  title,
  badge,
  className,
  sectionClassName,
  children,
}: {
  title: string;
  badge?: ReactNode;
  className?: string;
  sectionClassName?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn(RADAR_CARD, "flex min-w-0 flex-col gap-2", sectionClassName)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[#e6f2df]">{title}</h3>
        {badge}
      </div>
      <div className={cn("min-w-0", className)}>{children}</div>
    </section>
  );
}

function StatusChip({ ok, okText, badText }: { ok: boolean | null; okText: string; badText: string }) {
  if (ok === null) return null;
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
        ok ? "bg-[#c5f27a]/15 text-[#c5f27a]" : "bg-rose-500/15 text-rose-200",
      )}
    >
      {ok ? okText : badText}
    </span>
  );
}

function BlockError({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  const t = useTranslations("components.ceo.radar.dash");
  return (
    <div role="alert" data-screen-state="error" className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">
      <AlertTriangle size={14} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">{t("blockError")}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300/50 px-3 text-[12px] font-medium hover:bg-rose-300/10 disabled:opacity-50"
      >
        <RefreshCw size={13} aria-hidden />
        {t("retry")}
      </button>
    </div>
  );
}

/** Chữ của ô tiền: đủ chữ số · «Chưa có dữ liệu» · (lỗi do BlockError hiện riêng) "—". */
function useCellText() {
  const t = useTranslations("components.ceo.radar.dash");
  const f = useRadarFormat();
  return {
    cell: (c: RadarCell) => (c.kind === "value" ? f.money(c.value) : c.kind === "missing" ? t("noData") : t("dash")),
    money: (v: number | null) => (v === null || !Number.isFinite(v) ? t("dash") : f.money(v)),
    pct: (v: number | null) => (v === null || !Number.isFinite(v) ? t("dash") : f.pct(v)),
    num: (v: number | null) => (v === null || !Number.isFinite(v) ? t("dash") : f.num(v)),
  };
}

function useGroupsText() {
  const t = useTranslations("components.ceo.plan.pnl.groups");
  return (groups: readonly CeoGroup[]) => groups.map((g) => t(g)).join(", ");
}

// ---------- Thẻ KPI ----------

function KpiCards({ data, onRetry, retrying }: { data: RadarDashboard; onRetry: () => void; retrying: boolean }) {
  const t = useTranslations("components.ceo.radar.dash");
  const tt = useTranslations("components.ceo.radar.tier");
  const x = useCellText();
  const groupsText = useGroupsText();
  const k = data.kpis;
  const revError = k.revenue.actual.kind === "error";
  const gapTone = k.revenue.gap === null ? "" : k.revenue.gap < 0 ? "text-rose-300" : "text-[#c5f27a]";
  return (
    <section aria-label={t("kpiAria")} className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-radar-kpis>
      {/* Revenue */}
      <Card title={t("revenue.title")} className="space-y-2" sectionClassName="xl:col-span-2">
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-right text-[12px] text-[#9fb8a3]">{t("revenue.actual")}</p>
            <FitMoney value={x.cell(k.revenue.actual)} maxPx={22} className="text-right text-[#f1f8ec]" />
          </div>
          <div className="min-w-0 divide-y divide-[#2f4434]">
            <MoneyRow label={t("revenue.target")} value={x.money(k.revenue.target)} />
            <MoneyRow label={t("revenue.pct")} value={x.pct(k.revenue.pct)} strong />
            <MoneyRow label={t("revenue.gap")} value={x.money(k.revenue.gap)} valueClassName={gapTone} />
          </div>
        </div>
        {revError && <BlockError onRetry={onRetry} retrying={retrying} />}
        <p className="text-[12px] text-[#9fb8a3]">{t("revenue.note")}</p>
      </Card>

      {/* Client theo Tier */}
      <Card title={t("clients.title")}>
        {k.clients.actual ? (
          <TierBar
            counts={k.clients.actual}
            ariaLabel={tt("barAria", { a: k.clients.actual.A, b: k.clients.actual.B, c: k.clients.actual.C })}
          />
        ) : (
          <BlockError onRetry={onRetry} retrying={retrying} />
        )}
        <table className="mt-2 w-full text-[13px]">
          <caption className="sr-only">{t("clients.title")}</caption>
          <thead>
            <tr className="text-[12px] text-[#9fb8a3]">
              <th scope="col" className="py-1 text-left font-normal">
                <span className="sr-only">{t("clients.tierCol")}</span>
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                {t("clients.target")}
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                {t("clients.actual")}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {RADAR_TIERS.map((tier) => (
              <tr key={tier} className="border-t border-[#2f4434]">
                <th scope="row" className="py-1 text-left font-normal text-[#b9cdb9]">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RADAR_COLOR.tier[tier] }} />
                    {tt("name", { tier })}
                  </span>
                </th>
                <td className="py-1 text-right text-[#dbe9d6]">{x.num(k.clients.target[tier])}</td>
                <td className="py-1 text-right font-semibold text-[#f1f8ec]">{k.clients.actual ? x.num(k.clients.actual[tier]) : t("dash")}</td>
              </tr>
            ))}
            <tr className="border-t border-[#2f4434]">
              <th scope="row" className="py-1 text-left font-medium text-[#e6f2df]">
                {t("clients.total")}
              </th>
              <td className="py-1 text-right font-semibold text-[#e6f2df]">{x.num(k.clients.targetTotal)}</td>
              <td className="py-1 text-right font-semibold text-[#f1f8ec]">{x.num(k.clients.actualTotal)}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      {/* Profit Margin */}
      <Card
        title={t("margin.title")}
        badge={<StatusChip ok={k.margin.ok} okText={t("margin.ok")} badText={t("margin.below")} />}
      >
        {k.margin.profit.kind === "error" ? (
          <BlockError onRetry={onRetry} retrying={retrying} />
        ) : (
          <>
            <FitMoney
              value={x.pct(k.margin.pct)}
              maxPx={22}
              className={cn("text-right", k.margin.ok === false ? "text-rose-300" : "text-[#f1f8ec]")}
            />
            <div className="mt-1 divide-y divide-[#2f4434]">
              <MoneyRow label={t("margin.threshold")} value={x.pct(k.margin.threshold)} />
              <MoneyRow label={t("margin.profit")} value={x.cell(k.margin.profit)} />
            </div>
            {k.margin.missingGroups.length > 0 && (
              <p className="mt-1 text-[12px] text-amber-200">{t("margin.missing", { groups: groupsText(k.margin.missingGroups) })}</p>
            )}
          </>
        )}
      </Card>

      {/* Staff Cost / Revenue */}
      <Card
        title={t("staff.title")}
        badge={<StatusChip ok={k.staff.ok} okText={t("staff.ok")} badText={t("staff.over")} />}
      >
        {k.staff.cost.kind === "error" ? (
          <BlockError onRetry={onRetry} retrying={retrying} />
        ) : (
          <>
            <FitMoney
              value={k.staff.cost.kind === "missing" ? t("noData") : x.pct(k.staff.pct)}
              maxPx={22}
              className={cn("text-right", k.staff.ok === false ? "text-rose-300" : k.staff.cost.kind === "missing" ? "text-[#9fb8a3]" : "text-[#f1f8ec]")}
            />
            <div className="mt-1 divide-y divide-[#2f4434]">
              <MoneyRow label={t("staff.threshold")} value={x.pct(k.staff.threshold)} />
              <MoneyRow label={t("staff.cost")} value={x.cell(k.staff.cost)} />
              <MoneyRow label={t("staff.budget")} value={x.money(k.staff.budget)} />
            </div>
            {k.staff.missingGroups.length > 0 && (
              <p className="mt-1 text-[12px] text-amber-200">{t("staff.missing", { groups: groupsText(k.staff.missingGroups) })}</p>
            )}
          </>
        )}
      </Card>

      {/* Đã thu và Dự thu */}
      <Card title={t("cash.title")}>
        {k.cash ? (
          <>
            <FitMoney value={x.money(k.cash.received)} maxPx={22} className="text-right text-[#f1f8ec]" />
            <p className="flex items-center justify-end gap-1.5 text-[12px] text-[#9fb8a3]">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: RADAR_COLOR.received }} />
              {t("cash.received")}
            </p>
            <div className="mt-1 divide-y divide-[#2f4434]">
              <MoneyRow label={t("cash.expected")} value={x.money(k.cash.expected)} dot={RADAR_COLOR.expected} />
              <MoneyRow label={t("cash.total")} value={x.money(k.cash.total)} strong />
            </div>
            <p className="mt-1 text-[12px] text-[#9fb8a3]">{t("cash.note")}</p>
          </>
        ) : (
          <BlockError onRetry={onRetry} retrying={retrying} />
        )}
      </Card>
    </section>
  );
}

// ---------- 3 biểu đồ ----------

function ChartCard({ title, legend, children }: { title: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn(RADAR_CARD, "min-w-0")}>
      <h3 className="text-[13px] font-semibold text-[#e6f2df]">{title}</h3>
      {legend && <div className="mt-1 flex flex-wrap gap-3 text-[12px] text-[#b9cdb9]">{legend}</div>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function LegendDot({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className={cn("h-2.5 w-2.5 rounded-sm", dashed && "h-0.5 w-4 rounded-none")} style={{ background: color }} />
      {label}
    </span>
  );
}

function Charts({ data, onRetry, retrying }: { data: RadarDashboard; onRetry: () => void; retrying: boolean }) {
  const t = useTranslations("components.ceo.radar.dash");
  const tc = useTranslations("components.ceo.radar.charts");
  const tt = useTranslations("components.ceo.radar.tier");
  const f = useRadarFormat();
  const x = useCellText();
  const c = data.charts;
  const monthsOf = (list: readonly string[]) => new Set(list.map((m) => m.slice(0, 4))).size > 1;
  const labelOf = (multiYear: boolean) => (ym: string) => {
    const month = Number(ym.slice(5, 7));
    return multiYear ? tc("monthYearShort", { month, yy: ym.slice(2, 4) }) : tc("monthShort", { month });
  };
  const revLabel = labelOf(monthsOf(c.revenueMonthly?.map((p) => p.month) ?? []));
  const cashLabel = labelOf(monthsOf(c.cashMonthly?.points.map((p) => p.month) ?? []));
  const income = c.cashMonthly ? c.cashMonthly.points.map((p) => ({ label: cashLabel(p.month), received: p.received, expected: p.expected })) : [];
  if (c.cashMonthly && c.cashMonthly.noDueExpected > 0) income.push({ label: tc("noDue"), received: 0, expected: c.cashMonthly.noDueExpected });
  const cash = data.kpis.cash;
  const collectedPct = cash && cash.total > 0 ? (cash.received / cash.total) * 100 : null;
  const empty = <p className="flex h-56 items-center justify-center text-center text-[13px] text-[#9fb8a3]">{t("charts.empty")}</p>;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-radar-charts>
      <ChartCard
        title={t("charts.revenue")}
        legend={
          <>
            <LegendDot color={RADAR_COLOR.received} label={t("charts.actual")} />
            <LegendDot color={RADAR_COLOR.accent} label={t("charts.target")} dashed />
          </>
        }
      >
        {c.revenueMonthly === null ? (
          <BlockError onRetry={onRetry} retrying={retrying} />
        ) : c.revenueMonthly.length === 0 ? (
          empty
        ) : (
          <div className="h-56">
            <RevenueTargetChart
              data={c.revenueMonthly.map((p) => ({ label: revLabel(p.month), actual: p.actual, target: p.target }))}
              actualLabel={t("charts.actual")}
              targetLabel={t("charts.target")}
              formatMoney={x.money}
              formatAxis={f.compact}
            />
          </div>
        )}
      </ChartCard>

      <ChartCard
        title={t("charts.tierMix")}
        legend={
          <>
            <LegendDot color="#3d5a44" label={t("charts.target")} />
            <LegendDot color={RADAR_COLOR.tier.A} label={t("charts.actual")} />
          </>
        }
      >
        {c.tierMix.some((p) => p.actual === null) ? (
          <BlockError onRetry={onRetry} retrying={retrying} />
        ) : (
          <div className="h-56">
            <TierMixChart
              data={c.tierMix.map((p) => ({ ...p, label: tt("name", { tier: p.tier }) }))}
              targetLabel={t("charts.target")}
              actualLabel={t("charts.actual")}
            />
          </div>
        )}
      </ChartCard>

      <ChartCard
        title={t("charts.cash")}
        legend={
          <>
            <LegendDot color={RADAR_COLOR.received} label={t("cash.received")} />
            <LegendDot color={RADAR_COLOR.expected} label={t("cash.expected")} />
          </>
        }
      >
        {c.cashMonthly === null || !cash ? (
          <BlockError onRetry={onRetry} retrying={retrying} />
        ) : income.length === 0 ? (
          empty
        ) : (
          <>
            <div
              role="img"
              aria-label={t("charts.collectedAria", { pct: x.pct(collectedPct) })}
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#2a3d2e]"
            >
              {collectedPct !== null && <span style={{ width: `${Math.min(collectedPct, 100)}%`, background: RADAR_COLOR.received }} />}
            </div>
            <p className="mt-1 text-right text-[12px] text-[#9fb8a3]">{t("charts.collected", { pct: x.pct(collectedPct) })}</p>
            <div className="mt-1 h-48">
              <IncomeChart
                data={income}
                receivedLabel={t("cash.received")}
                expectedLabel={t("cash.expected")}
                formatMoney={(v) => f.money(v)}
                formatAxis={f.compact}
              />
            </div>
          </>
        )}
      </ChartCard>
    </div>
  );
}

// ---------- Việc cần CEO xử lý ----------

function TodoBlock({ todo, period }: { todo: RadarTodo; period: string }) {
  const t = useTranslations("components.ceo.radar.dash.todo");
  const tKind = useTranslations("components.approvals.myApprovals");
  const approvalsHref = `${ceoTabHref("radar", period)}&approvals=open`;
  const alertsHref = ceoTabHref("ai", period);
  const linkCls = "inline-flex min-h-9 items-center text-[12px] font-medium text-[#c5f27a] hover:underline";
  const rowCls = "flex min-h-10 flex-wrap items-center justify-between gap-x-3 py-1.5 text-[13px]";
  return (
    <section aria-label={t("title")} className={cn(RADAR_CARD, "space-y-3")} data-radar-todo>
      <h3 className="text-[14px] font-semibold text-[#e6f2df]">{t("title")}</h3>
      {todo.empty ? (
        <p data-screen-state="empty" className="py-4 text-center text-[13px] text-[#9fb8a3]">
          {t("empty")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="flex items-center justify-between gap-2 text-[12px] font-medium text-[#b9cdb9]">
              <span>{t("approvals", { count: todo.approvals?.count ?? 0 })}</span>
              {todo.approvals && todo.approvals.count > 0 && (
                <Link href={approvalsHref} className={linkCls}>
                  {t("viewAll", { count: todo.approvals.count })}
                </Link>
              )}
            </p>
            {!todo.approvals ? (
              <p className="py-2 text-[13px] text-[#9fb8a3]">{t("noQueue")}</p>
            ) : todo.approvals.count === 0 ? (
              <p className="py-2 text-[13px] text-[#9fb8a3]">{t("none")}</p>
            ) : (
              <ul className="divide-y divide-[#2f4434]">
                {todo.approvals.items.map((a) => (
                  <li key={a.id} className={rowCls}>
                    <Link href={a.href ?? approvalsHref} className="min-w-0 flex-1 text-[#e6f2df] hover:underline">
                      {a.code && <span className="mr-1.5 font-mono text-[12px] text-[#9fb8a3]">{a.code}</span>}
                      {a.title}
                    </Link>
                    <span className="shrink-0 text-[12px] text-[#9fb8a3]">{tKind(`nhom.${a.kind}`)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-w-0">
            <p className="flex items-center justify-between gap-2 text-[12px] font-medium text-[#b9cdb9]">
              <span>{t("alerts", { count: todo.alerts?.count ?? 0 })}</span>
              {todo.alerts && todo.alerts.count > 0 && (
                <Link href={alertsHref} className={linkCls}>
                  {t("viewAll", { count: todo.alerts.count })}
                </Link>
              )}
            </p>
            {!todo.alerts ? (
              <p role="alert" className="py-2 text-[13px] text-rose-200">
                {t("alertsError")}
              </p>
            ) : todo.alerts.count === 0 ? (
              <p className="py-2 text-[13px] text-[#9fb8a3]">{t("none")}</p>
            ) : (
              <ul className="divide-y divide-[#2f4434]">
                {todo.alerts.items.map((a) => (
                  <li key={a.key} className={rowCls}>
                    <Link href={a.href} className="min-w-0 flex-1 text-[#e6f2df] hover:underline">
                      {a.title}
                    </Link>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        a.severity === "HIGH" ? "bg-rose-500/15 text-rose-200" : a.severity === "MEDIUM" ? "bg-amber-400/15 text-amber-200" : "bg-[#2a3d2e] text-[#b9cdb9]",
                      )}
                    >
                      {t(`severity.${a.severity}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- Màn ----------

export function RadarScreen({ initial, todo, userId }: { initial: RadarDashboard; todo: RadarTodo; userId: string }) {
  const t = useTranslations("components.ceo.radar");
  const tp = useTranslations("components.ceo.plan.scenario");
  const periodLabel = usePeriodLabel();
  const [data, setData] = useState(initial);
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
      setData(body.data);
      setState("idle");
    } catch {
      if (id === reqId.current) setState("error");
    }
  }, [period]);

  const scenarioName = tp("label", { no: PLAN_SCENARIO_NO[data.scenario.kind], name: tp(`kind.${data.scenario.kind}`) });
  return (
    <section data-screen="ceo-radar" className="space-y-5 overflow-hidden rounded-2xl bg-[#16231a] p-4 text-[#e6f2df] sm:p-6">
      <RadarHeader year={data.year} userId={userId} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <p className="flex min-w-0 flex-wrap items-center gap-2 text-[#9fb8a3]">
          <span data-radar-scenario={data.scenario.kind} className="rounded-full bg-[#c5f27a]/15 px-2 py-0.5 font-medium text-[#c5f27a]">
            {t("dash.scenario", { scenario: scenarioName })}
          </span>
          <span>{t("dash.period", { label: periodLabel(data.period) })}</span>
          {data.scenario.version === 0 && <span>· {t("dash.scenarioDefault")}</span>}
        </p>
        <Link href={ceoTabHref("goals", periodParam)} data-radar-plan-link className="inline-flex min-h-9 items-center gap-1 font-medium text-[#c5f27a] hover:underline">
          {t("dash.planLink")}
          <ArrowRight size={14} aria-hidden />
        </Link>
      </div>

      {state === "loading" && <RadarBodySkeleton label={t("loading")} />}
      {state === "error" && (
        <div role="alert" data-screen-state="error" className={`${RADAR_CARD} flex flex-col items-center gap-3 py-8 text-center`}>
          <p className="text-[14px] text-[#f1f8ec]">{t("loadError")}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#c5f27a] px-4 text-[13px] font-semibold text-[#14210f] hover:bg-[#d4f797]"
          >
            <RefreshCw size={15} aria-hidden />
            {t("retry")}
          </button>
        </div>
      )}
      {state === "idle" && (
        <>
          <KpiCards data={data} onRetry={() => void load()} retrying={false} />
          <Charts data={data} onRetry={() => void load()} retrying={false} />
        </>
      )}
      <TodoBlock todo={todo} period={periodParam} />
    </section>
  );
}
