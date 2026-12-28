"use client";

import type { ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  COMMISSION_BASES,
  NO_COMMISSION_ROLE,
  RADAR_ROLE_KEYS,
  RADAR_TIERS,
  type CommissionBase,
  type RadarRoleKey,
  type RadarScenarioInputs,
  type RadarScenarioResult,
  type RadarTier,
  type RadarView,
} from "@/lib/ceo/radar-model";
import { SliderField } from "@/components/ceo/radar/radar-slider-field";
import { MoneyRow, RADAR_CARD, RADAR_COLOR, useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { RadarPerformanceCard, RadarTargetClientCard } from "@/components/ceo/radar/radar-performance";
import { RadarClientList, RadarMonthlyCharts, RadarTierCards } from "@/components/ceo/radar/radar-tiers";
import { cn } from "@/lib/utils";

// Khối A–C của tab 1 «Mục tiêu kinh doanh» (OGS-338). Thông số kế hoạch của kịch bản đang áp dụng (Mô phỏng 01–03) — thanh kéo + ô nhập
// (SliderField của Radar) — đổi là Forecast ở A–C và Budget ở D tính lại ngay (computeScenario chạy trên máy, chưa cần lưu). Actual không
// đổi theo thông số. Phần Radar cũ chuyển từ tab CEO Radar sang khối A (Performance, Target Client, Tier, danh sách khách, biểu đồ tháng).

const MILLION = 1_000_000;
const BILLION = 1_000_000_000;

type Patch = (fn: (d: RadarScenarioInputs) => RadarScenarioInputs) => void;

/** Thẻ con trong khối: tiêu đề nhỏ + nội dung. */
function Panel({ title, hint, children, className }: { title: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn(RADAR_CARD, "min-w-0", className)}>
      <h4 className="text-[13px] font-semibold text-[#e6f2df]">{title}</h4>
      {hint && <p className="mt-0.5 text-[12px] text-[#9fb8a3]">{hint}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );
}

const TierDot = ({ tier }: { tier: RadarTier }) => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RADAR_COLOR.tier[tier] }} />
);

// ---------- A · Revenue & Clients ----------

