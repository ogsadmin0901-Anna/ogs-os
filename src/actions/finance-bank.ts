"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { legSumOnBank, lockBank } from "@/lib/finance/finance-guards";
import { bankSchema, FIN_MSG, idSchema, parseFinanceInput } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";

// Giao dịch ngân hàng BNK-YYYY-#### (OGS-69). Chỉ finance.manage. Khóa kỳ theo date (cũ + mới), kiểm trong giao dịch ghi.
// Đang được chặng thu / khoản chi nối: không đổi chiều, không giảm số tiền dưới tổng các chặng đã nối, không xóa.

export async function createFinBankTransaction(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(bankSchema, input);
  const created = await db.$transaction(async (tx) => {
    await assertPeriodsOpen(tx, [data.date]);
    const code = await nextFinanceCode(tx, "BNK");
    return tx.finBankTransaction.create({ data: { ...data, code, createdById: session.user.id }, select: { id: true, code: true } });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinBankTransaction(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const bankId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(bankSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finBankTransaction.findUnique({ where: { id: bankId }, select: { date: true, _count: { select: { legs: true, expenses: true } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    const locked = await lockBank(tx, bankId);
    if (locked.direction !== data.direction && old._count.legs + old._count.expenses > 0) throw new ActionError(FIN_MSG.bankDirectionLinked);
    if ((await legSumOnBank(tx, bankId)) > data.amount) throw new ActionError(FIN_MSG.bankAmountBelowLinked);
    await tx.finBankTransaction.update({ where: { id: bankId }, data });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinBankTransaction(id: unknown): Promise<void> {
  await requireFinanceManage();
  const bankId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finBankTransaction.findUnique({ where: { id: bankId }, select: { date: true, _count: { select: { legs: true, expenses: true } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    if (old._count.legs + old._count.expenses > 0) throw new ActionError(FIN_MSG.deleteBank);
    await assertPeriodsOpen(tx, [old.date]);
    await tx.finBankTransaction.delete({ where: { id: bankId } });
  });
  revalidatePath("/finance", "layout");
}
