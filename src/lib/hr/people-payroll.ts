import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { canAccessSalary } from "@/lib/hr/salary-server";
import { andWhere, PNL_EXPENSE_WHERE, revenueDateWhere } from "@/lib/finance/finance-scope";
import { pnlExpenseAmountOf } from "@/lib/finance/expense-tab-model";
import { parsePeriodKey } from "@/lib/finance/pnl-model";
import { loadPrepaidSlices } from "@/lib/finance/pnl-prepaid-queries";
import { prepaidPnlFact } from "@/lib/finance/prepaid-model";
import { payrollBlockOf, type PeopleStudioPayroll } from "@/lib/hr/people-studio-model";

// Khối "Chi phí nhân sự & tỷ trọng trên doanh thu" của tab Tổng quan People (OGS-417). Server-only, KHÔNG "use server".
//  - Quyền (D3): chỉ CEO và người CEO bật quyền xem lương — canAccessSalary (hr.salary; gọi qua bot / MCP / app luôn không). Kiểm ở
//    ĐÂY, TRƯỚC khi đọc gì: không có quyền → null, trang không vẽ khối, API không có trường payroll.
//  - Số ĐỌC TỪ FIN (G1), không nhập lại: cùng điều kiện với báo cáo P&L không lọc (pnl-queries.ts loadPnlView) — hóa đơn theo ngày ghi
//    nhận doanh thu (revenueDateWhere), khoản chi "Ghi P&L" (PNL_EXPENSE_WHERE), số tiền trước VAT + phí ngoại tệ (pnlExpenseAmountOf);
//    tính bằng buildPnlReport (payrollBlockOf). Chỉ lấy số tiền / loại / danh mục — không đọc tên người, nội dung khoản chi.
//  - Không ghi số tiền ra log.

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const day = (ymdText: string) => new Date(`${ymdText}T00:00:00.000Z`);

/** Người này thấy khối Chi phí nhân sự không (trang + API). */
export async function canSeePeoplePayroll(session: AuthSession): Promise<boolean> {
  return canAccessSalary(session.user.id);
}

/** Số của khối trong tháng "YYYY-MM" — null khi không có quyền (không đọc gì). */
export async function loadPeoplePayroll(session: AuthSession, month: string): Promise<PeopleStudioPayroll | null> {
  if (!(await canSeePeoplePayroll(session))) return null;
  const period = parsePeriodKey(month);
  if (!period || period.kind !== "month") return { month, staffCost: null, revenue: null, ratioPct: null };
  const range = { gte: day(period.from), lt: day(period.toExclusive) };
  const [invoices, expenses, prepaid] = await Promise.all([
    db.finInvoice.findMany({ where: revenueDateWhere(range), select: { amountExVat: true, revenueType: true } }),
    db.finExpense.findMany({
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: range }, PNL_EXPENSE_WHERE),
      select: { amountExVat: true, fxFeeAmount: true, contractId: true, categoryId: true, costCenter: { select: { code: true } } },
    }),
    // OGS-448: phân bổ chi phí trả trước của tháng (Chi phí G&A — không đổi Chi phí nhân sự, giữ cho tổng khớp tab P&L).
    loadPrepaidSlices(month, month),
  ]);
  return payrollBlockOf(
    month,
    invoices.map((i) => ({ amountExVat: num(i.amountExVat), revenueType: i.revenueType })),
    [
      ...expenses.map((e) => ({
        amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }),
        hasContract: !!e.contractId,
        // OGS-446: Payroll của CC01 (delivery) nằm ở Chi phí trực tiếp, không ở Chi phí nhân sự — như tab P&L.
        ccCode: e.costCenter?.code ?? null,
        categoryId: e.categoryId,
      })),
      ...prepaid.map(prepaidPnlFact),
    ],
  );
}