export function PlanRevenueBlock({
  inputs,
  patch,
  summary,
  view,
  periodLabel,
  scenarioLabel,
  cashError,
  onRetry,
  retrying,
}: {
  inputs: RadarScenarioInputs;
  patch: Patch;
  summary: RadarScenarioResult;
  view: RadarView;
  periodLabel: string;
  scenarioLabel: string;
  /** Không đọc được khoản thu Finance → phần số thực tế báo lỗi trong khối (thông số / Forecast vẫn chạy). */
  cashError: boolean;
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations("components.ceo.plan");
  const tr = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const setTier = (tier: RadarTier, field: "clients" | "revenuePerClientMonth", v: number | null) =>
    patch((d) => ({ ...d, tiers: { ...d.tiers, [tier]: { ...d.tiers[tier], [field]: v ?? 0 } } }));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title={t("inputs.title")} hint={t("inputs.hint", { scenario: scenarioLabel })} className="xl:col-span-2">
          <div className="space-y-4">
            <SliderField
              label={t("inputs.months")}
              kind="number"
              integer
              min={1}
              max={12}
              step={1}
              value={inputs.monthsWithRevenue}
              onChange={(v) => patch((d) => ({ ...d, monthsWithRevenue: v ?? 1 }))}
            />
            {RADAR_TIERS.map((tier) => (
              <div key={tier} className="rounded-lg bg-[#182a1d] p-3">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-medium text-[#e6f2df]">
                  <TierDot tier={tier} />
                  {tr("tier.name", { tier })}
                </p>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <SliderField
                    label={t("inputs.clients")}
                    kind="number"
                    integer
                    min={0}
                    max={50}
                    inputMax={1000}
                    step={1}
                    value={inputs.tiers[tier].clients}
                    onChange={(v) => setTier(tier, "clients", v)}
                  />
                  <SliderField
                    label={t("inputs.revenuePerClient")}
                    kind="money"
                    min={0}
                    max={BILLION}
                    step={5 * MILLION}
                    value={inputs.tiers[tier].revenuePerClientMonth}
                    onChange={(v) => setTier(tier, "revenuePerClientMonth", v)}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title={t("forecast.title")} hint={t("forecast.hint", { scenario: scenarioLabel })}>
          <div className="divide-y divide-[#2f4434]">
            <MoneyRow label={t("forecast.revenueYear")} value={f.money(summary.revenueYear)} strong />
            <MoneyRow label={t("forecast.revenueMonth")} value={f.money(summary.avgRevenueMonth)} />
            {RADAR_TIERS.map((tier) => (
              <MoneyRow
                key={tier}
                label={
                  <span className="flex items-center gap-2">
                    <TierDot tier={tier} />
                    {t("forecast.tierRevenue", { tier })}
                  </span>
                }
                value={f.money(inputs.tiers[tier].clients * inputs.tiers[tier].revenuePerClientMonth * inputs.monthsWithRevenue)}
              />
            ))}
            <MoneyRow label={t("forecast.target")} value={f.money(summary.target)} sub={summary.target === null ? undefined : f.pct(summary.targetPct)} />
            <MoneyRow label={t("forecast.targetClients")} value={f.num(summary.targetClientTotal)} />
          </div>
        </Panel>
      </div>

      {cashError ? (
        <div role="alert" data-screen-state="error" className="flex flex-wrap items-center gap-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200">
          <AlertTriangle size={15} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1">{t("revenueLoadError")}</span>
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300/50 px-3 text-[13px] font-medium hover:bg-rose-300/10 disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden />
            {t("pnl.retry")}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <RadarPerformanceCard p={view.performance} label={periodLabel} undatedInvoices={view.undatedInvoices} />
            <RadarTargetClientCard clients={view.clients} summary={summary} />
          </div>
          <RadarTierCards clients={view.clients} summary={summary} thresholds={view.settings.tierThresholds} />
          <RadarClientList clients={view.clients} />
          <RadarMonthlyCharts monthly={view.monthly} targetClients={summary.targetClientTotal} />
        </>
      )}
    </div>
  );
}

// ---------- B · Headcount & Salary ----------

export function PlanHeadcountBlock({
  inputs,
  patch,
  summary,
  headcountBudgetPct,
  scenarioLabel,
}: {
  inputs: RadarScenarioInputs;
  patch: Patch;
  summary: RadarScenarioResult;
  headcountBudgetPct: number;
  scenarioLabel: string;
}) {
  const t = useTranslations("components.ceo.plan");
  const tr = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const setRole = (role: RadarRoleKey, field: "count" | "gross", v: number | null) =>
    patch((d) => ({ ...d, roles: { ...d.roles, [role]: { ...d.roles[role], [field]: v ?? 0 } } }));
  const overBudget = summary.headcountPct !== null && summary.headcountPct > headcountBudgetPct;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel title={t("inputs.title")} hint={t("inputs.hint", { scenario: scenarioLabel })} className="xl:col-span-2">
        <ul className="space-y-3">
          {RADAR_ROLE_KEYS.map((role) => (
            <li key={role} className="rounded-lg bg-[#182a1d] p-3">
              <p className="mb-2 text-[13px] font-medium text-[#e6f2df]">{tr(`settings.role.${role}`)}</p>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <SliderField
                  label={t("inputs.count")}
                  kind="number"
                  integer
                  min={0}
                  max={20}
                  inputMax={500}
                  step={1}
                  value={inputs.roles[role].count}
                  onChange={(v) => setRole(role, "count", v)}
                />
                <SliderField
                  label={t("inputs.gross")}
                  kind="money"
                  min={0}
                  max={200 * MILLION}
                  step={MILLION}
                  value={inputs.roles[role].gross}
                  onChange={(v) => setRole(role, "gross", v)}
                />
              </div>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title={t("forecast.title")} hint={t("forecast.hint", { scenario: scenarioLabel })}>
        <div className="divide-y divide-[#2f4434]">
          <MoneyRow label={t("forecast.headcount")} value={f.num(summary.headcount)} strong />
          <MoneyRow label={t("forecast.grossMonth")} value={f.money(summary.grossMonthly)} />
          <MoneyRow label={t("forecast.month13Month")} value={f.money(summary.month13Monthly)} />
          <MoneyRow label={t("forecast.insuranceMonth")} value={f.money(summary.insuranceMonthly)} />
          <MoneyRow label={t("forecast.unionMonth")} value={f.money(summary.unionOtherMonthly)} />
          <MoneyRow label={t("forecast.commissionYear")} value={f.money(summary.commissionYear)} />
          <MoneyRow label={t("forecast.hrCostYear")} value={f.money(summary.headcountCostYear)} strong />
          <MoneyRow
            label={t("forecast.hrPct")}
            value={f.pct(summary.headcountPct)}
            sub={t("forecast.budgetPct", { pct: f.pct(headcountBudgetPct) })}
          />
        </div>
        {overBudget && <p className="mt-2 text-[12px] font-medium text-rose-300">{tr("summary.overBudget")}</p>}
        <p className="mb-1 mt-4 text-[12px] font-medium text-[#9fb8a3]">{t("forecast.roleCost")}</p>
        <ul className="divide-y divide-[#2f4434]">
          {summary.roles
            .filter((r) => r.count > 0)
            .map((r) => (
              <li key={r.key}>
                <MoneyRow label={`${tr(`settings.role.${r.key}`)} × ${r.count}`} value={f.money(r.costMonthly)} sub={t("forecast.perMonth")} />
              </li>
            ))}
        </ul>
      </Panel>
    </div>
  );
}

// ---------- C · Commission & Direct Expenses ----------

export function PlanCommissionBlock({
  inputs,
  patch,
  summary,
  scenarioLabel,
}: {
  inputs: RadarScenarioInputs;
  patch: Patch;
  summary: RadarScenarioResult;
  scenarioLabel: string;
}) {
  const t = useTranslations("components.ceo.plan");
  const tr = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const setCommission = (p: Partial<RadarScenarioInputs["commission"]>) => patch((d) => ({ ...d, commission: { ...d.commission, ...p } }));
  const weightRoles = RADAR_ROLE_KEYS.filter((k) => k !== NO_COMMISSION_ROLE);
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel title={t("inputs.title")} hint={t("inputs.hint", { scenario: scenarioLabel })} className="xl:col-span-2">
        <div className="space-y-4">
          <div className="min-w-0">
            <span className="mb-1 block text-[12px] font-medium text-[#b9cdb9]">{t("inputs.commissionBase")}</span>
            <CustomSelect
              size="sm"
              aria-label={t("inputs.commissionBase")}
              value={inputs.commission.base}
              options={COMMISSION_BASES.map((b) => ({ value: b, label: t(`inputs.base.${b}`) }))}
              onChange={(v) => setCommission({ base: v as CommissionBase })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SliderField
              label={t("inputs.commissionPct")}
              kind="percent"
              min={0}
              max={20}
              inputMax={100}
              step={0.5}
              value={inputs.commission.pct}
              onChange={(v) => setCommission({ pct: v ?? 0 })}
            />
            <SliderField
              label={t("inputs.managerPool")}
              kind="percent"
              min={0}
              max={100}
              step={1}
              value={inputs.commission.managerPoolPct}
              onChange={(v) => setCommission({ managerPoolPct: v ?? 0 })}
            />
            <SliderField
              label={t("inputs.directExpense")}
              kind="percent"
              min={0}
              max={100}
              step={0.5}
              value={inputs.directExpensePct}
              onChange={(v) => patch((d) => ({ ...d, directExpensePct: v ?? 0 }))}
            />
          </div>
          <div className="rounded-lg bg-[#182a1d] p-3">
            <p className="mb-2 text-[13px] font-medium text-[#e6f2df]">{t("inputs.weights")}</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {weightRoles.map((role) => (
                <SliderField
                  key={role}
                  label={tr(`settings.role.${role}`)}
                  kind="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={inputs.roles[role].commissionWeight}
                  onChange={(v) => patch((d) => ({ ...d, roles: { ...d.roles, [role]: { ...d.roles[role], commissionWeight: v ?? 0 } } }))}
                />
              ))}
            </div>
            <p className="mt-2 text-[12px] text-[#9fb8a3]">{t("inputs.noCeoCommission")}</p>
          </div>
        </div>
      </Panel>
      <Panel title={t("forecast.title")} hint={t("forecast.hint", { scenario: scenarioLabel })}>
        <div className="divide-y divide-[#2f4434]">
          <MoneyRow label={t("forecast.poolYear")} value={f.money(summary.managerPoolYear + summary.staffPoolYear)} strong />
          <MoneyRow label={t("forecast.managerPool")} value={f.money(summary.managerPoolYear)} />
          <MoneyRow label={t("forecast.staffPool")} value={f.money(summary.staffPoolYear)} />
          <MoneyRow label={t("forecast.commissionYear")} value={f.money(summary.commissionYear)} />
          <MoneyRow label={t("forecast.directYear")} value={f.money(summary.directExpenseYear)} strong />
        </div>
        <p className="mb-1 mt-4 text-[12px] font-medium text-[#9fb8a3]">{t("forecast.commissionPerPerson")}</p>
        <ul className="divide-y divide-[#2f4434]">
          {summary.roles
            .filter((r) => r.count > 0 && r.key !== NO_COMMISSION_ROLE)
            .map((r) => (
              <li key={r.key}>
                <MoneyRow label={tr(`settings.role.${r.key}`)} value={f.money(r.commissionPerPerson)} sub={t("forecast.perMonth")} />
              </li>
            ))}
        </ul>
      </Panel>
    </div>
  );
}
