"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { RADAR_SCENARIO_KINDS, radarPeriodQuery, type RadarScenarioInputs, type RadarScenarioKind, type RadarScenarioResult } from "@/lib/ceo/radar-model";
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
import { RADAR_CARD, RadarCollapsible, useRadarFormat } from "@/components/ceo/radar/radar-ui";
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

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "conflict" } | { kind: "error"; code: "invalid" | "forbidden" | "error" };
type BlockKey = "A" | "B" | "C" | "D" | "E";

type Drafts = Record<RadarScenarioKind, RadarScenarioInputs>;

const draftsOf = (s: Record<RadarScenarioKind, PlanScenario>) => Object.fromEntries(RADAR_SCENARIO_KINDS.map((k) => [k, s[k].inputs])) as Drafts;

/** Nạp lại số: kịch bản đang kéo dở (khác bản đã lưu cũ) giữ nguyên bản nháp; kịch bản không sửa lấy bản mới của máy chủ. */
const mergeDrafts = (oldSaved: Record<RadarScenarioKind, PlanScenario>, drafts: Drafts, next: Record<RadarScenarioKind, PlanScenario>) =>
  Object.fromEntries(
    RADAR_SCENARIO_KINDS.map((k) => [k, scenarioDirty(oldSaved[k].inputs, drafts[k]) ? drafts[k] : next[k].inputs]),
  ) as Drafts;

