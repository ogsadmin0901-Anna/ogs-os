"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  CEO_DELIVERY_COLORS,
  CEO_NONE,
  bottleneckWidths,
  ceoLinkHref,
  deliveryChartRows,
  openInTasksHref,
  type CeoDeliveryRow,
  type CeoDim,
  type CeoLinkFilter,
  type CeoMetric,
  type CeoTasksData,
} from "@/lib/ceo/ceo-tasks-model";
import type { DeliveryPoint, DeliverySegment } from "@/components/ceo/ceo-tasks-chart";
import { KeepTogether } from "@/components/os/keep-together";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";

// Tab 5 «Hiệu suất công việc» (OGS-342) — phần số theo mockup Anna 28/12 (lớp `dp-*` trong khung `.ceo-dp`): banner → 4 thẻ KPI → Delivery
// (cột chồng, PIC / Khách / Dự án) + Điểm nghẽn → bảng Hiệu suất theo PIC (+ Nguồn dữ liệu) → Mở chi tiết tại Công việc → Việc của Agent.
// Tab không chép bảng việc: mỗi số là link mở trang Công việc (/calendar?view=tasks + tham số CEO — ceoLinkHref) ra đúng danh sách tạo nên
// số đó (trang Công việc lọc bằng CÙNG hàm matchesCeoLink).

const DeliveryChart = dynamic(() => import("@/components/ceo/ceo-tasks-chart").then((m) => m.DeliveryChart), { ssr: false });

const DIMS: readonly CeoDim[] = ["pic", "client", "project"];
const SEGMENTS: readonly DeliverySegment[] = ["ontime", "late", "overdue"];
/** Màu 3 thanh Điểm nghẽn — đúng mockup. */
const BOTTLENECK = [
  { metric: "review", color: "#c7a05b" },
  { metric: "blocked", color: "#b65a4a" },
  { metric: "next7", color: "#3b795e" },
] as const;
/** Cột số của bảng Hiệu suất theo PIC. */
const TABLE_COLS = ["due", "ontime", "late", "overdue", "next7"] as const;

