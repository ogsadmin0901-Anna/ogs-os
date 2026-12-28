import type { CeoGroup } from "@/lib/finance/finance-catalog";
import { RADAR_TIERS, periodRange, ratioPct, type RadarMonthly, type RadarPeriod, type RadarScenarioKind, type RadarTier } from "@/lib/ceo/radar-model";
import {
  PLAN_DEFAULT_SCENARIO,
  buildPlanPnl,
  periodBudget,
  planBudgetYear,
  planScenarioResult,
  type PlanPnlKey,
  type PlanPnlRow,
  type PlanView,
} from "@/lib/ceo/radar-plan-model";

// Tab 2 «CEO Radar» của CEO Command Center (OGS-339) — màn CHỈ XEM, luật THUẦN (không DB). Test: radar-dashboard-model.test.ts.
// KHÔNG có luật tính thứ hai: mọi số lấy từ đúng dữ liệu tab 1 (PlanView — loadPlanView) qua đúng hàm tab 1 dùng:
//  - Kịch bản = PLAN_DEFAULT_SCENARIO (kịch bản tab 1 áp dụng khi mở trang), bản ĐÃ LƯU — kéo thử ở tab 1 mà chưa lưu thì tab 2 không đổi.
//    Kết quả kịch bản = planScenarioResult (tab 1 cũng gọi hàm này).
//  - Revenue: Target = Budget kỳ dòng Doanh thu của khối D (Budget năm × số tháng của kỳ ÷ 12); Actual = Actual kỳ khối D; Gap = Chênh lệch
//    khối D (Actual − Target); % đạt = Actual ÷ Target (Target 0 / chưa có → "—"). Bảng D dựng bằng buildPlanPnl như tab 1.
//  - Client theo Tier: Target = số khách từng Tier của kịch bản (khối A «Target Client»); Actual = khách có thu Dịch vụ trong kỳ theo Tier
//    (khối A «Actual Client»). Khoản thu Finance lỗi → Actual báo lỗi (như khối A).
//  - Profit Margin = Lợi nhuận Actual ÷ Doanh thu Actual (cột % Revenue dòng Lợi nhuận khối D). Ngưỡng = «Biên LN mục tiêu» của Cài đặt
//    Radar (ô trống → 30%). Đạt khi ≥ ngưỡng.
//  - Staff Cost = Lương + Bảo hiểm Actual khối D; thiếu 1 trong 2 nhóm (Tài chính chưa gán Nhóm CEO) → «Chưa có dữ liệu», không hiện 0.
//    Staff Cost/Revenue so «Budget nhân sự %» của Cài đặt Radar (ô trống → 30%). Đạt khi ≤ ngưỡng.
//  - Revenue = 0 → mọi % (Margin, Staff/Revenue, % đạt) = null ("—").
//  - Đã thu / Dự thu tiếp = dòng Tổng khối E (thu Dịch vụ, không gồm cọc). Biểu đồ Tiến độ thu tiền = PlanView.cashMonthly (cùng khoản thu).
//  - Biểu đồ Revenue theo tháng: Target tháng = Budget năm ÷ 12; Actual tháng = PlanActuals.revenueByMonth (cộng lại = Actual kỳ).

/** Ngưỡng % khi ô Cài đặt Radar trống / hỏng (spec mục 12). */
export const RADAR_DEFAULT_THRESHOLD_PCT = 30;

export const thresholdPctOf = (v: number | null | undefined): number =>
  typeof v === "number" && Number.isFinite(v) ? v : RADAR_DEFAULT_THRESHOLD_PCT;

/** Ô số của thẻ: có số · «Chưa có dữ liệu» (thiếu nguồn) · lỗi đọc Tài chính (chỉ khối đó báo lỗi). */
export type RadarCell = { kind: "value"; value: number } | { kind: "missing" } | { kind: "error" };

export interface RadarKpis {
  revenue: {
    /** Target kỳ; null = "—" (kỳ chưa có tháng nào). */
    target: number | null;
    actual: RadarCell;
    /** % đạt; null = "—". */
    pct: number | null;
    /** Actual − Target; null = "—". */
    gap: number | null;
  };
  clients: {
    target: Record<RadarTier, number>;
    targetTotal: number;
    /** null = không đọc được khoản thu Finance (báo lỗi). */
    actual: Record<RadarTier, number> | null;
    actualTotal: number | null;
  };
  margin: {
    profit: RadarCell;
    /** % Lợi nhuận / Doanh thu; null = "—". */
    pct: number | null;
    threshold: number;
    /** true = đạt ngưỡng; null = chưa so được. */
    ok: boolean | null;
    /** Nhóm CEO chưa gán (ghi chú như dòng Lợi nhuận khối D). */
    missingGroups: CeoGroup[];
  };
  staff: {
    cost: RadarCell;
    pct: number | null;
    threshold: number;
    ok: boolean | null;
    /** Budget kỳ Lương + Bảo hiểm (khối D); null = "—". */
    budget: number | null;
    missingGroups: CeoGroup[];
  };
  /** null = khối E báo lỗi. */
  cash: { received: number; expected: number; total: number } | null;
}

