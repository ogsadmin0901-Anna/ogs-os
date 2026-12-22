// Tab "Mục tiêu kinh doanh" của Tổng quan CEO — bộ 4 thẻ năm 2027 + "Insight nổi bật" (OGS-188, V6.3 CEO · 01). Luật THUẦN (không db):
// chọn mục tiêu theo năm đang xem, nhãn (Đạt / +n% / Giảm n điểm / Tăng n điểm / Chưa có), thanh tiến độ, điểm lệch, quy tiền, bình quân
// tháng, dòng insight; bỏ số tiền khi người xem không có finance.view. Loader: goal-business-server.ts (loadYearGoalCards).
// Test: ceo-goal-cards-model.test.ts.

import type { Ymd } from "@/lib/calendar-time";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { round1, type BizDirection, type BizSource, type BizUnit } from "@/lib/ceo/goal-business-model";

/** Năm đang xem của bộ thẻ (G1 — mockup + chú thích chốt 2027). Cần chọn năm thì làm ở việc khác. */
export const CEO_GOALS_YEAR = 2027;

export const GOAL_CARD_KEYS = ["revenue", "sellingCost", "staffCost", "profit"] as const;
export type GoalCardKey = (typeof GOAL_CARD_KEYS)[number];

/** Nguồn số của từng thẻ. */
export const GOAL_CARD_SOURCE: Readonly<Record<GoalCardKey, BizSource>> = {
  revenue: "FINANCE_REVENUE",
  sellingCost: "SELLING_COST_RATIO",
  staffCost: "STAFF_COST_RATIO",
  profit: "PROFIT_RATIO",
};

export const yearStart = (year: number): Ymd => `${year}-01-01`;
export const yearEnd = (year: number): Ymd => `${year}-12-31`;

// ---------- Chọn mục tiêu theo năm ----------

export interface YearGoalCandidate {
  source: BizSource;
  periodStart: Ymd | null;
  periodEnd: Ymd | null;
  updatedAt: Date;
}

/**
 * Mục tiêu của thẻ theo NĂM đang xem (thay pickCardGoal "kỳ chứa hôm nay" — lỗi "Chưa đặt mục tiêu" khi hôm nay còn năm 2026):
 * đúng nguồn, kỳ đo nằm trọn trong năm. Ưu tiên kỳ trọn năm (01/01–31/12), rồi mục tiêu sửa gần nhất. Không có → null.
 */
export function pickYearGoal<T extends YearGoalCandidate>(goals: readonly T[], source: BizSource, year: number): T | null {
  const from = yearStart(year);
  const to = yearEnd(year);
  const fullYear = (g: T) => g.periodStart === from && g.periodEnd === to;
  let best: T | null = null;
  for (const g of goals) {
    if (g.source !== source || !g.periodStart || !g.periodEnd || g.periodStart < from || g.periodEnd > to) continue;
    if (!best) {
      best = g;
      continue;
    }
    if (fullYear(g) !== fullYear(best)) {
      if (fullYear(g)) best = g;
      continue;
    }
    if (g.updatedAt.getTime() > best.updatedAt.getTime()) best = g;
  }
  return best;
}

// ---------- Nhãn ----------

/** Nhãn của thẻ — so ước tính năm trước với mục tiêu. */
export type GoalBadge =
  | { kind: "achieved" }
  /** Chưa nhập ước tính (Doanh thu: cả khi ước tính = 0) — xám, không tính Đạt, thanh trống. */
  | { kind: "missing" }
  /** Doanh thu: mức tăng cần đạt so với ước tính (cam). */
  | { kind: "growth"; pct: number }
  /** Thẻ "Tối đa" lệch: cần giảm n điểm % (cam). */
  | { kind: "reduce"; points: number }
  /** Thẻ "Tối thiểu" lệch: cần tăng n điểm % (đỏ). */
  | { kind: "raise"; points: number };

export type GoalTone = "green" | "orange" | "red" | "gray";

export function badgeTone(badge: GoalBadge): GoalTone {
  switch (badge.kind) {
    case "achieved":
      return "green";
    case "growth":
    case "reduce":
      return "orange";
    case "raise":
      return "red";
    default:
      return "gray";
  }
}

