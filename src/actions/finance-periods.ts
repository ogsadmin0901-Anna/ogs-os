"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { isMonthKey, takePeriodLockExclusive } from "@/lib/finance/period-lock";

// Chốt / mở lại kỳ Finance theo tháng (OGS-69 FIN-02). Chỉ finance.manage. Chốt = thêm dòng fin_period_lock, mở lại = xoá dòng.
// Lấy khoá riêng (period-lock.ts) để đợi các lệnh ghi Finance đang chạy xong trước khi đổi trạng thái kỳ.

export async function lockFinPeriod(month: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    if (await tx.finPeriodLock.findUnique({ where: { month }, select: { id: true } })) throw new ActionError(FIN_MSG.alreadyLocked);
    await tx.finPeriodLock.create({ data: { month, lockedById: session.user.id, createdById: session.user.id } });
  });
  revalidatePath("/finance", "layout");
}

export async function unlockFinPeriod(month: unknown): Promise<void> {
  await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    const res = await tx.finPeriodLock.deleteMany({ where: { month } });
    if (res.count === 0) throw new ActionError(FIN_MSG.notLocked);
  });
  revalidatePath("/finance", "layout");
}
