"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { getFinMessages } from "@/lib/finance/fin-locale";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { isMonthKey, normalizeUnlockReason, takePeriodLockExclusive } from "@/lib/finance/period-lock";

// Chốt / mở lại kỳ Finance theo tháng (OGS-69 FIN-02). Chỉ finance.manage. Chốt = thêm dòng fin_period_lock, mở lại = xoá dòng.
// Lấy khoá riêng (period-lock.ts) để đợi các lệnh ghi Finance đang chạy xong trước khi đổi trạng thái kỳ.
// OGS-85: mỗi lần chốt / mở ghi 1 dòng nhật ký fin_period_lock_log (người, giờ; mở khóa kèm lý do bắt buộc) TRONG cùng giao dịch.

async function actorName(userId: string): Promise<string> {
  return (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "";
}

export async function lockFinPeriod(month: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  const name = await actorName(session.user.id);
  await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    if (await tx.finPeriodLock.findUnique({ where: { month }, select: { id: true } })) throw new ActionError(FIN_MSG.alreadyLocked);
    await tx.finPeriodLock.create({ data: { month, lockedById: session.user.id, createdById: session.user.id } });
    await tx.finPeriodLockLog.create({ data: { month, action: "LOCK", actorId: session.user.id, actorName: name } });
  });
  revalidatePath("/finance", "layout");
}

/** Mở khóa kỳ — bắt buộc lý do (bỏ khoảng trắng vẫn còn chữ). Lý do trống → lỗi, kỳ giữ nguyên đã chốt. */
export async function unlockFinPeriod(month: unknown, reason: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  if (!isMonthKey(month)) throw new ActionError(FIN_MSG.monthInvalid);
  const why = normalizeUnlockReason(reason);
  if (!why) throw new ActionError((await getFinMessages()).locks.reasonRequired);
  const name = await actorName(session.user.id);
  await db.$transaction(async (tx) => {
    await takePeriodLockExclusive(tx);
    const res = await tx.finPeriodLock.deleteMany({ where: { month } });
    if (res.count === 0) throw new ActionError(FIN_MSG.notLocked);
    await tx.finPeriodLockLog.create({ data: { month, action: "UNLOCK", reason: why, actorId: session.user.id, actorName: name } });
  });
  revalidatePath("/finance", "layout");
}