/**
 * Nhãn thẻ Doanh thu: ước tính trống hoặc 0 → "Chưa có" (không tính +n%); ước tính ≥ mục tiêu → Đạt; còn lại "+n%" = mức tăng cần đạt
 * so với ước tính, làm tròn 1 chữ số lẻ (10 tỷ → 17 tỷ = +70%).
 */
export function revenueBadge(target: number, estimate: number | null): GoalBadge {
  if (estimate === null || estimate <= 0) return { kind: "missing" };
  if (estimate >= target) return { kind: "achieved" };
  return { kind: "growth", pct: round1((target / estimate - 1) * 100) };
}

/**
 * Nhãn thẻ tỷ lệ (điểm %): ước tính trống → "Chưa có"; Tối đa (càng thấp càng tốt): ước tính ≤ mục tiêu → Đạt, ngược lại "Giảm n
 * điểm"; Tối thiểu (càng cao càng tốt): ước tính ≥ mục tiêu → Đạt, ngược lại "Tăng n điểm". Không có ngưỡng 5 điểm. Số 0 thật vẫn tính.
 */
export function ratioBadge(direction: BizDirection, target: number, estimate: number | null): GoalBadge {
  if (estimate === null) return { kind: "missing" };
  const gap = round1(direction === "LOWER_BETTER" ? estimate - target : target - estimate);
  if (gap <= 0) return { kind: "achieved" };
  return direction === "LOWER_BETTER" ? { kind: "reduce", points: gap } : { kind: "raise", points: gap };
}

// ---------- Thanh tiến độ ----------

export interface GoalProgress {
  /** Phần đã có (0–1). */
  ratio: number;
  /** Vạch dọc = mức mục tiêu (0–1). */
  target: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Doanh thu: ước tính so với mục tiêu — thang 0…max(mục tiêu, ước tính), vạch ở mục tiêu. Chưa có ước tính → thanh trống. */
export function revenueProgress(target: number, estimate: number | null): GoalProgress {
  if (estimate === null || estimate <= 0 || target <= 0) return { ratio: 0, target: 1 };
  const scale = Math.max(target, estimate);
  return { ratio: clamp01(estimate / scale), target: clamp01(target / scale) };
}

/** Thẻ tỷ lệ: ước tính trên thang 0–100% (G3), vạch ở mục tiêu. Chưa có ước tính → thanh trống. */
export function ratioProgress(target: number, estimate: number | null): GoalProgress {
  return { ratio: estimate === null ? 0 : clamp01(estimate / 100), target: clamp01(target / 100) };
}

// ---------- Quy tiền ----------

/** Số điểm % lệch × mục tiêu doanh thu, quy ra tiền, làm tròn đến đồng (5 điểm × 17 tỷ = 850.000.000). */
export const pointsToMoney = (points: number, revenueTarget: number): number => Math.round((points * revenueTarget) / 100);

/** Bình quân doanh thu mỗi tháng cần đạt = mục tiêu ÷ 12, làm tròn đến đồng (17 tỷ → 1.416.666.667). */
export const monthlyAverage = (target: number): number => Math.round(target / 12);

/** Điểm lệch / "+n%" (G2): tối đa 1 chữ số lẻ, bỏ ",0" — 4,5 (vi) / 4.5 (en); 70 → "70". */
export function formatOneDecimal(n: number, locale: BizLocale): string {
  return n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: 1 });
}

// ---------- Dữ liệu thẻ ----------

/** 1 mục tiêu đọc từ db (số thô — chưa ẩn). */
export interface YearGoalRow {
  id: string;
  unit: BizUnit | null;
  direction: BizDirection;
  target: number | null;
  priorYearEstimate: number | null;
}

/** Thẻ đã tính sẵn theo quyền người xem. moneyHidden → target / estimate / recorded = null (dữ liệu không chứa số tiền). */
export interface GoalCardView {
  key: GoalCardKey;
  /** null = "Chưa đặt mục tiêu". */
  goalId: string | null;
  unit: BizUnit | null;
  direction: BizDirection;
  target: number | null;
  estimate: number | null;
  moneyHidden: boolean;
  badge: GoalBadge | null;
  progress: GoalProgress | null;
  /** Chỉ thẻ Doanh thu: doanh thu đã ghi nhận trong năm (hóa đơn Doanh thu trước VAT); null = không có quyền / chưa có mục tiêu. */
  recorded: number | null;
}

