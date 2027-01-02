"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { FIN_MSG, idSchema, parseFinanceInput, vendorSchema } from "@/lib/finance/finance-model";
import { vendorSnapshot, writeFinDeleteLog } from "@/lib/finance/fin-delete-log-server";

// Nhà cung cấp VEN### (OGS-69). Chỉ finance.manage. Mã cấp trong cùng giao dịch tạo. Xóa bị chặn khi đã có khoản chi
// (hoặc đang là đối tác thu của hợp đồng). Không mở cho API / MCP (os-actions-model.ts chặn module finance-*).
// OGS-438: xoá thành công → 1 dòng nhật ký xoá (nội dung cũ), cùng giao dịch.

export async function createFinVendor(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(vendorSchema, input);
  const created = await db.$transaction(async (tx) => {
    const code = await nextFinanceCode(tx, "VEN");
    return tx.finVendor.create({ data: { ...data, code, createdById: session.user.id }, select: { id: true, code: true } });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinVendor(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const vendorId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(vendorSchema, input);
  const res = await db.finVendor.updateMany({ where: { id: vendorId }, data });
  if (res.count === 0) throw new ActionError(FIN_MSG.notFound);
  revalidatePath("/finance", "layout");
}

export async function deleteFinVendor(id: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const vendorId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const v = await tx.finVendor.findUnique({ where: { id: vendorId }, select: { _count: { select: { expenses: true, partnerContracts: true } } } });
    if (!v) throw new ActionError(FIN_MSG.notFound);
    if (v._count.expenses > 0 || v._count.partnerContracts > 0) throw new ActionError(FIN_MSG.deleteVendor);
    await writeFinDeleteLog(tx, session.user.id, vendorId, await vendorSnapshot(tx, vendorId));
    await tx.finVendor.delete({ where: { id: vendorId } });
  });
  revalidatePath("/finance", "layout");
}
