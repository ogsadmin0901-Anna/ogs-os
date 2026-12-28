import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { buildArApAging } from "@/lib/finance/finance-queries";
import { loadPlanView } from "@/lib/ceo/radar-server";
import { loadBudgets } from "@/lib/ceo/ceo-ops-server";
import { budgetsInScope, type OpsBudgetFact, type OpsQuery } from "@/lib/ceo/ceo-ops-model";
import {
  buildAgingChart,
  buildBudgetMonthly,
  buildCashKpis,
  buildCashMonthly,
  buildForecast,
  debtKpisOf,
  topCollect,
  topPay,
  type CashAgingPoint,
  type CashBankTxnFact,
  type CashBudgetPoint,
  type CashDebtKpis,
  type CashForecast,
  type CashKpis,
  type CashMonthPoint,
  type CashTopRow,
} from "@/lib/ceo/ceo-cash-model";

// Đọc dữ liệu phần mới của tab "Dòng tiền & Công nợ" (OGS-340): 6 KPI, 4 biểu đồ, Top 5. Server-only, KHÔNG "use server". CHỈ ĐỌC.
// Trang /ceo đã kiểm cổng CEO (canUseCeoRadar) + finance.view TRƯỚC khi gọi — người thiếu finance.view không đọc số tiền nào.
// Không viết luật thứ hai: Phải thu / Quá hạn / tuổi nợ / dự báo / Top 5 lấy từ buildArApAging (AR & AP Tracker của Finance); Đã thu / Dự thu
// dịch vụ lấy từ loadPlanView (khối E của Tab 1); Ngân sách theo tháng dùng đúng budgetsInScope của 2 thẻ. Lỗi đọc 1 nguồn → khối đó null
// (báo lỗi trong khối), các khối khác vẫn hiện.