export interface GoalInsightView {
  key: GoalCardKey;
  tone: GoalTone;
  goalId: string;
  /** Thẻ tỷ lệ: số điểm lệch. */
  points: number | null;
  /** Doanh thu: bình quân tháng; tỷ lệ: điểm × mục tiêu doanh thu. null = không có quyền xem tiền / chưa có mục tiêu doanh thu. */
  amount: number | null;
  /** Số tiền bị ẩn vì người xem không có finance.view. */
  moneyHidden: boolean;
}

export interface YearGoalsData {
  year: number;
  cards: GoalCardView[];
  insights: GoalInsightView[];
}

export interface YearGoalsInput {
  year: number;
  goals: Readonly<Record<GoalCardKey, YearGoalRow | null>>;
  /** Doanh thu đã ghi nhận trong năm (null = không đọc được — không có quyền). */
  recordedRevenue: number | null;
  canViewMoney: boolean;
}

const isHidden = (unit: BizUnit | null, canViewMoney: boolean) => unit === "VND" && !canViewMoney;

function cardOf(key: GoalCardKey, row: YearGoalRow | null, input: YearGoalsInput): GoalCardView {
  const base = { key, recorded: null };
  if (!row || row.target === null) {
    return { ...base, goalId: row?.id ?? null, unit: row?.unit ?? null, direction: row?.direction ?? "HIGHER_BETTER", target: null, estimate: null, moneyHidden: false, badge: null, progress: null };
  }
  const hidden = isHidden(row.unit, input.canViewMoney);
  const revenue = key === "revenue";
  const badge = revenue ? revenueBadge(row.target, row.priorYearEstimate) : ratioBadge(row.direction, row.target, row.priorYearEstimate);
  const progress = revenue ? revenueProgress(row.target, row.priorYearEstimate) : ratioProgress(row.target, row.priorYearEstimate);
  return {
    ...base,
    goalId: row.id,
    unit: row.unit,
    direction: row.direction,
    target: hidden ? null : row.target,
    estimate: hidden ? null : row.priorYearEstimate,
    moneyHidden: hidden,
    badge,
    progress,
    recorded: revenue && !hidden ? input.recordedRevenue : null,
  };
}

/**
 * Bộ 4 thẻ + insight. Mỗi thẻ lệch (nhãn +n% / Giảm / Tăng) sinh 1 dòng: Doanh thu = bình quân tháng cần đạt; tỷ lệ = điểm lệch × mục
 * tiêu doanh thu. Thẻ Đạt / "Chưa có" / chưa đặt mục tiêu: không sinh dòng. Nhãn % vẫn tính khi người xem không có finance.view (chỉ ẩn tiền).
 */
export function buildYearGoals(input: YearGoalsInput): YearGoalsData {
  const cards = GOAL_CARD_KEYS.map((k) => cardOf(k, input.goals[k], input));
  const revenueRow = input.goals.revenue;
  const revenueTarget = revenueRow && revenueRow.target !== null ? revenueRow.target : null;
  const revenueMoneyHidden = isHidden(revenueRow?.unit ?? "VND", input.canViewMoney);
  const insights: GoalInsightView[] = [];
  for (const card of cards) {
    const badge = card.badge;
    if (!badge || !card.goalId || badge.kind === "achieved" || badge.kind === "missing") continue;
    const row = input.goals[card.key]!;
    if (badge.kind === "growth") {
      insights.push({
        key: card.key,
        tone: badgeTone(badge),
        goalId: card.goalId,
        points: null,
        amount: card.moneyHidden || row.target === null ? null : monthlyAverage(row.target),
        moneyHidden: card.moneyHidden,
      });
      continue;
    }
    insights.push({
      key: card.key,
      tone: badgeTone(badge),
      goalId: card.goalId,
      points: badge.points,
      amount: revenueMoneyHidden || revenueTarget === null ? null : pointsToMoney(badge.points, revenueTarget),
      moneyHidden: revenueMoneyHidden,
    });
  }
  return { year: input.year, cards, insights };
}
