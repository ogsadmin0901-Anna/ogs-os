import { canHaveCeoGroup, countsAsRevenue, type CeoGroup } from "@/lib/finance/finance-catalog";
import { pnlLineOfExpense } from "@/lib/finance/pnl-model";
import {
  RADAR_SCENARIO_KINDS,
  computeScenario,
  grossAmount,
  periodRange,
  ratioPct,
  stableJson,
  type RadarCashItem,
  type RadarMonthly,
  type RadarPeriod,
  type RadarScenarioInputs,
  type RadarScenarioKind,
  type RadarScenarioResult,
  type RadarSettings,
  type RadarTier,
  type RadarView,
} from "@/lib/ceo/radar-model";

// Tab 1 «Mục tiêu kinh doanh» của CEO Command Center (OGS-338) — luật THUẦN (không DB, không giờ hệ thống). Test: radar-plan-model.test.ts.
// Đọc DB + kiểm quyền: radar-server.ts (loadPlanView). Giao diện: src/components/ceo/radar/plan-*.tsx.
//
// Khối D · P&L Summary — Hạng mục: Doanh thu · Lương · Bảo hiểm · Commission · Chi phí trực tiếp · Chi phí khác · Lợi nhuận.
//  - Budget năm = kịch bản đang áp dụng (mặc định Base) + thông số đang kéo (computeScenario — đổi ngay khi kéo, chưa cần lưu):
//      Doanh thu = Revenue năm; Lương = (lương gross + tháng 13 phân bổ) × 12; Bảo hiểm = BH công ty đóng × 12; Commission = commission đã
//      chia; Chi phí trực tiếp = Direct Expense; Chi phí khác = công đoàn / chi khác × 12; Lợi nhuận = Profit của kịch bản (cộng / trừ
//      các dòng trên ra đúng số này). Không dùng Kế hoạch Finance (FinPlanLine).
//  - Budget kỳ = Budget năm × số tháng của kỳ ÷ 12 (model tính theo tháng đều nhau, không có số riêng từng tháng). Kỳ chưa có tháng nào
//    (YTD năm chưa tới) → "—".
//  - CƠ SỞ TIỀN: Budget (computeScenario) là tiền GỒM VAT, PIT → Actual cũng quy về GỒM VAT (= tiền trước VAT của P&L Finance + VAT
//    của từng chứng từ, grossAmount) để Chênh lệch so cùng cơ sở. Lương / Bảo hiểm không chịu VAT → lấy đúng tiền trước VAT (VAT% nhập
//    trên khoản chi lương bị bỏ qua) nên vẫn khớp từng đồng báo cáo P&L Finance (AC4).
//  - Actual kỳ = ĐÚNG luật lọc của báo cáo P&L Finance (pnl-model.ts): Doanh thu = hoá đơn loại Dịch vụ có ngày hoá đơn trong kỳ;
//    khoản chi trong kỳ, bỏ Sub-category "Ghi P&L = Không" (334, 3383…). Khoản chi chia dòng: Sub-category Payroll gán Nhóm CEO
//    Lương / Bảo hiểm → Lương / Bảo hiểm; còn lại theo dòng P&L (pnlLineOfExpense): Chi phí trực tiếp → Chi phí trực tiếp; nhân sự chưa
//    gán nhóm, bán hàng, G&A → Chi phí khác. Lợi nhuận = Doanh thu − mọi khoản chi (= PBT của báo cáo P&L).
//  - Chưa có Sub-category nào gán Lương (hoặc Bảo hiểm) → ô Actual đó "Chưa có dữ liệu" (không phải 0), Lợi nhuận vẫn tính và ghi chú
//    "thiếu Lương / Bảo hiểm". Commission chưa có nguồn Actual → "Chưa có dữ liệu".
//  - % Revenue = hạng mục ÷ Doanh thu của cùng cột; Doanh thu = 0 → "—". Chênh lệch = Actual − Budget kỳ (thiếu 1 bên → "—").
//
// Khối E · Client Cashflow — mỗi khách đúng 1 dòng (gộp mọi hợp đồng / brand), tiền GỒM VAT, PIT:
//  - Doanh thu ghi nhận = hoá đơn loại Dịch vụ có ngày hoá đơn trong kỳ. Cọc / Thu hộ = hoá đơn loại Đặt cọc / Thu hộ trong kỳ — cột riêng,
//    KHÔNG cộng vào Doanh thu ghi nhận / Đã thu.
//  - Đã thu / Dự thu tiếp = khoản thu Dịch vụ của CEO Radar trong kỳ (cùng số khối A): đã thu = chặng về OGS; dự thu = phần còn phải thu
//    của hoá đơn chưa thu đủ (đặt vào tháng của hạn thanh toán). Tổng thu dự kiến = Đã thu + Dự thu tiếp.
//  - Đã chi / Dự chi tiếp = khoản chi GẮN HỢP ĐỒNG của khách (khách = khách của dự án của hợp đồng), ngày chi trong kỳ: đã nối giao dịch NH
//    chiều Ra (tới hôm nay) → Đã chi, chưa nối → Dự chi tiếp. Khoản chi không gắn hợp đồng không vào E (vẫn vào D).
//  - Khoản không suy ra được khách → 1 dòng "Chưa gắn khách" cuối bảng (để tổng khớp).

