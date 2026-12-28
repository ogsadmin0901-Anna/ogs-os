import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { buildArApAging } from "@/lib/finance/finance-queries";
import { customersOfInvoices, loadPlanView } from "@/lib/ceo/radar-server";
import { loadBudgets } from "@/lib/ceo/ceo-ops-server";
import type { OpsBudgetFact, OpsQuery } from "@/lib/ceo/ceo-ops-model";
import type { AgingRow } from "@/lib/finance/finance-formulas";
import {
  buildAgingChart,
  buildCashKpis,
  buildCashMonthly,
  buildClientDebt,
  buildForecast,
  buildPending,
  debtKpisOf,
  openingMonthOf,
  topPay,
  type CashAgingPoint,
  type CashBankTxnFact,
  type CashClientDebt,
  type CashCustomerRef,
  type CashDebtKpis,
  type CashForecast,
  type CashKpis,
  type CashMonthPoint,
  type CashPendingRow,
  type CashTopRow,
} from "@/lib/ceo/ceo-cash-model";

// Đọc dữ liệu phần mới của tab "Dòng tiền & Công nợ" (OGS-340 → OGS-361 dựng lại theo mockup): banner + 4 thẻ số, Cashflow theo tháng, AR
// Aging, dự báo 30/60/90, Chờ xử lý, Công nợ theo khách, Top 5 cần chi. Server-only, KHÔNG "use server". CHỈ ĐỌC.
// Trang /ceo đã kiểm cổng CEO (canUseCeoRadar) + finance.view TRƯỚC khi gọi — người thiếu finance.view không đọc số tiền nào.
// Không viết luật thứ hai: Phải thu / Quá hạn / tuổi nợ / dự báo / Top 5 lấy từ buildArApAging (AR & AP Tracker của Finance); Đã thu / Dự thu
// dịch vụ (tổng + theo khách) lấy từ loadPlanView (khối E của Tab 1). Lỗi đọc 1 nguồn → khối đó null (báo lỗi trong khối), các khối khác
// vẫn hiện.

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
  topPay: CashTopRow[];
  /** OGS-361: hóa đơn / khoản chi quá hạn hoặc đến hạn trong 7 ngày (tối đa 6). */
  pending: CashPendingRow[];
  /** OGS-361: Top 5 khách theo công nợ (Đã thu lấy từ khối E — null khi E lỗi). */
  clients: CashClientDebt;
}

export interface CashService {
  received: number;
  expected: number;
  /** Đã thu trong kỳ theo khách (khối E; dòng "Chưa gắn khách" không có). */
  receivedByCustomer: Record<string, number>;
}

export interface CashView {
  /** null = không đọc được giao dịch ngân hàng / sao kê (KPI tiền + biểu đồ Dòng tiền báo lỗi). */
  cash: { kpis: CashKpis; monthly: CashMonthPoint[] } | null;
  /** null = không đọc được AR & AP (Phải thu, Quá hạn, tuổi nợ, dự báo, Top 5 báo lỗi). */
  debt: CashDebtView | null;
  /** Đã thu / Dự thu tiếp dịch vụ của khối E Tab 1; null = khối E báo lỗi. */
  service: CashService | null;
}

function soft<T>(label: string, p: Promise<T>): Promise<T | null> {
  return p.catch((err: unknown) => {
    console.error(`[ceo-cash] không đọc được ${label}`, err);
    return null;
  });
}

/** Giao dịch ngân hàng trong kỳ + phần cọc / thu hộ đã nối của từng giao dịch Vào + số dư cuối tháng Finance nhập (các tháng của kỳ + tháng
 * liền trước cho Số dư đầu kỳ). */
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
    db.finBankMonthStatement.findMany({
      where: { month: { in: [...months, ...[openingMonthOf(q.period)].filter((m): m is string => !!m)] } },
      select: { month: true, closing: true },
    }),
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

type DebtBase = Omit<CashDebtView, "clients"> & { arRows: AgingRow[]; customerOf: Record<string, CashCustomerRef | null> };

/**
 * AR & AP của Finance (tới hôm nay) → Phải thu, Quá hạn, tuổi nợ, dự báo, Chờ xử lý, Top 5 cần chi + khách của từng hóa đơn phải thu (để gom
 * theo khách). `spendBudgets` = ngân sách đã duyệt của kỳ (mọi trạng thái HĐ).
 */
async function loadDebt(spendBudgets: readonly OpsBudgetFact[]): Promise<DebtBase> {
  const view = await buildArApAging({ client: null, brand: null });
  // Hợp đồng của các khoản chi chưa trả (để mở đúng hợp đồng gốc) + khách của các hóa đơn còn nợ.
  const ids = view.ap.rows.map((r) => r.id);
  const [links, customerOf] = await Promise.all([
    ids.length ? db.finExpense.findMany({ where: { id: { in: ids } }, select: { id: true, contractId: true } }) : Promise.resolve([]),
    customersOfInvoices(view.ar.rows.map((r) => r.id)),
  ]);
  const contractOf = Object.fromEntries(links.map((l) => [l.id, l.contractId]));
  return {
    asOf: view.asOf,
    ...debtKpisOf(view.ar),
    aging: buildAgingChart(view.ar, view.ap),
    forecast: buildForecast(view.ar.rows, view.ap.rows),
    topPay: topPay(view.ap.rows, contractOf, spendBudgets),
    pending: buildPending(view.ar.rows, view.ap.rows, contractOf),
    arRows: view.ar.rows,
    customerOf,
  };
}

async function loadService(session: AuthSession, period: CeoPeriod): Promise<CashService | null> {
  const plan = await loadPlanView(session, period);
  if (!plan.cashflow) return null;
  const receivedByCustomer: Record<string, number> = {};
  for (const r of plan.cashflow.rows) if (r.customerId) receivedByCustomer[r.customerId] = r.received;
  return { received: plan.cashflow.total.received, expected: plan.cashflow.total.expected, receivedByCustomer };
}

/**
 * Phần mới của tab (OGS-340 / OGS-361). `cardBudgets` = ngân sách trang nạp cho 5 thẻ (loadOpsFacts) — Top 5 cần chi dùng đúng các ngân sách
 * đó khi không lọc trạng thái HĐ (truyền Promise để đọc song song với 5 thẻ).
 */
export async function loadCashView(
  session: AuthSession,
  period: CeoPeriod,
  q: OpsQuery,
  cardBudgets: Promise<readonly OpsBudgetFact[]>,
): Promise<CashView> {
  const spendBudgets = q.status === null ? cardBudgets : loadBudgets({ period: q.period, status: null });
  const [cash, base, service] = await Promise.all([
    soft("giao dịch ngân hàng / sao kê", loadCash(q)),
    soft("AR & AP", spendBudgets.then((b) => loadDebt(b))),
    soft("khối E Tab 1", loadService(session, period)),
  ]);
  let debt: CashDebtView | null = null;
  if (base) {
    const { arRows, customerOf, ...rest } = base;
    debt = { ...rest, clients: buildClientDebt(arRows, customerOf, service?.receivedByCustomer ?? null) };
  }
  return { cash, debt, service };
}
