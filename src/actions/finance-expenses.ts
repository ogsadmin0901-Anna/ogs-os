"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { assertExpenseBank } from "@/lib/finance/finance-guards";
import { expenseSchema, FIN_MSG, idSchema, parseFinanceInput, type ExpenseInput } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";

// Khoản chi EXP-YYYY-#### (OGS-69). Chỉ finance.manage. Gắn hợp đồng (tùy chọn) → tính vào COGS của hợp đồng đó.
// BNK tùy chọn, phải chiều Ra. Khóa kỳ theo date (cũ + mới), kiểm trong cùng giao dịch ghi.

type Tx = Prisma.TransactionClient;

async function assertExpenseRefs(tx: Tx, data: ExpenseInput): Promise<void> {
  if (!(await tx.finCostCenter.findUnique({ where: { id: data.costCenterId }, select: { id: true } }))) throw new ActionError("Không tìm thấy Cost Center");
  if (data.vendorId && !(await tx.finVendor.findUnique({ where: { id: data.vendorId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy nhà cung cấp");
  }
  if (data.contractId && !(await tx.finContract.findUnique({ where: { id: data.contractId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy hợp đồng");
  }
  if (data.bankTransactionId) await assertExpenseBank(tx, data.bankTransactionId);
}

export async function createFinExpense(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(expenseSchema, input);
  const created = await db.$transaction(async (tx) => {
    await assertPeriodsOpen(tx, [data.date]);
    await assertExpenseRefs(tx, data);
    const code = await nextFinanceCode(tx, "EXP");
    return tx.finExpense.create({ data: { ...data, code, createdById: session.user.id }, select: { id: true, code: true } });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinExpense(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(expenseSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { date: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    await assertExpenseRefs(tx, data);
    await tx.finExpense.update({ where: { id: expenseId }, data });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinExpense(id: unknown): Promise<void> {
  await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { date: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date]);
    await tx.finExpense.delete({ where: { id: expenseId } });
  });
  revalidatePath("/finance", "layout");
}
