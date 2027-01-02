import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { moneyInOf, moneyOutOf } from "@/lib/finance/bank-sheet05-model";
import { buildSheet06B, type MonthRow } from "@/lib/finance/bank-sheet06-model";
import { bankBalanceOf, type BankBalance } from "@/lib/finance/bank-balance-model";
import { monthBounds } from "@/lib/finance/finance-filter-model";
import { dbDay } from "@/lib/finance/finance-scope";
import { ymd } from "@/lib/finance/finance-model";

// OGS-401 — đọc DB cho hàm số dư ngân hàng dùng chung (bank-balance-model.ts): Bảng B sheet 06 (4 số sao kê nhập từ FO + tổng sheet 05 theo
// tháng, mọi tài khoản gộp) CHỈ của các tháng cần. server-only. Tab Ngân hàng & Đối soát (OGS-404) dùng lại loadBankBalance để cùng số.

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const numOrNull = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

/**
 * Dòng Bảng B (buildSheet06B — đúng cách tính tab Đối soát) của các tháng [fromMonth, toMonth]. OGS-449: nạp thêm các tháng từ kỳ đầu tiên
 * (tháng sớm nhất có Opening FO) để số dư đầu kỳ = cuối kỳ trước trên OS (carriedOpeningOf). KHÔNG tự kiểm quyền — chỉ gọi sau khi nơi gọi
 * đã kiểm finance.view.
 */
export async function buildBankMonthRows(fromMonth: string, toMonth: string): Promise<MonthRow[]> {
  const first = await db.finBankMonthStatement.findFirst({ where: { opening: { not: null }, month: { lte: fromMonth } }, orderBy: { month: "asc" }, select: { month: true } });
  const start = first && first.month < fromMonth ? first.month : fromMonth;
  const [statements, txns] = await Promise.all([
    db.finBankMonthStatement.findMany({
      where: { month: { gte: start, lte: toMonth } },
      select: { month: true, opening: true, totalCredit: true, totalDebit: true, closing: true },
    }),
    db.finBankTransaction.findMany({
      where: { date: { gte: dbDay(monthBounds(start).from), lte: dbDay(monthBounds(toMonth).to) } },
      select: { date: true, direction: true, amount: true, fee: true, feeVat: true },
    }),
  ]);
  return buildSheet06B(
    statements.map((s) => ({ month: s.month, opening: numOrNull(s.opening), totalCredit: numOrNull(s.totalCredit), totalDebit: numOrNull(s.totalDebit), closing: numOrNull(s.closing) })),
    txns.map((t) => {
      const amount = num(t.amount);
      return { date: ymd(t.date)!, moneyIn: moneyInOf({ direction: t.direction, amount }), moneyOut: moneyOutOf({ direction: t.direction, amount }), fee: num(t.fee), feeVat: num(t.feeVat) };
    }),
  );
}

/** Số dư ngân hàng của kỳ [fromMonth, toMonth] ("YYYY-MM") — đầu kỳ (kỳ đầu: Opening FO; sau: cuối kỳ trước) + vào − ra. Tự kiểm finance.view. */
export async function loadBankBalance(fromMonth: string, toMonth: string = fromMonth): Promise<BankBalance> {
  await requireFinanceView();
  return bankBalanceOf(await buildBankMonthRows(fromMonth, toMonth), fromMonth, toMonth);
}
