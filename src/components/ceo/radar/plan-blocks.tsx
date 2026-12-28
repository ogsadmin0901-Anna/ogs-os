"use client";

import type { ReactNode } from "react";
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
import { RADAR_COLOR, useRadarFormat } from "@/components/ceo/radar/radar-ui";
import { RadarPerformanceCard, RadarTargetClientCard } from "@/components/ceo/radar/radar-performance";
import { RadarClientList, RadarMonthlyCharts, RadarTierCards } from "@/components/ceo/radar/radar-tiers";
import { PlanAlert, PlanStat } from "@/components/ceo/radar/plan-ui";

// Khối A–C của tab 1 «Mục tiêu kinh doanh» (OGS-338). Thông số kế hoạch của kịch bản đang áp dụng (Mô phỏng 01–03) — thanh kéo + ô nhập
// (SliderField của Radar) — đổi là Forecast ở A–C và Budget ở D tính lại ngay (computeScenario chạy trên máy, chưa cần lưu). Actual không
// đổi theo thông số. Phần Radar cũ chuyển từ tab CEO Radar sang khối A (Performance, Target Client, Tier, danh sách khách, biểu đồ tháng).
// OGS-362: bố cục theo mockup — 2 cột thông số (.settings) + lưới tóm tắt (.scenario-summary); số / công thức giữ nguyên OGS-338. Thẻ Radar
// dùng chung với Tab 2 đổi sang nền sáng bằng plan-tab1.css (chỉ trong Tab 1).

const MILLION = 1_000_000;
const BILLION = 1_000_000_000;

type Patch = (fn: (d: RadarScenarioInputs) => RadarScenarioInputs) => void;

const TierDot = ({ tier }: { tier: RadarTier }) => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: RADAR_COLOR.tier[tier] }} />
);

/** Nhóm thông số trong cột: tiêu đề nhỏ (+ số bên phải) rồi các thanh kéo. */
function Group({ title, value, children }: { title: ReactNode; value?: string; children: ReactNode }) {
  return (
    <div className="cp-group space-y-1">
      <p className="cp-group-title">
        <span className="flex min-w-0 flex-1 items-center gap-2">{title}</span>
        {value && <span className="whitespace-nowrap text-[12px] font-medium tabular-nums text-[var(--cp-muted)]">{value}</span>}
      </p>
      {children}
    </div>
  );
}

// ---------- A · Revenue & Clients ----------