const num = (v: Prisma.Decimal | number | bigint | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dbDay = (d: string) => new Date(`${d}T00:00:00.000Z`);
const ROW_CAP = 20000;
/** Hóa đơn có chặng thu tính là "cọc / thu hộ" trong Thực thu. */
const DEPOSIT_COLLECTION_TYPES = ["DEPOSIT", "COLLECTION_3388"] as const;

export interface CashDebtView extends CashDebtKpis {
  asOf: string;
  aging: CashAgingPoint[];
  forecast: CashForecast;
  topCollect: CashTopRow[];
  topPay: CashTopRow[];
}

export interface CashView {
  /** null = không đọc được giao dịch ngân hàng / sao kê (KPI tiền + biểu đồ Dòng tiền báo lỗi). */
  cash: { kpis: CashKpis; monthly: CashMonthPoint[] } | null;
  /** null = không đọc được AR & AP (Phải thu, Quá hạn, tuổi nợ, dự báo, Top 5 báo lỗi). */
  debt: CashDebtView | null;
  /** Đã thu / Dự thu tiếp dịch vụ của khối E Tab 1; null = khối E báo lỗi. */
  service: { received: number; expected: number } | null;
  /** Ngân sách duyệt / Đã chi theo tháng (cùng phạm vi 2 thẻ); [] khi kỳ không có ngân sách đã duyệt. */
  budget: CashBudgetPoint[];
}

function soft<T>(label: string, p: Promise<T>): Promise<T | null> {
  return p.catch((err: unknown) => {
    console.error(`[ceo-cash] không đọc được ${label}`, err);
    return null;
  });
}

/** Giao dịch ngân hàng trong kỳ + phần cọc / thu hộ đã nối của từng giao dịch Vào + số dư cuối tháng Finance nhập. */
async function loadCash(q: OpsQuery): Promise<{ kpis: CashKpis; monthly: CashMonthPoint[] }> {
  const { from, to, months } = q.period;
  if (from > to) return { kpis: buildCashKpis([], [], q.period), monthly: buildCashMonthly([], q.period) };
  const [txns, statements] = await Promise.all([
    db.finBankTransaction.findMany({
      where: { date: { gte: dbDay(from), lte: dbDay(to) } },
      select: {
        date: true,
        direction: true,
        amount: true,
        fee: true,
        feeVat: true,
        legs: { where: { invoice: { is: { revenueType: { in: [...DEPOSIT_COLLECTION_TYPES] } } } }, select: { amount: true } },
      },
      take: ROW_CAP,
    }),
    db.finBankMonthStatement.findMany({ where: { month: { in: [...months] } }, select: { month: true, closing: true } }),
  ]);
  if (txns.length >= ROW_CAP) console.warn(`[ceo-cash] chạm trần ${ROW_CAP} giao dịch — số có thể thiếu`);
  const facts: CashBankTxnFact[] = txns.map((t) => ({
    date: ymd(t.date),
    direction: t.direction,
    amount: num(t.amount),
    fee: num(t.fee),
    feeVat: num(t.feeVat),
    depositCollectionLegs: t.legs.reduce((s, l) => s + num(l.amount), 0),
  }));
  const st = statements.map((s) => ({ month: s.month, closing: s.closing === null ? null : num(s.closing) }));
  return { kpis: buildCashKpis(facts, st, q.period), monthly: buildCashMonthly(facts, q.period) };
}

/** AR & AP của Finance (tới hôm nay) → Phải thu, Quá hạn, tuổi nợ, dự báo, Top 5. `spendBudgets` = ngân sách đã duyệt của kỳ (mọi trạng thái HĐ). */
async function loadDebt(spendBudgets: readonly OpsBudgetFact[]): Promise<CashDebtView> {
  const view = await buildArApAging({ client: null, brand: null });
  // Hợp đồng của các khoản chi chưa trả (để mở đúng hợp đồng gốc) — chỉ đọc những khoản có thể lọt Top 5.
  const ids = view.ap.rows.map((r) => r.id);
  const links = ids.length
    ? await db.finExpense.findMany({ where: { id: { in: ids } }, select: { id: true, contractId: true } })
    : [];
  const contractOf = Object.fromEntries(links.map((l) => [l.id, l.contractId]));
  return {
    asOf: view.asOf,
    ...debtKpisOf(view.ar),
    aging: buildAgingChart(view.ar, view.ap),
    forecast: buildForecast(view.ar.rows, view.ap.rows),
    topCollect: topCollect(view.ar.rows),
    topPay: topPay(view.ap.rows, contractOf, spendBudgets),
  };
}

async function loadService(session: AuthSession, period: CeoPeriod): Promise<{ received: number; expected: number } | null> {
  const plan = await loadPlanView(session, period);
  return plan.cashflow ? { received: plan.cashflow.total.received, expected: plan.cashflow.total.expected } : null;
}

/**
 * Phần mới của tab (OGS-340). `cardBudgets` = ngân sách trang nạp cho 5 thẻ (loadOpsFacts) — biểu đồ Ngân sách dùng đúng các ngân sách đó
 * (truyền Promise để đọc song song với 5 thẻ).
 */
export async function loadCashView(
  session: AuthSession,
  period: CeoPeriod,
  q: OpsQuery,
  cardBudgets: Promise<readonly OpsBudgetFact[]>,
): Promise<CashView> {
  const spendBudgets = q.status === null ? cardBudgets : loadBudgets({ period: q.period, status: null });
  const [cash, debt, service, budgets] = await Promise.all([
    soft("giao dịch ngân hàng / sao kê", loadCash(q)),
    soft("AR & AP", spendBudgets.then((b) => loadDebt(b))),
    soft("khối E Tab 1", loadService(session, period)),
    cardBudgets,
  ]);
  const scoped = budgetsInScope({ budgets }, q);
  return { cash, debt, service, budget: scoped.length ? buildBudgetMonthly(scoped, q.period.months) : [] };
}