// ---------- Kịch bản (Mô phỏng 01–03) ----------

export interface PlanScenario {
  kind: RadarScenarioKind;
  /** 0 = chưa lưu lần nào (đang dùng số của Base / số mặc định). */
  version: number;
  updatedAt: string | null;
  inputs: RadarScenarioInputs;
}

/** Mô phỏng 01 = Base, 02 = Conservative, 03 = Growth. */
export const PLAN_SCENARIO_NO: Record<RadarScenarioKind, string> = { BASE: "01", CONSERVATIVE: "02", GROWTH: "03" };

/**
 * Kịch bản đang áp dụng khi mở tab 1 (chưa bấm / kéo gì) — OGS-339: tab 2 «CEO Radar» lấy đúng kịch bản này, bản ĐÃ LƯU, để số khớp tab 1.
 * Đổi kịch bản mặc định của tab 1 → tab 2 đổi theo (cùng hằng số).
 */
export const PLAN_DEFAULT_SCENARIO: RadarScenarioKind = "BASE";

/** Target năm (Cài đặt Radar) của năm kịch bản; chưa đặt → null. */
export const planYearTarget = (targets: Readonly<Record<string, number>>, year: number): number | null =>
  typeof targets[String(year)] === "number" ? targets[String(year)] : null;

/**
 * Kết quả 1 kịch bản trên tab 1 / tab 2 (OGS-339 — 1 hàm cho cả 2 tab): computeScenario với BH + target năm của Cài đặt Radar.
 * Tab 1 truyền bản đang kéo; tab 2 truyền bản đã lưu của PLAN_DEFAULT_SCENARIO.
 */
export function planScenarioResult(
  inputs: RadarScenarioInputs,
  settings: { insurance: RadarSettings["insurance"]; targets: Readonly<Record<string, number>> },
  year: number,
): RadarScenarioResult {
  return computeScenario(inputs, settings.insurance, planYearTarget(settings.targets, year));
}

/**
 * 3 kịch bản của năm từ các dòng đã lưu. Kịch bản chưa lưu → lấy thông số Base (version 0) để CEO chỉnh rồi lưu thành kịch bản riêng.
 */
export function planScenariosOf(
  rows: readonly { kind: string; version: number; updatedAt: string | null; inputs: RadarScenarioInputs }[],
  base: RadarScenarioInputs,
): Record<RadarScenarioKind, PlanScenario> {
  const out = {} as Record<RadarScenarioKind, PlanScenario>;
  for (const kind of RADAR_SCENARIO_KINDS) {
    const row = rows.find((r) => r.kind === kind);
    out[kind] = row
      ? { kind, version: row.version, updatedAt: row.updatedAt, inputs: row.inputs }
      : { kind, version: 0, updatedAt: null, inputs: base };
  }
  return out;
}

/** Kịch bản có thay đổi chưa lưu không. */
export const scenarioDirty = (saved: RadarScenarioInputs, draft: RadarScenarioInputs): boolean => stableJson(saved) !== stableJson(draft);