export function PlanScreen({ initial }: { initial: PlanView }) {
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

  const block = (key: BlockKey, children: ReactNode, aside?: ReactNode) => (
    <RadarCollapsible title={t(`blocks.${key}`)} aside={aside} open={open[key]} onToggle={(v) => setOpen((o) => (o[key] === v ? o : { ...o, [key]: v }))}>
      {open[key] && children}
    </RadarCollapsible>
  );

  return (
    <section data-screen="ceo-goals-plan" className="space-y-5 overflow-hidden rounded-2xl bg-[#16231a] p-4 text-[#e6f2df] sm:p-6">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c5f27a]">{t("header.kicker", { year })}</p>
        <h2 className="mt-1 text-[24px] font-bold leading-tight text-[#f1f8ec] sm:text-[28px]">{t("header.title")}</h2>
        <p className="mt-1 text-[14px] text-[#b9cdb9]">{t("header.subtitle")}</p>
      </div>

      {/* Mô phỏng 01–03 */}
      <section aria-label={t("scenario.aria")} className={cn(RADAR_CARD, "space-y-3")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#e6f2df]">{t("scenario.title", { year })}</h3>
          <p className="text-[12px] text-[#9fb8a3]">{t("scenario.hint")}</p>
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
                className={cn(
                  "min-w-0 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c5f27a] disabled:opacity-60",
                  on ? "border-[#c5f27a] bg-[#24391f]" : "border-[#2f4434] bg-[#182a1d] hover:border-[#3d5a44]",
                )}
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#f1f8ec]">{scenarioLabel(k)}</span>
                  <span className="flex flex-wrap gap-1">
                    {on && <span className="rounded-full bg-[#c5f27a] px-2 py-0.5 text-[11px] font-semibold text-[#14210f]">{t("scenario.active")}</span>}
                    {dirty(k) ? (
                      <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">{t("scenario.dirty")}</span>
                    ) : (
                      saved[k].version === 0 && (
                        <span className="rounded-full border border-[#3d5a44] px-2 py-0.5 text-[11px] text-[#9fb8a3]">{t("scenario.notSaved")}</span>
                      )
                    )}
                  </span>
                </span>
                <span className="mt-2 block space-y-0.5 text-[12px] text-[#b9cdb9]">
                  <span className="flex justify-between gap-2">
                    <span>{t("scenario.revenue")}</span>
                    <span className="whitespace-nowrap tabular-nums text-[#e6f2df]">{f.money(r.revenueYear)}</span>
                  </span>
                  <span className="flex justify-between gap-2">
                    <span>{t("scenario.profit")}</span>
                    <span className={cn("whitespace-nowrap tabular-nums", r.profit < 0 ? "text-rose-300" : "text-[#e6f2df]")}>{f.money(r.profit)}</span>
                  </span>
                  <span className="flex justify-between gap-2">
                    <span>{t("scenario.margin")}</span>
                    <span className="whitespace-nowrap tabular-nums text-[#e6f2df]">{f.pct(r.marginPct)}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#2f4434] pt-3">
          {save.kind === "conflict" && (
            <p role="alert" className="mr-auto flex flex-wrap items-center gap-2 text-[13px] text-amber-200">
              {t("scenario.conflict")}
              <button
                type="button"
                onClick={() => void reload()}
                disabled={reloading}
                className="h-9 rounded-lg border border-amber-300/50 px-3 text-[13px] font-medium hover:bg-amber-300/10 disabled:opacity-50"
              >
                {t("scenario.reload")}
              </button>
            </p>
          )}
          {save.kind === "error" && (
            <p role="alert" className="mr-auto text-[13px] text-rose-300">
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
            className="h-10 rounded-lg border border-[#3d5a44] px-4 text-[13px] text-[#dbe9d6] hover:bg-[#2a4030] disabled:opacity-40"
          >
            {t("scenario.discard")}
          </button>
          <button
            type="button"
            disabled={!dirty(active) || saving}
            onClick={() => void saveActive()}
            className="h-10 rounded-lg bg-[#c5f27a] px-4 text-[13px] font-semibold text-[#14210f] hover:bg-[#d4f797] disabled:opacity-40"
          >
            {saving ? t("scenario.saving") : t("scenario.save", { scenario: scenarioLabel(active) })}
          </button>
        </div>
      </section>

      <div className="space-y-2">
        {block(
          "A",
          <PlanRevenueBlock
            inputs={drafts[active]}
            patch={patch}
            summary={summary}
            view={radar}
            periodLabel={label}
            scenarioLabel={scenarioLabel(active)}
            cashError={view.cashError}
            onRetry={() => void reload()}
            retrying={reloading}
          />,
          view.cashError ? <span className="text-[11px] font-medium text-rose-300">{t("blockError")}</span> : undefined,
        )}
        {block(
          "B",
          <PlanHeadcountBlock
            inputs={drafts[active]}
            patch={patch}
            summary={summary}
            headcountBudgetPct={radar.settings.headcountBudgetPct}
            scenarioLabel={scenarioLabel(active)}
          />,
        )}
        {block("C", <PlanCommissionBlock inputs={drafts[active]} patch={patch} summary={summary} scenarioLabel={scenarioLabel(active)} />)}
        {block(
          "D",
          <PlanPnlTable rows={pnlRows} periodLabel={label} scenarioLabel={scenarioLabel(active)} onRetry={() => void reload()} retrying={reloading} />,
          view.actuals === null ? <span className="text-[11px] font-medium text-rose-300">{t("blockError")}</span> : undefined,
        )}
        {block(
          "E",
          <PlanCashflowTable data={view.cashflow} periodLabel={label} onRetry={() => void reload()} retrying={reloading} />,
          view.cashflow ? (
            <span className="text-[12px] font-normal tabular-nums text-[#9fb8a3]">{t("clientCount", { count: view.cashflow.rows.filter((r) => r.customerId).length })}</span>
          ) : (
            <span className="text-[11px] font-medium text-rose-300">{t("blockError")}</span>
          ),
        )}
      </div>

      {/* OGS-339: Cài đặt Radar (target năm, biên LN mục tiêu, budget nhân sự %, ngưỡng Tier, BH, ghép vai) — gập sẵn, ở cuối tab 1. */}
      <RadarSettingsPanel
        key={`${radar.settings.version}-${radar.settings.updatedAt ?? ""}`}
        view={radar}
        onSaved={() => void reload({ keepDrafts: true })}
        onReload={() => void reload({ keepDrafts: true })}
      />
    </section>
  );
}
