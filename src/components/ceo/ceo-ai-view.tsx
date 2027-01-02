"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { THROUGHPUT_COLORS, type CeoAgentStatus, type CeoAgentsView, type CeoRiskRow, type ThroughputSeries } from "@/lib/ceo/ceo-ai-model";
import type { ThroughputPoint } from "@/components/ceo/ceo-ai-chart";
import { KeepTogether } from "@/components/os/keep-together";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";

// Tab 7 «Quản trị bằng AI» (OGS-344) — phần số theo mockup Anna 28/12 (lớp `dp-*` trong khung `.ceo-dp.ceo-ai7`): banner → 4 thẻ KPI →
// Agent throughput (cột đôi Thành công / Lỗi theo bot) + Risk alerts (tối đa 5, mức cao nhất) → bảng Agent registry (+ Nguồn dữ liệu).
// CHỈ XEM: không có nút duyệt, xoá hay phát hành nào (AC5) — nút «Xem» chỉ mở bản ghi gốc. Chưa có nguồn → «Chưa có dữ liệu», không hiện 0.

const ThroughputChart = dynamic(() => import("@/components/ceo/ceo-ai-chart").then((m) => m.ThroughputChart), { ssr: false });

const SERIES: readonly ThroughputSeries[] = ["success", "failed"];
const STATUS_PILL: Record<CeoAgentStatus, string> = { active: "dp-pill", idle: "dp-pill dp-gray", error: "dp-pill dp-red" };
const SOURCE_DEFS = ["agent", "status", "runs", "rate", "review", "cost", "roi", "risk"] as const;