export function PlanRevenueBlock({
  inputs,
  patch,
  summary,
  view,
  periodLabel,
  cashError,
  onRetry,
  retrying,
}: {
  inputs: RadarScenarioInputs;
  patch: Patch;
  summary: RadarScenarioResult;
  view: RadarView;
  periodLabel: string;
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
  const tierGroup = (tier: RadarTier) => (
    <Group
      key={tier}
      title={
        <>
          <TierDot tier={tier} />
          {tr("tier.name", { tier })}
        </>
      }
      value={`${t("forecast.tierRevenue", { tier })}: ${f.money(inputs.tiers[tier].clients * inputs.tiers[tier].revenuePerClientMonth * inputs.monthsWithRevenue)}`}
    >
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
    </Group>
  );
  const target = summary.target;
  const empty = f.na;
  return (
    <div className="space-y-5">
      <div className="cp-card-head">
        <div className="min-w-0">
          <b className="text-[14px]">{t("revenue.target", { year: view.scenario.year })}</b>
          <small className="cp-note block">{t("revenue.targetHint")}</small>
        </div>
        <span className="cp-target" data-plan-target>
          {f.money(target)}
        </span>
      </div>

      <div className="cp-settings">
        <div>
          <div className="cp-group">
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
          </div>
          {tierGroup(RADAR_TIERS[0])}
          {tierGroup(RADAR_TIERS[1])}
        </div>
        <div>
          {RADAR_TIERS.slice(2).map(tierGroup)}
          <div className="cp-scenario-summary" data-plan-summary="A">
            <PlanStat label={t("revenue.targetMonth")} value={target === null ? null : f.money(target / 12)} emptyText={empty} />
            <PlanStat label={t("revenue.forecastMonth")} value={f.money(summary.avgRevenueMonth)} emptyText={empty} />
            <PlanStat label={t("revenue.forecastYear")} value={f.money(summary.revenueYear)} emptyText={empty} />
            <PlanStat label={t("revenue.targetPct")} value={summary.targetPct === null ? null : f.pct(summary.targetPct)} emptyText={empty} />
            <PlanStat label={t("revenue.targetClients")} value={f.num(summary.targetClientTotal)} emptyText={empty} />
            <PlanStat
              label={t("revenue.gap")}
              value={target === null ? null : f.money(Math.max(0, target - summary.revenueYear))}
              emptyText={empty}
              className={target !== null && target > summary.revenueYear ? "cp-warning" : undefined}
            />
          </div>
        </div>
      </div>

      {cashError ? (
        <PlanAlert message={t("revenueLoadError")} retryLabel={t("pnl.retry")} onRetry={onRetry} retrying={retrying} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <RadarPerformanceCard p={view.performance} label={periodLabel} undatedInvoices={view.undatedInvoices} />
            <RadarTargetClientCard clients={view.clients} summary={summary} />
          </div>
          <RadarTierCards clients={view.clients} summary={summary} thresholds={view.settings.tierThresholds} />
          <RadarClientList clients={view.clients} />
          <RadarMonthlyCharts monthly={view.monthly} targetClients={summary.targetClientTotal} fullMoneyAxis />
        </div>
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
}: {
  inputs: RadarScenarioInputs;
  patch: Patch;
  summary: RadarScenarioResult;
  headcountBudgetPct: number;
}) {
  const t = useTranslations("components.ceo.plan");
  const tr = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const setRole = (role: RadarRoleKey, field: "count" | "gross", v: number | null) =>
    patch((d) => ({ ...d, roles: { ...d.roles, [role]: { ...d.roles[role], [field]: v ?? 0 } } }));
  const overBudget = summary.headcountPct !== null && summary.headcountPct > headcountBudgetPct;
  const half = Math.ceil(RADAR_ROLE_KEYS.length / 2);
  const roleGroup = (role: RadarRoleKey) => (
    <Group key={role} title={tr(`settings.role.${role}`)}>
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
    </Group>
  );
  const roles = summary.roles.filter((r) => r.count > 0);
  return (
    <div className="space-y-2">
      <div className="cp-settings">
        <div>{RADAR_ROLE_KEYS.slice(0, half).map(roleGroup)}</div>
        <div>{RADAR_ROLE_KEYS.slice(half).map(roleGroup)}</div>
      </div>
      <div className="cp-scenario-summary cp-wide" data-plan-summary="B">
        <PlanStat label={t("forecast.headcount")} value={f.num(summary.headcount)} emptyText={f.na} />
        <PlanStat label={t("forecast.grossMonth")} value={f.money(summary.grossMonthly)} emptyText={f.na} />
        <PlanStat label={t("forecast.month13Month")} value={f.money(summary.month13Monthly)} emptyText={f.na} />
        <PlanStat label={t("forecast.insuranceMonth")} value={f.money(summary.insuranceMonthly)} emptyText={f.na} />
        <PlanStat label={t("forecast.unionMonth")} value={f.money(summary.unionOtherMonthly)} emptyText={f.na} />
        <PlanStat label={t("forecast.commissionYear")} value={f.money(summary.commissionYear)} emptyText={f.na} />
        <PlanStat label={t("forecast.hrCostYear")} value={f.money(summary.headcountCostYear)} emptyText={f.na} />
        <PlanStat
          label={t("forecast.hrPct")}
          value={summary.headcountPct === null ? null : f.pct(summary.headcountPct)}
          emptyText={f.na}
          sub={t("forecast.budgetPct", { pct: f.pct(headcountBudgetPct) })}
          className={overBudget ? "cp-warning" : undefined}
        />
      </div>
      {overBudget && <p className="cp-alert cp-alert-warn mt-3">{tr("summary.overBudget")}</p>}
      {roles.length > 0 && (
        <>
          <p className="cp-subhead">{t("forecast.roleCost")}</p>
          <div className="cp-scenario-summary cp-wide mt-2">
            {roles.map((r) => (
              <PlanStat key={r.key} label={`${tr(`settings.role.${r.key}`)} × ${r.count}`} value={f.money(r.costMonthly)} emptyText={f.na} sub={t("forecast.perMonth")} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- C · Commission & Direct Expenses ----------

export function PlanCommissionBlock({ inputs, patch, summary }: { inputs: RadarScenarioInputs; patch: Patch; summary: RadarScenarioResult }) {
  const t = useTranslations("components.ceo.plan");
  const tr = useTranslations("components.ceo.radar");
  const f = useRadarFormat();
  const setCommission = (p: Partial<RadarScenarioInputs["commission"]>) => patch((d) => ({ ...d, commission: { ...d.commission, ...p } }));
  const weightRoles = RADAR_ROLE_KEYS.filter((k) => k !== NO_COMMISSION_ROLE);
  const perPerson = summary.roles.filter((r) => r.count > 0 && r.key !== NO_COMMISSION_ROLE);
  return (
    <div className="space-y-2">
      <div className="cp-settings">
        <div>
          <Group title={t("inputs.commissionBase")}>
            <CustomSelect
              size="sm"
              aria-label={t("inputs.commissionBase")}
              value={inputs.commission.base}
              options={COMMISSION_BASES.map((b) => ({ value: b, label: t(`inputs.base.${b}`) }))}
              onChange={(v) => setCommission({ base: v as CommissionBase })}
            />
          </Group>
          <div className="cp-group space-y-1">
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
        </div>
        <div>
          <Group title={t("inputs.weights")}>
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
            <p className="cp-note pt-1">{t("inputs.noCeoCommission")}</p>
          </Group>
        </div>
      </div>
      <div className="cp-scenario-summary cp-wide" data-plan-summary="C">
        <PlanStat label={t("forecast.poolYear")} value={f.money(summary.managerPoolYear + summary.staffPoolYear)} emptyText={f.na} />
        <PlanStat label={t("forecast.managerPool")} value={f.money(summary.managerPoolYear)} emptyText={f.na} />
        <PlanStat label={t("forecast.staffPool")} value={f.money(summary.staffPoolYear)} emptyText={f.na} />
        <PlanStat label={t("forecast.commissionYear")} value={f.money(summary.commissionYear)} emptyText={f.na} />
        <PlanStat label={t("forecast.directYear")} value={f.money(summary.directExpenseYear)} emptyText={f.na} />
      </div>
      {perPerson.length > 0 && (
        <>
          <p className="cp-subhead">{t("forecast.commissionPerPerson")}</p>
          <div className="cp-scenario-summary cp-wide mt-2">
            {perPerson.map((r) => (
              <PlanStat key={r.key} label={tr(`settings.role.${r.key}`)} value={f.money(r.commissionPerPerson)} emptyText={f.na} sub={t("forecast.perMonth")} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