// ---------- Khối D · P&L Summary ----------

export const PLAN_PNL_KEYS = ["REVENUE", "SALARY", "INSURANCE", "COMMISSION", "DIRECT", "OTHER", "PROFIT"] as const;
export type PlanPnlKey = (typeof PLAN_PNL_KEYS)[number];
/** Dòng chi phí (Chênh lệch dương là xấu). */
export const PLAN_COST_KEYS: ReadonlySet<PlanPnlKey> = new Set<PlanPnlKey>(["SALARY", "INSURANCE", "COMMISSION", "DIRECT", "OTHER"]);

export interface PlanExpenseFact {
  /** Tiền trước VAT (như báo cáo P&L Finance). */
  amountExVat: number;
  /** VAT% của khoản chi (bỏ qua với Lương / Bảo hiểm — không chịu VAT). */
  vatRate: number;
  /** Category của khoản chi (fincat_*); null = khoản chi cũ. */
  categoryId: string | null;
  hasContract: boolean;
  /** OGS-446: mã Cost Center (Payroll chưa gán nhóm CEO của CC01 → Chi phí trực tiếp, như tab P&L). Thiếu = không biết. */
  ccCode?: string | null;
  /** Nhóm CEO của Sub-category (chỉ tính khi Sub-category thuộc Payroll). */
  ceoGroup: CeoGroup | null;
  /** Category của Sub-category (để chắc Sub-category thuộc Payroll). */
  subCategoryCategoryId: string | null;
}

export interface PlanActualFacts {
  /** Doanh thu Dịch vụ GỒM VAT trong kỳ (đã lọc ở máy chủ như báo cáo P&L — xem revenueGrossOf). */
  revenue: number;
  /** Khoản chi trong kỳ đã bỏ Sub-category "Ghi P&L = Không". */
  expenses: readonly PlanExpenseFact[];
  /** Nhóm CEO đã có ít nhất 1 Sub-category Payroll được gán. */
  assignedGroups: readonly CeoGroup[];
  /** Doanh thu theo tháng "YYYY-MM" (cộng lại = revenue — revenueOfDays). Thiếu → {}. */
  revenueByMonth?: Readonly<Record<string, number>>;
}

export interface PlanActuals {
  revenue: number;
  /** Doanh thu Dịch vụ gồm VAT theo tháng "YYYY-MM" (tháng không có → không có khoá). OGS-339: biểu đồ tab 2. */
  revenueByMonth: Record<string, number>;
  /** null = chưa có Sub-category nào gán Lương → "Chưa có dữ liệu". */
  salary: number | null;
  insurance: number | null;
  direct: number;
  other: number;
  expenseTotal: number;
  profit: number;
  /** Nhóm chưa gán (ghi chú ở dòng Lợi nhuận). */
  missingGroups: CeoGroup[];
}

/** Nhóm CEO của 1 khoản chi: chỉ khi Sub-category thuộc Payroll và nhóm đã gán. */
function groupOfExpense(e: PlanExpenseFact, assigned: ReadonlySet<CeoGroup>): CeoGroup | null {
  if (!e.ceoGroup || !canHaveCeoGroup(e.subCategoryCategoryId)) return null;
  return assigned.has(e.ceoGroup) ? e.ceoGroup : null;
}

/** Tổng gồm VAT từ tổng tiền trước VAT theo từng mức VAT% (máy chủ groupBy vatRate). */
export function revenueGrossOf(groups: readonly { amountExVat: number; vatRate: number }[]): number {
  return groups.reduce((sum, g) => sum + grossAmount(g.amountExVat, g.vatRate), 0);
}

/** Gộp tiền trước VAT theo mức VAT% (để quy gồm VAT 1 lần mỗi mức — như revenueGrossOf). */
function sumByVat(rows: readonly { amountExVat: number; vatRate: number }[]): { amountExVat: number; vatRate: number }[] {
  const m = new Map<number, number>();
  for (const r of rows) m.set(r.vatRate, (m.get(r.vatRate) ?? 0) + r.amountExVat);
  return [...m.entries()].map(([vatRate, amountExVat]) => ({ amountExVat, vatRate }));
}

