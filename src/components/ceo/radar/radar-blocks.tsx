"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ceoTabHref } from "@/lib/ceo/goal-business-model";
import { CEO_APPROVALS_ANCHOR } from "@/components/ceo/ceo-approvals-box";
import { RADAR_TIERS } from "@/lib/ceo/radar-model";
import type { RadarDashboard } from "@/lib/ceo/radar-dashboard-model";
import type { RadarTodo } from "@/lib/ceo/radar-todo-model";
import { useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { barRatio, radarRiskRows, sharePct } from "@/components/ceo/radar/radar-tab2-model";
import { cn } from "@/lib/utils";

// 4 thẻ của 2 hàng .grid Tab 2 «CEO Radar» theo mockup (OGS-363): [Doanh thu so với mục tiêu | Client mix theo Tier] và [Tiến độ thu tiền |
// Việc cần CEO xử lý]. Số = đúng số RadarDashboard / RadarTodo của OGS-339 (không tính lại). Tiền đủ chữ số kèm ₫, số canh phải
// tabular-nums; biểu đồ không có trục số — rê chuột lên cột hiện số đủ (như Tab 3). Thiếu nguồn → «Chưa có dữ liệu», không ghi 0.

/** Màu cột đôi theo mockup Tab 2. */
export const RADAR_BAR = { target: "#bcd0b6", actual: "#39775a" } as const;
/** Màu thanh .track: Đã thu xanh (CSS chung --green), Dự thu vàng (--gold). */
const TRACK = { received: "#3b795e", expected: "#c88c40" } as const;

export function RadarCard({ title, sub, aside, children, attrs }: { title: string; sub?: ReactNode; aside?: ReactNode; children: ReactNode; attrs?: Record<string, string> }) {
  return (
    <section className="cp-card" aria-label={title} {...attrs}>
      <div className="cp-card-head">
        <div className="min-w-0">
          <h3>{title}</h3>
          {sub && <p className="cp-sub">{sub}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function RadarBlockNote({ text, error }: { text: string; error?: boolean }) {
  return (
    <p role={error ? "alert" : undefined} data-screen-state={error ? "error" : "empty"} className={cn("py-6 text-center text-[13px]", error ? "text-[#a84839]" : "text-[#667a70]")}>
      {text}
    </p>
  );
}

function useMonthLabel() {
  const tc = useTranslations("components.ceo.radar.charts");
  return (months: readonly string[]) => {
    const multiYear = new Set(months.map((m) => m.slice(0, 4))).size > 1;
    return (ym: string) => {
      const month = Number(ym.slice(5, 7));
      return multiYear ? tc("monthYearShort", { month, yy: ym.slice(2, 4) }) : tc("monthShort", { month });
    };
  };
}

// ---------- Doanh thu so với mục tiêu ----------

export function RadarRevenueCard({ data }: { data: RadarDashboard }) {
  const t = useTranslations("components.ceo.radar.tab2.revenueChart");
  const t2 = useTranslations("components.ceo.radar.tab2");
  const f = useRadarFormat();
  const monthLabel = useMonthLabel();
  const points = data.charts.revenueMonthly;
  let body: ReactNode;
  if (points === null) body = <RadarBlockNote text={t2("readError")} error />;
  else if (points.length === 0) body = <RadarBlockNote text={t("empty")} />;
  else {
    const label = monthLabel(points.map((p) => p.month));
    const max = Math.max(0, ...points.map((p) => Math.max(p.target ?? 0, p.actual ?? 0)));
    const money = (v: number | null, empty: string) => (v === null || !(v > 0) ? empty : f.money(v));
    const fullMonth = (ym: string) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
    body = (
      <>
        <div className="cp-chart" aria-hidden>
          {[0, 25, 50, 75, 100].map((y) => (
            <i key={y} className="cp-chart-grid" style={{ bottom: `${y}%` }} />
          ))}
          <div className="cp-chart-cols">
            {points.map((p) => (
              <div
                key={p.month}
                className="cp-chart-col"
                title={t("colTitle", { month: fullMonth(p.month), target: money(p.target, t2("noData")), actual: money(p.actual, t("noActual")) })}
                data-radar-month={p.month}
              >
                {(
                  [
                    [p.target, RADAR_BAR.target],
                    [p.actual, RADAR_BAR.actual],
                  ] as const
                ).map(([v, color], i) => {
                  const r = barRatio(v, max);
                  return <i key={i} style={{ height: r > 0 ? `max(2px, ${r * 100}%)` : 0, background: color }} />;
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="cp-chart-ticks" aria-hidden>
          {points.map((p) => (
            <span key={p.month}>{label(p.month)}</span>
          ))}
        </div>
        <div className="cp-legend" aria-hidden>
          <span style={{ "--c": RADAR_BAR.target } as CSSProperties}>{t("target")}</span>
          <span style={{ "--c": RADAR_BAR.actual } as CSSProperties}>{t("actual")}</span>
        </div>
        {/* Số đủ chữ số cho trình đọc màn hình (biểu đồ chỉ là hình). */}
        <table className="sr-only">
          <caption>{t("title")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("month")}</th>
              <th scope="col">{t("target")}</th>
              <th scope="col">{t("actual")}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.month}>
                <th scope="row">{fullMonth(p.month)}</th>
                <td>{money(p.target, t2("noData"))}</td>
                <td>{money(p.actual, t("noActual"))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }
  return (
    <RadarCard title={t("title")} sub={t("sub")} attrs={{ "data-radar-revenue-chart": "" }}>
      {body}
    </RadarCard>
  );
}

// ---------- Client mix theo Tier ----------

export function RadarTierCard({ data }: { data: RadarDashboard }) {
  const t = useTranslations("components.ceo.radar.tab2.tiers");
  const t2 = useTranslations("components.ceo.radar.tab2");
  const tt = useTranslations("components.ceo.radar.tier");
  const f = useRadarFormat();
  const c = data.kpis.clients;
  return (
    <RadarCard title={t("title")} sub={t("sub")} attrs={{ "data-radar-tiers": "" }}>
      {c.actual === null ? (
        <RadarBlockNote text={t2("readError")} error />
      ) : (
        <>
          <ul>
            {RADAR_TIERS.map((tier) => {
              const count = c.actual![tier];
              const share = sharePct(count, c.actualTotal);
              return (
                <li key={tier} className="cp-tier" data-radar-tier={tier}>
                  <span className="cp-tiermark" aria-hidden>
                    {tier}
                  </span>
                  <div className="min-w-0">
                    <b>{tt("name", { tier })}</b>
                    <small>{t("row", { count: f.num(count), target: f.num(c.target[tier]) })}</small>
                  </div>
                  <span className="cp-ratio">{share === null ? "—" : f.pct(share)}</span>
                </li>
              );
            })}
          </ul>
          <p className="cp-note mt-1 text-right tabular-nums">{t("total", { actual: f.num(c.actualTotal), target: f.num(c.targetTotal) })}</p>
        </>
      )}
    </RadarCard>
  );
}

// ---------- Tiến độ thu tiền ----------

function BarRow({ label, value, pct, color, id }: { label: string; value: string; pct: number | null; color: string; id: string }) {
  return (
    <div className="cp-barrow" data-radar-bar={id}>
      <div className="cp-barhead">
        <span>{label}</span>
        <b>{value}</b>
      </div>
      <div className="cp-track" aria-hidden>
        {pct !== null && <i style={{ width: `${Math.min(100, Math.max(0, pct))}%`, "--color": color } as CSSProperties} />}
      </div>
    </div>
  );
}

export function RadarCollectionCard({ data }: { data: RadarDashboard }) {
  const t = useTranslations("components.ceo.radar.tab2.collection");
  const t2 = useTranslations("components.ceo.radar.tab2");
  const f = useRadarFormat();
  const cash = data.kpis.cash;
  const collected = cash ? sharePct(cash.received, cash.total) : null;
  return (
    <RadarCard title={t("title")} sub={t("sub")} attrs={{ "data-radar-collection": "" }}>
      {cash === null ? (
        <RadarBlockNote text={t2("readError")} error />
      ) : (
        <>
          <BarRow id="received" label={t("received")} value={f.money(cash.received)} pct={collected} color={TRACK.received} />
          <BarRow id="expected" label={t("expected")} value={f.money(cash.expected)} pct={sharePct(cash.expected, cash.total)} color={TRACK.expected} />
          <p className="cp-note text-right tabular-nums">
            {t("total", { total: f.money(cash.total), pct: collected === null ? "—" : f.pct(collected) })}
          </p>
        </>
      )}
    </RadarCard>
  );
}

// ---------- Việc cần CEO xử lý ----------

export function RadarRiskCard({ todo, period }: { todo: RadarTodo; period: string }) {
  const t = useTranslations("components.ceo.radar.tab2.risk");
  const tTodo = useTranslations("components.ceo.radar.dash.todo");
  const tKind = useTranslations("components.approvals.myApprovals");
  // Hộp «Chờ CEO duyệt» nằm cuối trang (page.tsx): mở sẵn + cuộn tới neo của hộp.
  const approvalsHref = `${ceoTabHref("radar", period)}&approvals=open#${CEO_APPROVALS_ANCHOR}`;
  const alertsHref = ceoTabHref("ai", period);
  const rows = radarRiskRows(todo);
  const links = (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {todo.approvals && todo.approvals.count > 0 && (
        <Link href={approvalsHref} className="cp-link">
          {t("allApprovals", { count: todo.approvals.count })}
        </Link>
      )}
      {todo.alerts && todo.alerts.count > 0 && (
        <Link href={alertsHref} className="cp-link">
          {t("allAlerts", { count: todo.alerts.count })}
        </Link>
      )}
    </div>
  );
  return (
    <RadarCard title={t("title")} sub={t("sub")} attrs={{ "data-radar-todo": "" }}>
      {todo.empty ? (
        <RadarBlockNote text={tTodo("empty")} />
      ) : (
        <>
          {rows.length > 0 && (
            <ul>
              {rows.map((r) => (
                <li key={r.key} className="cp-risk" data-radar-risk={r.danger ? "danger" : "watch"}>
                  <span className={cn("cp-dot", r.danger && "cp-danger")} aria-hidden />
                  <div className="min-w-0">
                    <b>
                      {r.source === "approval" && r.item.code && <span className="mr-1.5 font-mono text-[12px] font-normal text-[#667a70]">{r.item.code}</span>}
                      {r.item.title}
                    </b>
                    <small>
                      {r.source === "approval" ? t("approval", { kind: tKind(`nhom.${r.item.kind}`) }) : t("alert", { severity: tTodo(`severity.${r.item.severity}`) })}
                    </small>
                  </div>
                  <Link href={r.source === "approval" ? (r.item.href ?? approvalsHref) : r.item.href} className="cp-btn">
                    {t("view")}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {/* Nguồn chưa có / lỗi: báo riêng, các dòng còn lại vẫn hiện. */}
          {!todo.approvals && <p className="cp-note py-2">{tTodo("noQueue")}</p>}
          {!todo.alerts && (
            <p role="alert" className="py-2 text-[13px] text-[#a84839]">
              {tTodo("alertsError")}
            </p>
          )}
          {rows.length === 0 && todo.approvals && todo.alerts && <RadarBlockNote text={tTodo("empty")} />}
          <div className="mt-2">{links}</div>
        </>
      )}
    </RadarCard>
  );
}