export function CeoTasksView({ data }: { data: CeoTasksData }) {
  const t = useTranslations("components.ceo.ceoTasks");
  const format = useFormatter();
  const router = useRouter();
  const [dim, setDim] = useState<CeoDim>("pic");
  const [showSource, setShowSource] = useState(false);
  const { kpis, rows } = data.summary;
  const range = data.range;

  const pct = (v: number | null) => (v === null ? t("kpi.none") : t("pct", { pct: format.number(v, { maximumFractionDigits: 1 }) }));
  const href = (metric: CeoMetric, by?: { dim: CeoDim; key: string }) => {
    const filter: CeoLinkFilter = { metric, range, pic: null, client: null, project: null };
    if (by) filter[by.dim] = by.key;
    return ceoLinkHref(filter);
  };
  const nameOf = (d: CeoDim, row: CeoDeliveryRow) => row.name ?? (row.key === CEO_NONE ? t(`names.${d}`) : t("names.unknown"));
  const legend: Record<DeliverySegment, string> = { ontime: t("delivery.legend.ontime"), late: t("delivery.legend.late"), overdue: t("delivery.legend.overdue") };

  const chart = deliveryChartRows(rows[dim]);
  const points: DeliveryPoint[] = chart.rows.map((r) => ({ key: r.key, label: nameOf(dim, r), ontime: r.ontime, late: r.late, overdue: r.overdue }));
  const widths = bottleneckWidths(BOTTLENECK.map((b) => kpis[b.metric]));
  const people = rows.pic;

  return (
    <div data-ceo-tasks-body>
      <div className="dp-banner" data-ceo-tasks-banner>
        <div className="min-w-0">
          <div className="dp-eyebrow">{t("banner.eyebrow")}</div>
          <h2 data-ceo-tasks-ontime={kpis.onTimePct ?? ""}>
            {kpis.onTimePct === null ? t("banner.none") : t("banner.title", { pct: format.number(kpis.onTimePct, { maximumFractionDigits: 1 }) })}
          </h2>
          <p>{t("banner.desc")}</p>
        </div>
        <div className="dp-signal" aria-hidden>
          <div className="dp-sweep" />
          <i />
          <i />
          <strong>OGS</strong>
        </div>
      </div>

      <KpiFitGroup className="dp-kpis" data-ceo-tasks-kpis>
        <Kpi href={href("due")} label={t("kpi.due")} value={String(kpis.due)} hint={t("kpi.dueHint")} metric="due" />
        <Kpi
          href={href("done")}
          label={t("kpi.done")}
          value={String(kpis.done)}
          hint={kpis.donePct === null ? t("kpi.doneHintNone") : t("kpi.doneHint", { pct: format.number(kpis.donePct, { maximumFractionDigits: 1 }) })}
          progress={kpis.donePct}
          metric="done"
        />
        <Kpi
          href={href("ontime")}
          label={t("kpi.onTime")}
          value={pct(kpis.onTimePct)}
          hint={t("kpi.onTimeHint", { done: kpis.ontime, total: kpis.done })}
          progress={kpis.onTimePct}
          metric="ontime"
        />
        <Kpi href={href("overdue")} label={t("kpi.overdue")} value={String(kpis.overdue)} hint={t("kpi.overdueHint")} bad={kpis.overdue > 0} metric="overdue" />
      </KpiFitGroup>

      <div className="dp-grid">
        <section className="dp-card" data-ceo-tasks-delivery={dim}>
          <div className="dp-card-head" style={{ marginBottom: 0 }}>
            <div className="min-w-0">
              <h3>{t(`delivery.title.${dim}`)}</h3>
              <p className="dp-sub">{t("delivery.sub")}</p>
            </div>
            <div className="dp-seg" role="group" aria-label={t("delivery.dimsAria")}>
              {DIMS.map((d) => (
                <button key={d} type="button" aria-pressed={dim === d} onClick={() => setDim(d)} data-ceo-tasks-dim={d}>
                  {t(`delivery.dims.${d}`)}
                </button>
              ))}
            </div>
          </div>
          {points.length === 0 ? (
            <p className="dp-empty" data-ceo-tasks-empty>
              {t("empty")}
            </p>
          ) : (
            <>
              <div className="dp-chart-box" role="img" aria-label={t("delivery.chartAria", { dim: t(`delivery.dims.${dim}`) })}>
                <DeliveryChart data={points} labels={legend} onPick={(p, seg) => router.push(href(seg, { dim, key: p.key }))} />
              </div>
              {chart.more > 0 && <p className="dp-note">{t("delivery.more", { count: chart.more })}</p>}
            </>
          )}
          <div className="dp-legend">
            {SEGMENTS.map((seg) => (
              <span key={seg} style={{ ["--c" as string]: CEO_DELIVERY_COLORS[seg] }}>
                {legend[seg]}
              </span>
            ))}
          </div>
          {points.length > 0 && <p className="dp-note">{t("delivery.hint")}</p>}
        </section>

        <section className="dp-card" data-ceo-tasks-bottleneck>
          <h3>{t("bottleneck.title")}</h3>
          <p className="dp-sub">{t("bottleneck.sub")}</p>
          {BOTTLENECK.map((b, i) => (
            <Link key={b.metric} href={href(b.metric)} className="dp-barrow-link" data-ceo-tasks-bottleneck-row={b.metric}>
              <div className="dp-barrow">
                <div className="dp-barhead">
                  <span>{t(`bottleneck.${b.metric}`)}</span>
                  <b>{kpis[b.metric]}</b>
                </div>
                <div className="dp-track">
                  <i style={{ width: `${widths[i]}%`, ["--color" as string]: b.color }} />
                </div>
              </div>
            </Link>
          ))}
          <p className="dp-source">{t("bottleneck.source")}</p>
        </section>
      </div>

      <section className="dp-card" data-ceo-tasks-table>
        <div className="dp-card-head">
          <div className="min-w-0">
            <h3>{t("table.title")}</h3>
            <p className="dp-sub" style={{ margin: "2px 0" }}>
              {t("table.sub")}
            </p>
          </div>
          <button type="button" className="dp-btn" aria-expanded={showSource} aria-controls="ceo-tasks-source" onClick={() => setShowSource((v) => !v)}>
            {t("table.source")}
          </button>
        </div>
        {showSource && (
          <div className="dp-source" id="ceo-tasks-source" data-ceo-tasks-source>
            <dl>
              {(["due", "done", "ontime", "late", "onTime", "overdue", "blocked", "review", "next7", "pic", "scope"] as const).map((k) => (
                <div key={k} className="contents">
                  <dt>{t(`sourceDefs.${k}.term`)}</dt>
                  <dd>{t(`sourceDefs.${k}.def`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {people.length === 0 ? (
          <p className="dp-empty" data-ceo-tasks-empty>
            {t("empty")}
          </p>
        ) : (
          <div className="dp-table-wrap">
            <table className="dp-table">
              <thead>
                <tr>
                  <th scope="col">{t("table.cols.pic")}</th>
                  {TABLE_COLS.map((c) => (
                    <th key={c} scope="col">
                      {t(`table.cols.${c}`)}
                    </th>
                  ))}
                  <th scope="col">{t("table.cols.onTimePct")}</th>
                </tr>
              </thead>
              <tbody>
                {people.map((r) => {
                  const name = nameOf("pic", r);
                  return (
                    <tr key={r.key} data-ceo-tasks-pic={r.key}>
                      <td>{name}</td>
                      {TABLE_COLS.map((c) => (
                        <td key={c} className={c === "overdue" && r.overdue > 0 ? "dp-bad" : undefined}>
                          {r[c] > 0 ? (
                            <Link
                              href={href(c, { dim: "pic", key: r.key })}
                              className="dp-num"
                              aria-label={t("table.cellAria", { name, col: t(`table.cols.${c}`), count: r[c] })}
                            >
                              {r[c]}
                            </Link>
                          ) : (
                            0
                          )}
                        </td>
                      ))}
                      <td>{pct(r.onTimePct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data.capped && <p className="dp-note">{t("capped")}</p>}
      </section>

      <div style={{ marginTop: 15 }}>
        <Link href={href("due")} className="dp-btn" data-ceo-tasks-open-detail>
          <ExternalLink size={14} aria-hidden />
          {t("openDetail")}
        </Link>
      </div>

      <section className="dp-card dp-agents" data-ceo-tasks-agents>
        <div className="dp-card-head">
          <div className="min-w-0">
            <h3>{t("agent.title")}</h3>
            <p className="dp-sub" style={{ margin: "2px 0" }}>
              {t("agent.sub")}
            </p>
          </div>
          <Link href={openInTasksHref("agent")} className="dp-btn">
            <ExternalLink size={14} aria-hidden />
            {t("agent.open")}
          </Link>
        </div>
        <KpiFitGroup className="dp-kpis">
          <AgentKpi label={t("agent.dangLam")} value={data.agentCards.doing} />
          <AgentKpi label={t("agent.choKiem")} value={data.agentCards.checking} />
          <AgentKpi label={t("agent.choDuyetCode")} value={data.agentCards.codeReview} />
          <AgentKpi label={t("agent.phatHanhTuanNay")} value={data.agentCards.releasedThisWeek} />
        </KpiFitGroup>
      </section>
    </div>
  );
}

function Kpi({
  href,
  label,
  value,
  hint,
  progress,
  bad,
  metric,
}: {
  href: string;
  label: string;
  value: string;
  hint: string;
  progress?: number | null;
  bad?: boolean;
  metric: CeoMetric;
}) {
  const t = useTranslations("components.ceo.ceoTasks");
  return (
    <Link href={href} className="dp-kpi" aria-label={t("kpi.openAria", { label, value })} data-ceo-tasks-kpi={metric}>
      <div className="dp-label">{label}</div>
      <div className={bad ? "dp-value dp-bad" : "dp-value"} data-kpi-fit="">
        {value}
      </div>
      <small>
        <KeepTogether>{hint}</KeepTogether>
      </small>
      {progress !== undefined && (
        <div className="dp-progress" aria-hidden>
          <b style={{ width: `${Math.min(100, Math.max(0, progress ?? 0))}%` }} />
        </div>
      )}
    </Link>
  );
}

function AgentKpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="dp-kpi">
      <div className="dp-label">{label}</div>
      <div className="dp-value" data-kpi-fit="">
        {value}
      </div>
    </div>
  );
}