/**
 * Doanh thu Dịch vụ gồm VAT của kỳ + từng tháng (OGS-339 — biểu đồ Revenue Target vs Actual của tab 2) từ các nhóm (ngày hoá đơn, VAT%)
 * máy chủ đọc. Tổng = ĐÚNG cách tính khối D trước đây (gộp theo VAT% rồi quy gồm VAT — revenueGrossOf). Từng tháng quy gồm VAT riêng nên
 * có thể lệch vài đồng do làm tròn → phần lệch dồn vào tháng cuối có doanh thu để cộng các tháng = đúng tổng.
 */
export function revenueOfDays(rows: readonly { date: string | null; amountExVat: number; vatRate: number }[]): {
  total: number;
  byMonth: Record<string, number>;
} {
  const total = revenueGrossOf(sumByVat(rows));
  const perMonth = new Map<string, { amountExVat: number; vatRate: number }[]>();
  for (const r of rows) {
    if (!r.date) continue;
    const ym = r.date.slice(0, 7);
    const list = perMonth.get(ym) ?? [];
    list.push(r);
    perMonth.set(ym, list);
  }
  const byMonth: Record<string, number> = {};
  for (const [ym, list] of [...perMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) byMonth[ym] = revenueGrossOf(sumByVat(list));
  const months = Object.keys(byMonth);
  if (months.length) {
    const residual = total - months.reduce((s, ym) => s + byMonth[ym], 0);
    byMonth[months[months.length - 1]] += residual;
  }
  return { total, byMonth };
}

/** Actual gồm VAT (cùng cơ sở với Budget). Lương / Bảo hiểm luôn trước VAT. */
export function planActualsOf(f: PlanActualFacts): PlanActuals {
  const assigned = new Set(f.assignedGroups);
  let salary = 0;
  let insurance = 0;
  let direct = 0;
  let other = 0;
  for (const e of f.expenses) {
    const g = groupOfExpense(e, assigned);
    if (g === "SALARY") salary += e.amountExVat;
    else if (g === "INSURANCE") insurance += e.amountExVat;
    else if (pnlLineOfExpense(e) === "COGS") direct += grossAmount(e.amountExVat, e.vatRate);
    else other += grossAmount(e.amountExVat, e.vatRate);
  }
  const expenseTotal = salary + insurance + direct + other;
  return {
    revenue: f.revenue,
    revenueByMonth: { ...(f.revenueByMonth ?? {}) },
    salary: assigned.has("SALARY") ? salary : null,
    insurance: assigned.has("INSURANCE") ? insurance : null,
    direct,
    other,
    expenseTotal,
    profit: f.revenue - expenseTotal,
    missingGroups: (["SALARY", "INSURANCE"] as const).filter((g) => !assigned.has(g)),
  };
}

/** Budget năm theo hạng mục từ kết quả kịch bản. */
export function planBudgetYear(r: RadarScenarioResult): Record<PlanPnlKey, number | null> {
  return {
    REVENUE: r.revenueYear,
    SALARY: (r.grossMonthly + r.month13Monthly) * 12,
    INSURANCE: r.insuranceMonthly * 12,
    COMMISSION: r.commissionYear,
    DIRECT: r.directExpenseYear,
    OTHER: r.unionOtherMonthly * 12,
    PROFIT: r.profit,
  };
}

/** Budget kỳ = Budget năm × số tháng ÷ 12; không có số năm / kỳ chưa có tháng nào → null ("—"). */
export function periodBudget(yearValue: number | null, months: number): number | null {
  if (yearValue === null || !Number.isFinite(yearValue) || months <= 0) return null;
  return (yearValue * months) / 12;
}

/** Actual theo hạng mục; null = "Chưa có dữ liệu". */
export function planActualOf(key: PlanPnlKey, a: PlanActuals): number | null {
  switch (key) {
    case "REVENUE":
      return a.revenue;
    case "SALARY":
      return a.salary;
    case "INSURANCE":
      return a.insurance;
    case "COMMISSION":
      return null;
    case "DIRECT":
      return a.direct;
    case "OTHER":
      return a.other;
    case "PROFIT":
      return a.profit;
  }
}

export interface PlanPnlRow {
  key: PlanPnlKey;
  cost: boolean;
  /** null = model không có số → "—". */
  budgetYear: number | null;
  /** % Revenue của Budget năm; null → "—". */
  budgetYearPct: number | null;
  budgetPeriod: number | null;
  /** "missing" = Chưa có dữ liệu; "error" = không đọc được Finance (khối báo lỗi). */
  actual: { kind: "value"; value: number } | { kind: "missing" } | { kind: "error" };
  actualPct: number | null;
  /** Actual − Budget kỳ; null → "—". */
  diff: number | null;
  /** Dòng Lợi nhuận: nhóm chưa gán (ghi chú "thiếu Lương / Bảo hiểm"). */
  missingGroups: CeoGroup[];
}

/** Bảng khối D. `actuals` = null khi không đọc được Finance (Budget vẫn hiện, Actual báo lỗi). */
export function buildPlanPnl(input: { result: RadarScenarioResult; months: number; actuals: PlanActuals | null }): PlanPnlRow[] {
  const year = planBudgetYear(input.result);
  const a = input.actuals;
  const revenueYear = year.REVENUE;
  return PLAN_PNL_KEYS.map((key) => {
    const budgetYear = year[key];
    const budgetPeriod = periodBudget(budgetYear, input.months);
    const value = a ? planActualOf(key, a) : null;
    const actual: PlanPnlRow["actual"] = !a ? { kind: "error" } : value === null ? { kind: "missing" } : { kind: "value", value };
    return {
      key,
      cost: PLAN_COST_KEYS.has(key),
      budgetYear,
      budgetYearPct: ratioPct(budgetYear, revenueYear),
      budgetPeriod,
      actual,
      actualPct: a && value !== null ? ratioPct(value, a.revenue) : null,
      diff: value !== null && budgetPeriod !== null ? value - budgetPeriod : null,
      missingGroups: key === "PROFIT" && a ? a.missingGroups : [],
    };
  });
}

// ---------- Khối E · Client Cashflow ----------

export interface CashflowInvoiceFact {
  customerId: string | null;
  customerName: string | null;
  /** FinRevenueType. */
  revenueType: string;
  /** Ngày hoá đơn "YYYY-MM-DD"; null → không vào kỳ nào. */
  issueDate: string | null;
  /** ₫ gồm VAT. */
  gross: number;
}

export interface CashflowExpenseFact {
  customerId: string | null;
  customerName: string | null;
  date: string;
  /** ₫ gồm VAT. */
  gross: number;
  /** OGS-403: ₫ đã thanh toán tới hôm nay = Σ đợt chi (Ngày chi ≤ hôm nay) — trả nhiều đợt: phần đã trả vào "Đã chi", phần còn lại "Sẽ chi". */
  paid: number;
}

export interface CashflowAmounts {
  recognized: number;
  received: number;
  expected: number;
  totalIn: number;
  spent: number;
  toSpend: number;
  totalOut: number;
  deposit: number;
  collection: number;
}

export interface ClientCashflowRow extends CashflowAmounts {
  /** null = dòng "Chưa gắn khách". */
  customerId: string | null;
  name: string | null;
  brands: string[];
  /** Tier của khối A (theo thu Dịch vụ bình quân tháng trong kỳ); null = chưa phân loại. */
  tier: RadarTier | null;
}

export interface ClientCashflow {
  rows: ClientCashflowRow[];
  total: CashflowAmounts;
}

const ZERO: CashflowAmounts = { recognized: 0, received: 0, expected: 0, totalIn: 0, spent: 0, toSpend: 0, totalOut: 0, deposit: 0, collection: 0 };
const AMOUNT_KEYS = Object.keys(ZERO) as (keyof CashflowAmounts)[];
const inRange = (d: string | null, from: string, to: string) => d !== null && d >= from && d <= to;

export function buildClientCashflow(input: {
  period: RadarPeriod;
  invoices: readonly CashflowInvoiceFact[];
  expenses: readonly CashflowExpenseFact[];
  cashItems: readonly RadarCashItem[];
  /** customerId → tên brand (đã sắp). */
  brands: Readonly<Record<string, readonly string[]>>;
  /** customerId → Tier (khối A). */
  tiers: Readonly<Record<string, RadarTier>>;
}): ClientCashflow {
  const { from, to } = periodRange(input.period);
  const rows = new Map<string, { name: string | null; amounts: CashflowAmounts }>();
  const NO_CUSTOMER = "";
  const add = (id: string | null, name: string | null, key: keyof CashflowAmounts, amount: number) => {
    if (!amount) return;
    const k = id ?? NO_CUSTOMER;
    const row = rows.get(k) ?? { name: null, amounts: { ...ZERO } };
    if (!row.name && name) row.name = name;
    row.amounts[key] += amount;
    rows.set(k, row);
  };

  for (const i of input.invoices) {
    if (!inRange(i.issueDate, from, to)) continue;
    if (countsAsRevenue(i.revenueType)) add(i.customerId, i.customerName, "recognized", i.gross);
    else if (i.revenueType === "DEPOSIT") add(i.customerId, i.customerName, "deposit", i.gross);
    else if (i.revenueType === "COLLECTION_3388") add(i.customerId, i.customerName, "collection", i.gross);
  }
  for (const c of input.cashItems) {
    if (c.kind !== "SERVICE" || !inRange(c.date, from, to)) continue;
    add(c.customerId, c.customerName, c.status === "RECEIVED" ? "received" : "expected", c.amount);
  }
  for (const e of input.expenses) {
    if (!inRange(e.date, from, to)) continue;
    const spent = Math.min(Math.max(0, e.paid), e.gross);
    add(e.customerId, e.customerName, "spent", spent);
    add(e.customerId, e.customerName, "toSpend", e.gross - spent);
  }

  const total: CashflowAmounts = { ...ZERO };
  const list: ClientCashflowRow[] = [...rows.entries()].map(([k, r]) => {
    const a = r.amounts;
    a.totalIn = a.received + a.expected;
    a.totalOut = a.spent + a.toSpend;
    for (const key of AMOUNT_KEYS) total[key] += a[key];
    const customerId = k === NO_CUSTOMER ? null : k;
    return {
      customerId,
      name: r.name,
      brands: customerId ? [...(input.brands[customerId] ?? [])] : [],
      tier: customerId ? (input.tiers[customerId] ?? null) : null,
      ...a,
    };
  });
  list.sort((x, y) => {
    if ((x.customerId === null) !== (y.customerId === null)) return x.customerId === null ? 1 : -1;
    return y.totalIn - x.totalIn || y.recognized - x.recognized || (x.name ?? "").localeCompare(y.name ?? "", "vi");
  });
  return { rows: list, total };
}

/** customerId → Tier từ danh sách khách của khối A. */
export const tiersOf = (clients: RadarView["clients"]): Record<string, RadarTier> =>
  Object.fromEntries(clients.rows.map((r) => [r.id, r.tier]));

// ---------- Màn tab 1 (máy chủ trả về) ----------

export interface PlanView {
  radar: RadarView;
  /** true = không đọc được khoản thu Finance của Radar: số thực tế ở A trống + báo lỗi trong khối A, E báo lỗi; thông số / Budget vẫn chạy. */
  cashError: boolean;
  /** 3 kịch bản của năm đang chọn (Mô phỏng 01–03). */
  scenarios: Record<RadarScenarioKind, PlanScenario>;
  /** Số tháng của kỳ đang chọn (Budget kỳ = Budget năm × số tháng ÷ 12). */
  months: number;
  /** null = không đọc được Finance (khối D báo lỗi, khối khác vẫn hiện). */
  actuals: PlanActuals | null;
  /** null = không đọc được Finance (khối E báo lỗi). */
  cashflow: ClientCashflow | null;
  /**
   * OGS-339 (biểu đồ Tiến độ thu tiền của tab 2): Đã thu / Dự thu tiếp theo tháng — CÙNG khoản thu Dịch vụ của khối E (buildMonthly chỉ
   * khoản Dịch vụ) nên cộng lại = Đã thu / Dự thu tiếp của E. null khi E báo lỗi.
   */
  cashMonthly: RadarMonthly | null;
}