export interface RadarRevenuePoint {
  /** "YYYY-MM". */
  month: string;
  target: number | null;
  /** null = không đọc được Tài chính. */
  actual: number | null;
}

export interface RadarDashboard {
  period: RadarPeriod;
  year: number;
  /** Kịch bản số Target lấy từ (bản đã lưu; version 0 = chưa lưu lần nào, đang dùng số mặc định). */
  scenario: { kind: RadarScenarioKind; version: number; updatedAt: string | null };
  months: number;
  kpis: RadarKpis;
  charts: {
    /** null = không đọc được Tài chính (khối báo lỗi). Kỳ chưa có tháng nào → []. */
    revenueMonthly: RadarRevenuePoint[] | null;
    /** Client Mix theo Tier: Target / Actual (Actual null = lỗi khoản thu). */
    tierMix: { tier: RadarTier; target: number; actual: number | null }[];
    cashMonthly: RadarMonthly | null;
  };
}

const cellOf = (row: PlanPnlRow): RadarCell =>
  row.actual.kind === "value" ? { kind: "value", value: row.actual.value } : row.actual.kind === "missing" ? { kind: "missing" } : { kind: "error" };

/** Dựng toàn bộ số tab 2 từ dữ liệu tab 1. `kind` mặc định = kịch bản tab 1 áp dụng khi mở trang. */
export function buildRadarDashboard(view: PlanView, kind: RadarScenarioKind = PLAN_DEFAULT_SCENARIO): RadarDashboard {
  const radar = view.radar;
  const year = radar.scenario.year;
  const saved = view.scenarios[kind];
  const result = planScenarioResult(saved.inputs, radar.settings, year);
  const pnl = buildPlanPnl({ result, months: view.months, actuals: view.actuals });
  const row = (key: PlanPnlKey) => pnl.find((r) => r.key === key)!;

  const rev = row("REVENUE");
  const revenueActual = cellOf(rev);
  const revenueValue = revenueActual.kind === "value" ? revenueActual.value : null;

  const profit = row("PROFIT");
  const marginThreshold = thresholdPctOf(radar.settings.profitMarginTarget);
  const marginPct = profit.actualPct;

  const salary = row("SALARY");
  const insurance = row("INSURANCE");
  const staffThreshold = thresholdPctOf(radar.settings.headcountBudgetPct);
  const staffCost: RadarCell =
    !view.actuals
      ? { kind: "error" }
      : salary.actual.kind === "value" && insurance.actual.kind === "value"
        ? { kind: "value", value: salary.actual.value + insurance.actual.value }
        : { kind: "missing" };
  const staffPct = staffCost.kind === "value" ? ratioPct(staffCost.value, revenueValue) : null;
  const staffBudget = salary.budgetPeriod !== null && insurance.budgetPeriod !== null ? salary.budgetPeriod + insurance.budgetPeriod : null;

  const clientsActual = view.cashError ? null : { ...radar.clients.tiers };
  const target = { ...result.targetClients };

  const budgetYear = planBudgetYear(result).REVENUE;
  const months = periodRange(radar.period).months;
  const revenueMonthly: RadarRevenuePoint[] | null = view.actuals
    ? months.map((month) => ({ month, target: periodBudget(budgetYear, 1), actual: view.actuals!.revenueByMonth[month] ?? 0 }))
    : null;

  return {
    period: radar.period,
    year,
    scenario: { kind, version: saved.version, updatedAt: saved.updatedAt },
    months: view.months,
    kpis: {
      revenue: { target: rev.budgetPeriod, actual: revenueActual, pct: ratioPct(revenueValue, rev.budgetPeriod), gap: rev.diff },
      clients: {
        target,
        targetTotal: result.targetClientTotal,
        actual: clientsActual,
        actualTotal: clientsActual ? radar.clients.actual : null,
      },
      margin: {
        profit: cellOf(profit),
        pct: marginPct,
        threshold: marginThreshold,
        ok: marginPct === null ? null : marginPct >= marginThreshold,
        missingGroups: profit.missingGroups,
      },
      staff: {
        cost: staffCost,
        pct: staffPct,
        threshold: staffThreshold,
        ok: staffPct === null ? null : staffPct <= staffThreshold,
        budget: staffBudget,
        missingGroups: view.actuals ? [...view.actuals.missingGroups] : [],
      },
      cash: view.cashflow ? { received: view.cashflow.total.received, expected: view.cashflow.total.expected, total: view.cashflow.total.totalIn } : null,
    },
    charts: {
      revenueMonthly,
      tierMix: RADAR_TIERS.map((tier) => ({ tier, target: target[tier], actual: clientsActual ? clientsActual[tier] : null })),
      cashMonthly: view.cashMonthly,
    },
  };
}
