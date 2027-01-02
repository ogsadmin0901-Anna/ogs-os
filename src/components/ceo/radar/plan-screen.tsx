"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  RADAR_SCENARIO_KINDS,
  RADAR_TIERS,
  radarPeriodQuery,
  ratioPct,
  type RadarScenarioInputs,
  type RadarScenarioKind,
  type RadarScenarioResult,
} from "@/lib/ceo/radar-model";
import {
  PLAN_DEFAULT_SCENARIO,
  PLAN_SCENARIO_NO,
  buildPlanPnl,
  planScenarioResult,
  scenarioDirty,
  type PlanScenario,
  type PlanView,
} from "@/lib/ceo/radar-plan-model";
import { newRequestId } from "@/lib/finance/request-id";
import { RadarEmptyTextContext, useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { PlanBanner, PlanDetails, PlanEditing, PlanKpi } from "@/components/ceo/radar/plan-ui";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { usePeriodLabel } from "@/components/ceo/radar/radar-view";
import { PlanCommissionBlock, PlanHeadcountBlock, PlanRevenueBlock } from "@/components/ceo/radar/plan-blocks";
import { PlanPnlTable } from "@/components/ceo/radar/plan-pnl";
import { PlanCashflowTable } from "@/components/ceo/radar/plan-cashflow";
import { RadarSettingsPanel } from "@/components/ceo/radar/radar-settings";
import { cn } from "@/lib/utils";

// Tab 1 «Mục tiêu kinh doanh» của CEO Command Center (OGS-338). Số lần đầu do máy chủ nạp (ceo-plan-tab.tsx) theo kỳ của bộ chọn kỳ chung;
// Thử lại / Tải lại → GET /api/v1/ceo/radar/plan?ky=… (chỉ CEO V6.3).
//  - Mô phỏng 01–03 = 3 kịch bản Base / Conservative / Growth của năm đang chọn. Bấm 1 kịch bản = áp dụng: thanh kéo ở A–C chỉnh kịch
//    bản đó, Forecast A–C và Budget D tính lại ngay trên máy. Nút "Lưu kịch bản" gửi PUT /api/v1/ceo/radar/scenarios (phiên bản lúc mở —
//    409 = "Đã có người sửa, tải lại"; bấm 2 lần không ghi 2 lần).
//  - 5 khối gập A Revenue & Clients · B Headcount & Salary · C Commission & Direct Expenses · D P&L Summary · E Client Cashflow.
//  - Actual (D, E, phần Radar ở A) chỉ đọc Finance — không có ô nhập tay, không đổi khi kéo thông số.
//  - OGS-339: kết quả kịch bản tính bằng planScenarioResult — CÙNG hàm tab 2 «CEO Radar» dùng (tab 2 lấy kịch bản PLAN_DEFAULT_SCENARIO, bản
//    đã lưu = số tab 1 hiện khi mở trang). Khung «Cài đặt Radar» (chuyển từ tab 2) ở cuối trang, gập sẵn; lưu xong nạp lại số nhưng GIỮ
//    thông số kịch bản đang kéo dở (chưa lưu).
//  - OGS-362 (giao diện theo mockup Anna, nền sáng — plan-tab1.css / plan-ui.tsx): [đầu trang + chọn kỳ ở page.tsx] → banner xanh → 4 thẻ số →
//    ô vàng «Phân tách rõ» → 5 khối gập → dòng nguồn → Mô phỏng 01–03 → Cài đặt Radar. Đầu khối A–C: «Đang chỉnh: Kịch bản 0x · Tên».
//    Ô trống của Tab 1 ghi «Chưa có dữ liệu» (RadarEmptyTextContext — Tab 2 vẫn "N/A"). Số / công thức / quyền không đổi.

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "conflict" } | { kind: "error"; code: "invalid" | "forbidden" | "error" };
type BlockKey = "A" | "B" | "C" | "D" | "E";

type Drafts = Record<RadarScenarioKind, RadarScenarioInputs>;

const draftsOf = (s: Record<RadarScenarioKind, PlanScenario>) => Object.fromEntries(RADAR_SCENARIO_KINDS.map((k) => [k, s[k].inputs])) as Drafts;

/** Nạp lại số: kịch bản đang kéo dở (khác bản đã lưu cũ) giữ nguyên bản nháp; kịch bản không sửa lấy bản mới của máy chủ. */
const mergeDrafts = (oldSaved: Record<RadarScenarioKind, PlanScenario>, drafts: Drafts, next: Record<RadarScenarioKind, PlanScenario>) =>
  Object.fromEntries(
    RADAR_SCENARIO_KINDS.map((k) => [k, scenarioDirty(oldSaved[k].inputs, drafts[k]) ? drafts[k] : next[k].inputs]),
  ) as Drafts;