export function CeoAiView({ data, risks, alertsAnchor }: { data: CeoAgentsView; risks: CeoRiskRow[] | null; alertsAnchor: string }) {
  const t = useTranslations("components.ceo.aiTab");
  const format = useFormatter();
  const [showSource, setShowSource] = useState(false);
  const { kpis, rows } = data;
  const none = t("none");
  const usd = (v: number | null) => (v === null ? none : format.number(v, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const rate = kpis.successRate === null ? null : format.number(kpis.successRate, { maximumFractionDigits: 1 });
  const labels: Record<ThroughputSeries, string> = { success: t("chart.success"), failed: t("chart.failed") };
  const points: ThroughputPoint[] = data.chart.map((c) => ({ key: c.id, label: c.name, success: c.success, failed: c.failed }));
  const needReview = kpis.error > 0 || kpis.review > 0;

  return (
    <div data-ceo-ai-body>
      <div className="dp-banner" data-ceo-ai-banner>
        <div className="min-w-0">
          <div className="dp-eyebrow">{t("banner.eyebrow")}</div>
          <h2>{needReview ? t("banner.title", { error: kpis.error, review: kpis.review }) : t("banner.calm")}</h2>
          <p>{t("banner.desc")}</p>
        </div>
        <div className="dp-signal" aria-hidden>
          <div className="dp-sweep" />
          <i />
          <i />
          <strong>OGS</strong>
        </div>
      </div>

      <KpiFitGroup className="dp-kpis" data-ceo-ai-kpis>
        <div className="dp-kpi" data-ceo-ai-kpi="agents">
          <div className="dp-label">{t("kpi.agents")}</div>
          <div className="dp-value" data-kpi-fit="">{kpis.total}</div>
          <small>
            <KeepTogether>{t("kpi.agentsHint", { active: kpis.active, idle: kpis.idle, error: kpis.error })}</KeepTogether>
          </small>
        </div>
        <div className="dp-kpi" data-ceo-ai-kpi="success" data-ceo-ai-rate={kpis.successRate ?? ""}>
          <div className="dp-label">{t("kpi.success")}</div>
          <div className="dp-value" data-kpi-fit="">{kpis.success}</div>
          <small>
            <KeepTogether>{rate === null ? t("kpi.rateNone") : t("kpi.rate", { pct: rate })}</KeepTogether>
          </small>
          <div className="dp-progress" aria-hidden>
            <b style={{ width: `${Math.min(100, Math.max(0, kpis.successRate ?? 0))}%` }} />
          </div>
        </div>
        <div className="dp-kpi" data-ceo-ai-kpi="failed">
          <div className="dp-label">{t("kpi.failed")}</div>
          <div className={kpis.failed > 0 ? "dp-value dp-bad" : "dp-value"} data-kpi-fit="">{kpis.failed}</div>
          <small>{t("kpi.failedHint")}</small>
        </div>
        <div className="dp-kpi" data-ceo-ai-kpi="review">
          <div className="dp-label">{t("kpi.review")}</div>
          <div className={kpis.review > 0 ? "dp-value dp-warning" : "dp-value"} data-kpi-fit="">{kpis.review}</div>
          <small>{t("kpi.reviewHint")}</small>
        </div>
      </KpiFitGroup>

      <div className="dp-grid">
        <section className="dp-card" data-ceo-ai-throughput>
          <h3>{t("chart.title")}</h3>
          <p className="dp-sub">{t("chart.sub")}</p>
          {points.length === 0 ? (
            <p className="dp-empty" data-ceo-ai-empty>
              {t("chart.empty")}
            </p>
          ) : (
            <div className="dp-chart-box" role="img" aria-label={t("chart.aria")}>
              <ThroughputChart data={points} labels={labels} />
            </div>
          )}
          <div className="dp-legend">
            {SERIES.map((s) => (
              <span key={s} style={{ ["--c" as string]: THROUGHPUT_COLORS[s] }}>
                {labels[s]}
              </span>
            ))}
          </div>
        </section>

        <section className="dp-card" data-ceo-ai-risks={risks?.length ?? "error"}>
          <h3>{t("risk.title")}</h3>
          <p className="dp-sub">{t("risk.sub")}</p>
          {risks === null ? (
            <p className="dp-empty" role="alert">
              {t("risk.error")}
            </p>
          ) : risks.length === 0 ? (
            <p className="dp-empty">{t("risk.empty")}</p>
          ) : (
            <ul className="dp-risk-list">
              {risks.map((r) => {
                const high = r.severity === "HIGH";
                return (
                  <li key={r.key} className="dp-risk" data-ceo-ai-risk={r.key} data-ceo-ai-risk-severity={r.severity}>
                    <span className={high ? "dp-dot dp-danger" : "dp-dot"} aria-hidden />
                    <div className="dp-risk-body">
                      <span className={high ? "dp-risk-level dp-danger" : "dp-risk-level"}>{t("risk.level", { level: t(`risk.severity.${r.severity}`) })}</span>
                      <b>{r.title}</b>
                      <small>{r.evidence}</small>
                      <small className="dp-risk-action">{t("risk.action", { action: r.action })}</small>
                    </div>
                    <Link href={r.href} className="dp-btn" aria-label={t("risk.openAria", { title: r.title })}>
                      {t("risk.open")}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <a href={alertsAnchor} className="dp-more" data-ceo-ai-all-alerts>
            {t("risk.all")}
          </a>
        </section>
      </div>

      <section className="dp-card" data-ceo-ai-registry>
        <div className="dp-card-head">
          <div className="min-w-0">
            <h3>{t("table.title")}</h3>
            <p className="dp-sub" style={{ margin: "2px 0" }}>
              {t("table.sub")}
            </p>
          </div>
          <button type="button" className="dp-btn" aria-expanded={showSource} aria-controls="ceo-ai-source" onClick={() => setShowSource((v) => !v)}>
            {t("table.source")}
          </button>
        </div>
        {showSource && (
          <div className="dp-source" id="ceo-ai-source" data-ceo-ai-source>
            <dl>
              {SOURCE_DEFS.map((k) => (
                <div key={k} className="contents">
                  <dt>{t(`sourceDefs.${k}.term`)}</dt>
                  <dd>{t(`sourceDefs.${k}.def`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {rows.length === 0 ? (
          <p className="dp-empty" data-ceo-ai-empty>
            {t("table.empty")}
          </p>
        ) : (
          <div className="dp-table-wrap">
            <table className="dp-table">
              <thead>
                <tr>
                  <th scope="col">{t("table.cols.agent")}</th>
                  <th scope="col">{t("table.cols.status")}</th>
                  <th scope="col">{t("table.cols.success")}</th>
                  <th scope="col">{t("table.cols.failed")}</th>
                  <th scope="col">{t("table.cols.review")}</th>
                  <th scope="col">{t("table.cols.roi")}</th>
                  <th scope="col">{t("table.cols.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-ceo-ai-agent={r.id} data-ceo-ai-status={r.status}>
                    <td>{r.name}</td>
                    <td>
                      <span className={STATUS_PILL[r.status]}>{t(`status.${r.status}`)}</span>
                    </td>
                    <td>{r.success}</td>
                    <td className={r.failed > 0 ? "dp-bad" : undefined}>{r.failed}</td>
                    <td>{r.review}</td>
                    <td className="dp-muted">{none}</td>
                    <td className={r.costUsd === null ? "dp-muted" : undefined}>{usd(r.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="dp-note" data-ceo-ai-cost-note>
          {kpis.missingCost > 0 ? t("table.costNoteMissing", { count: kpis.missingCost }) : t("table.costNote")}
        </p>
      </section>
    </div>
  );
}
