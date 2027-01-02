import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ymd } from "@/lib/finance/finance-model";
import { andWhere, PREPAID_EXPENSE_WHERE } from "@/lib/finance/finance-scope";
import { pnlExpenseAmountOf } from "@/lib/finance/expense-tab-model";
import { isMonthKey, prepaidSlices } from "@/lib/finance/prepaid-model";

// OGS-448 (Anna chốt 02/01/2027 18:48): phần phân bổ chi phí trả trước theo tháng — server-only, KHÔNG kiểm quyền (người gọi đã kiểm
// finance.view / quyền màn của mình). Dùng chung mọi nơi đọc P&L (tab P&L, Tổng quan, Xuất Excel, CEO, People) để các màn cùng số:
// khoản chi PREPAID_EXPENSE_WHERE có tháng bắt đầu ≤ tháng cuối kỳ → cắt phần của từng tháng trong [fromMonth, toMonth] (prepaid-model.ts).

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));

/** 1 phần phân bổ (1 khoản × 1 tháng). */
export interface PrepaidSliceRow {
  expenseId: string;
  code: string;
  /** Ngày chi của khoản (không phải tháng phân bổ). */
  expenseDate: string;
  /** Tháng phân bổ "YYYY-MM". */
  month: string;
  /** Ngày đại diện của phần phân bổ = ngày 1 của tháng phân bổ (để các bảng lọc / gom theo ngày dùng lại). */
  date: string;
  /** Phần phân bổ của tháng (trước VAT + phí ngoại tệ, không làm tròn). */
  amount: number;
  vatRate: number;
  contractId: string | null;
  ccCode: string | null;
}

/** Phần phân bổ rơi vào các tháng [fromMonth, toMonth] (gồm 2 đầu). `scope` = bộ lọc Client / Brand / hợp đồng của màn (nếu có). */
export async function loadPrepaidSlices(fromMonth: string, toMonth: string, scope?: Prisma.FinExpenseWhereInput | null): Promise<PrepaidSliceRow[]> {
  if (!isMonthKey(fromMonth) || !isMonthKey(toMonth) || fromMonth > toMonth) return [];
  const rows = await db.finExpense.findMany({
    where: andWhere<Prisma.FinExpenseWhereInput>(PREPAID_EXPENSE_WHERE, { prepaidStartMonth: { lte: toMonth } }, scope),
    select: {
      id: true,
      code: true,
      date: true,
      amountExVat: true,
      fxFeeAmount: true,
      vatRate: true,
      contractId: true,
      prepaidMonths: true,
      prepaidStartMonth: true,
      costCenter: { select: { code: true } },
    },
    orderBy: [{ date: "asc" }, { code: "asc" }],
  });
  const out: PrepaidSliceRow[] = [];
  for (const r of rows) {
    const amount = pnlExpenseAmountOf({ amountExVat: num(r.amountExVat), fxFeeAmount: r.fxFeeAmount == null ? null : num(r.fxFeeAmount) });
    for (const s of prepaidSlices({ amount, months: r.prepaidMonths ?? 0, startMonth: r.prepaidStartMonth ?? "" }, fromMonth, toMonth)) {
      out.push({
        expenseId: r.id,
        code: r.code,
        expenseDate: ymd(r.date)!,
        month: s.month,
        date: `${s.month}-01`,
        amount: s.amount,
        vatRate: num(r.vatRate),
        contractId: r.contractId,
        ccCode: r.costCenter?.code ?? null,
      });
    }
  }
  return out;
}