export function PlanScreen({ initial, userId }: { initial: PlanView; userId: string }) {
  const t = useTranslations("components.ceo.plan");
  const f = useRadarFormat();
  const periodLabel = usePeriodLabel();
  const [view, setView] = useState(initial);
  const [saved, setSaved] = useState(initial.scenarios);
  const [drafts, setDrafts] = useState(() => draftsOf(initial.scenarios));
  const [active, setActive] = useState<RadarScenarioKind>(PLAN_DEFAULT_SCENARIO);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [reloading, setReloading] = useState(false);
  const [open, setOpen] = useState<Record<BlockKey, boolean>>({ A: true, B: false, C: false, D: true, E: false });
  const reqId = useRef(0);
  // «Làm mới» ở đầu trang (router.refresh) → máy chủ gửi số mới: nhận số mới, GIỮ thông số kịch bản đang kéo dở (như sau khi lưu Cài đặt).
  const [initialSeen, setInitialSeen] = useState(initial);
  if (initial !== initialSeen) {
    setInitialSeen(initial);
    setView(initial);
    setDrafts((d) => mergeDrafts(saved, d, initial.scenarios));
    setSaved(initial.scenarios);
  }

  const radar = view.radar;
  const year = radar.scenario.year;
  const results = useMemo(
    () =>
      Object.fromEntries(RADAR_SCENARIO_KINDS.map((k) => [k, planScenarioResult(drafts[k], radar.settings, year)])) as Record<
        RadarScenarioKind,
        RadarScenarioResult
      >,
    [drafts, radar.settings, year],
  );
  const summary = results[active];
  const pnlRows = useMemo(() => buildPlanPnl({ result: summary, months: view.months, actuals: view.actuals }), [summary, view.months, view.actuals]);
  const label = periodLabel(radar.period);
  const scenarioLabel = (k: RadarScenarioKind) => t("scenario.label", { no: PLAN_SCENARIO_NO[k], name: t(`scenario.kind.${k}`) });
  /** «Kịch bản 0x · Tên» — dòng «Đang chỉnh» ở đầu khối A–C, P&L, dòng nguồn. */
  const editLabel = (k: RadarScenarioKind) => t("scenario.editLabel", { no: PLAN_SCENARIO_NO[k], name: t(`scenario.kind.${k}`) });
  const dirty = (k: RadarScenarioKind) => scenarioDirty(saved[k].inputs, drafts[k]);
  const saving = save.kind === "saving";

  const patch = useCallback(
    (fn: (d: RadarScenarioInputs) => RadarScenarioInputs) => setDrafts((d) => ({ ...d, [active]: fn(d[active]) })),
    [active],
  );

  const reload = useCallback(async (opts: { keepDrafts?: boolean } = {}) => {
    const id = ++reqId.current;
    setReloading(true);
    try {
      const res = await fetch(`/api/v1/ceo/radar/plan?${radarPeriodQuery(view.radar.period)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { data: PlanView };
      if (id !== reqId.current) return;
      setView(body.data);
      setDrafts((d) => (opts.keepDrafts ? mergeDrafts(saved, d, body.data.scenarios) : draftsOf(body.data.scenarios)));
      setSaved(body.data.scenarios);
      if (!opts.keepDrafts) setSave({ kind: "idle" });
    } catch {
      if (id === reqId.current) toast.error(t("reloadError"));
    } finally {
      if (id === reqId.current) setReloading(false);
    }
  }, [view.radar.period, t, saved]);

  async function saveActive() {
    const kind = active;
    if (saving || !dirty(kind)) return;
    setSave({ kind: "saving" });
    try {
      const res = await fetch("/api/v1/ceo/radar/scenarios", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, kind, inputs: drafts[kind], version: saved[kind].version, clientRequestId: newRequestId() }),
      });
      if (res.ok) {
        const body = (await res.json()) as { data: { version: number; updatedAt: string; inputs: RadarScenarioInputs } };
        const next: PlanScenario = { kind, version: body.data.version, updatedAt: body.data.updatedAt, inputs: body.data.inputs };
        setSaved((s) => ({ ...s, [kind]: next }));
        setDrafts((d) => ({ ...d, [kind]: body.data.inputs }));
        setSave({ kind: "idle" });
        toast.success(t("scenario.saved", { scenario: scenarioLabel(kind) }));
        return;
      }
      if (res.status === 409) setSave({ kind: "conflict" });
      else setSave({ kind: "error", code: res.status === 400 ? "invalid" : res.status === 403 ? "forbidden" : "error" });
    } catch {
      setSave({ kind: "error", code: "error" });
    }
  }

  const blockSub = (key: BlockKey) => t(`blockSub.${key}`);
  const toggle = (key: BlockKey) => (v: boolean) => setOpen((o) => (o[key] === v ? o : { ...o, [key]: v }));
  const editing = <PlanEditing scenario={editLabel(active)} />;
  const block = (key: BlockKey, children: ReactNode, aside?: ReactNode) => (
    <PlanDetails
      id={key}
      title={t(`blocks.${key}`)}
      sub={blockSub(key)}
      editing={key === "A" || key === "B" || key === "C" ? editing : undefined}
      aside={aside}
      open={open[key]}
      onToggle={toggle(key)}
    >
      {open[key] && children}
    </PlanDetails>
  );
  const planPill = <span className="cp-pill max-[700px]:hidden">{t("pill.plan")}</span>;
  const autoPill = <span className="cp-pill max-[700px]:hidden">{t("pill.auto")}</span>;
  const errorTag = <span className="cp-err-tag">{t("blockError")}</span>;

  // 4 thẻ số (mockup): Target năm · Forecast năm · Actual kỳ · Quỹ lương dự kiến năm — số lấy đúng các nguồn sẵn có của OGS-338.
  const empty = t("empty");
  const revenueRow = pnlRows.find((r) => r.key === "REVENUE");
  const actualRevenue = revenueRow?.actual.kind === "value" ? revenueRow.actual.value : null;
  const periodTarget = radar.performance.target;
  const actualPct = ratioPct(actualRevenue, periodTarget);
  const clients = RADAR_TIERS.reduce((n, tier) => n + drafts[active].tiers[tier].clients, 0);
  const cap = radar.settings.headcountBudgetPct;
  const overCap = summary.headcountPct !== null && summary.headcountPct > cap;

  return (
    <RadarEmptyTextContext.Provider value={empty}>
      <div data-screen="ceo-goals-plan" className="min-w-0">
        <PlanBanner year={year} userId={userId} />

        {/* OGS-442: giữ 4 / 2 / 1 cột như cũ, số dài thì co chữ cả 4 thẻ cho vừa 1 dòng (KpiFitGroup). */}
        <KpiFitGroup as="section" className="cp-kpis" aria-label={t("kpi.aria")} id="planSummary">
          <PlanKpi
            id="target"
            label={t("kpi.targetYear")}
            value={summary.target === null ? null : f.money(summary.target)}
            emptyText={empty}
            sub={summary.target === null ? t("kpi.noTarget") : t("kpi.targetYearSub", { month: f.money(summary.target / 12) })}
          />
          <PlanKpi
            id="forecast"
            label={t("kpi.forecastYear")}
            value={f.money(summary.revenueYear)}
            emptyText={empty}
            sub={
              summary.targetPct === null
                ? t("kpi.forecastSubNoTarget", { clients: f.num(clients) })
                : t("kpi.forecastSub", { pct: f.pct(summary.targetPct), clients: f.num(clients) })
            }
            progress={summary.targetPct}
          />
          <PlanKpi
            id="actual"
            label={t("kpi.actual")}
            value={actualRevenue === null ? null : f.money(actualRevenue)}
            emptyText={empty}
            sub={
              actualPct !== null
                ? t("kpi.actualSub", { pct: f.pct(actualPct) })
                : periodTarget !== null
                  ? t("kpi.actualSubTarget", { target: f.money(periodTarget) })
                  : t("kpi.actualSubNoTarget")
            }
            progress={actualPct}
          />
          <PlanKpi
            id="payroll"
            label={t("kpi.payroll")}
            value={summary.headcountPct === null ? null : f.pct(summary.headcountPct)}
            emptyText={empty}
            sub={t("kpi.payrollSub", { cost: f.money(summary.headcountCostYear), cap: f.pct(cap) })}
            progress={summary.headcountPct === null || cap <= 0 ? null : (summary.headcountPct / cap) * 100}
            warning={overCap}
          />
        </KpiFitGroup>

        <div role="note" className="cp-critical" data-plan-critical>
          <b>{t("critical.label")}</b> {t("critical.text")}
        </div>

        <div className="min-w-0">
          {block(
            "A",
            <PlanRevenueBlock
              inputs={drafts[active]}
              patch={patch}
              summary={summary}
              view={radar}
              periodLabel={label}
              cashError={view.cashError}
              onRetry={() => void reload()}
              retrying={reloading}
            />,
            view.cashError ? errorTag : planPill,
          )}
          {block(
            "B",
            <PlanHeadcountBlock inputs={drafts[active]} patch={patch} summary={summary} headcountBudgetPct={radar.settings.headcountBudgetPct} />,
            planPill,
          )}
          {block("C", <PlanCommissionBlock inputs={drafts[active]} patch={patch} summary={summary} />, planPill)}
          {block(
            "D",
            <PlanPnlTable rows={pnlRows} periodLabel={label} scenarioLabel={editLabel(active)} onRetry={() => void reload()} retrying={reloading} />,
            view.actuals === null ? errorTag : autoPill,
          )}
          {block(
            "E",
            <PlanCashflowTable data={view.cashflow} periodLabel={label} onRetry={() => void reload()} retrying={reloading} />,
            view.cashflow ? (
              <span className="cp-aside">{t("clientCount", { count: view.cashflow.rows.filter((r) => r.customerId).length })}</span>
            ) : (
              errorTag
            ),
          )}
        </div>

        <p className="cp-source" data-plan-source>
          {t("source", { scenario: editLabel(active), period: label })}
        </p>

        {/* Khối OS giữ thêm (mockup không có) — xếp dưới cùng: Mô phỏng 01–03 rồi Cài đặt Radar. */}
        <section aria-label={t("scenario.aria")} className="cp-card space-y-3" data-plan-scenarios>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3>{t("scenario.title", { year })}</h3>
            <p className="cp-note">{t("scenario.hint")}</p>
          </div>
          <div role="radiogroup" aria-label={t("scenario.aria")} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {RADAR_SCENARIO_KINDS.map((k) => {
              const r = results[k];
              const on = k === active;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-scenario={k}
                  disabled={saving}
                  onClick={() => {
                    setActive(k);
                    setSave({ kind: "idle" });
                  }}
                  className="cp-scenario"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold">{scenarioLabel(k)}</span>
                    <span className="flex flex-wrap gap-1">
                      {on && <span className="cp-pill">{t("scenario.active")}</span>}
                      {dirty(k) ? (
                        <span className="cp-pill cp-pill-gold">{t("scenario.dirty")}</span>
                      ) : (
                        saved[k].version === 0 && <span className="cp-pill cp-pill-gold">{t("scenario.notSaved")}</span>
                      )}
                    </span>
                  </span>
                  <span className="mt-2 block space-y-0.5 text-[13px] text-[var(--cp-muted)]">
                    <span className="flex justify-between gap-2">
                      <span>{t("scenario.revenue")}</span>
                      <span className="whitespace-nowrap tabular-nums text-[var(--cp-ink)]">{f.money(r.revenueYear)}</span>
                    </span>
                    <span className="flex justify-between gap-2">
                      <span>{t("scenario.profit")}</span>
                      <span className={cn("whitespace-nowrap tabular-nums", r.profit < 0 ? "cp-bad" : "text-[var(--cp-ink)]")}>{f.money(r.profit)}</span>
                    </span>
                    <span className="flex justify-between gap-2">
                      <span>{t("scenario.margin")}</span>
                      <span className="whitespace-nowrap tabular-nums text-[var(--cp-ink)]">{f.pct(r.marginPct)}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--cp-line)] pt-3">
            {save.kind === "conflict" && (
              <p role="alert" className="cp-alert cp-alert-warn mr-auto">
                {t("scenario.conflict")}
                <button type="button" onClick={() => void reload()} disabled={reloading} className="cp-btn">
                  {t("scenario.reload")}
                </button>
              </p>
            )}
            {save.kind === "error" && (
              <p role="alert" className="cp-alert mr-auto">
                {t(`scenario.errors.${save.code}`)}
              </p>
            )}
            <button
              type="button"
              disabled={!dirty(active) || saving}
              onClick={() => {
                setDrafts((d) => ({ ...d, [active]: saved[active].inputs }));
                setSave({ kind: "idle" });
              }}
              className="cp-btn"
            >
              {t("scenario.discard")}
            </button>
            <button type="button" disabled={!dirty(active) || saving} onClick={() => void saveActive()} className="cp-btn cp-btn-primary">
              {saving ? t("scenario.saving") : t("scenario.save", { scenario: scenarioLabel(active) })}
            </button>
          </div>
        </section>

        {/* OGS-339: Cài đặt Radar (target năm, biên LN mục tiêu, budget nhân sự %, ngưỡng Tier, BH, ghép vai) — gập sẵn, ở cuối tab 1. */}
        <RadarSettingsPanel
          key={`${radar.settings.version}-${radar.settings.updatedAt ?? ""}`}
          view={radar}
          onSaved={() => void reload({ keepDrafts: true })}
          onReload={() => void reload({ keepDrafts: true })}
        />
      </div>
    </RadarEmptyTextContext.Provider>
  );
}
