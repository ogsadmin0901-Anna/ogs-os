"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { ogsLegsExceedGross, withVat } from "@/lib/finance/finance-formulas";
import { assertLegBank } from "@/lib/finance/finance-guards";
import { FIN_MSG, idSchema, invoiceSchema, legSchema, parseFinanceInput, type InvoiceInput } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";

// Hóa đơn INV-YYYY-### + Chặng thu (OGS-69). Chỉ finance.manage. Mọi lệnh ghi chạy trong 1 giao dịch, kiểm khóa kỳ trong giao dịch:
//  - Hóa đơn theo issueDate (cũ + mới), chặng theo date (cũ + mới).
//  - Hóa đơn gắn ĐÚNG 1 hợp đồng (contractId không rỗng); VAT% bỏ trống → lấy theo hợp đồng.
//  - Chặng: chỉ chặng có đích OGS được nối BNK (chiều Vào); tổng các chặng nối 1 BNK ≤ số tiền BNK. Tổng chặng về OGS vượt
//    tiền gồm VAT → vẫn lưu, trả cảnh báo.

type Tx = Prisma.TransactionClient;

async function invoiceData(tx: Tx, data: InvoiceInput) {
  const contract = await tx.finContract.findUnique({ where: { id: data.contractId }, select: { vatRate: true } });
  if (!contract) throw new ActionError("Không tìm thấy hợp đồng");
  return {
    contractId: data.contractId,
    invoiceNo: data.invoiceNo,
    issueDate: data.issueDate,
    dueDate: data.dueDate,
    amountExVat: data.amountExVat,
    vatRate: data.vatRate ?? Number(contract.vatRate),
    docUrl: data.docUrl,
    note: data.note,
    revenueType: data.revenueType,
  };
}

export async function createFinInvoice(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(invoiceSchema, input);
  const created = await db.$transaction(async (tx) => {
    await assertPeriodsOpen(tx, [data.issueDate]);
    const row = await invoiceData(tx, data);
    const code = await nextFinanceCode(tx, "INV");
    return tx.finInvoice.create({ data: { ...row, code, createdById: session.user.id }, select: { id: true, code: true } });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinInvoice(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const invoiceId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(invoiceSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoice.findUnique({ where: { id: invoiceId }, select: { issueDate: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.issueDate, data.issueDate]);
    await tx.finInvoice.update({ where: { id: invoiceId }, data: await invoiceData(tx, data) });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinInvoice(id: unknown): Promise<void> {
  await requireFinanceManage();
  const invoiceId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoice.findUnique({ where: { id: invoiceId }, select: { issueDate: true, _count: { select: { legs: true } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    if (old._count.legs > 0) throw new ActionError(FIN_MSG.deleteInvoice);
    await assertPeriodsOpen(tx, [old.issueDate]);
    await tx.finInvoice.delete({ where: { id: invoiceId } });
  });
  revalidatePath("/finance", "layout");
}

// ---------- Chặng thu ----------

/** Cảnh báo (không chặn) khi tổng chặng về OGS vượt tiền gồm VAT của hóa đơn. */
async function overReceivedWarning(tx: Tx, invoiceId: string): Promise<string | null> {
  const inv = await tx.finInvoice.findUnique({
    where: { id: invoiceId },
    select: { amountExVat: true, vatRate: true, legs: { select: { route: true, amount: true } } },
  });
  if (!inv) return null;
  const gross = withVat(Number(inv.amountExVat), Number(inv.vatRate));
  return ogsLegsExceedGross(inv.legs.map((l) => ({ route: l.route, amount: Number(l.amount) })), gross) ? FIN_MSG.overReceived : null;
}

export interface LegSaveResult {
  id: string;
  /** Có = đã lưu nhưng cần báo người dùng (thu vượt). */
  warning: string | null;
}

export async function createFinInvoiceLeg(invoiceId: unknown, input: unknown): Promise<LegSaveResult> {
  const { session } = await requireFinanceManage();
  const invId = parseFinanceInput(idSchema, invoiceId);
  const data = parseFinanceInput(legSchema, input);
  const result = await db.$transaction(async (tx) => {
    if (!(await tx.finInvoice.findUnique({ where: { id: invId }, select: { id: true } }))) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [data.date]);
    if (data.bankTransactionId) await assertLegBank(tx, data.bankTransactionId, data.amount);
    const leg = await tx.finInvoiceLeg.create({ data: { ...data, invoiceId: invId, createdById: session.user.id }, select: { id: true } });
    return { id: leg.id, warning: await overReceivedWarning(tx, invId) };
  });
  revalidatePath("/finance", "layout");
  return result;
}

export async function updateFinInvoiceLeg(legId: unknown, input: unknown): Promise<LegSaveResult> {
  await requireFinanceManage();
  const id = parseFinanceInput(idSchema, legId);
  const data = parseFinanceInput(legSchema, input);
  const result = await db.$transaction(async (tx) => {
    const old = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true, invoiceId: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    if (data.bankTransactionId) await assertLegBank(tx, data.bankTransactionId, data.amount, id);
    await tx.finInvoiceLeg.update({ where: { id }, data });
    return { id, warning: await overReceivedWarning(tx, old.invoiceId) };
  });
  revalidatePath("/finance", "layout");
  return result;
}

export async function deleteFinInvoiceLeg(legId: unknown): Promise<void> {
  await requireFinanceManage();
  const id = parseFinanceInput(idSchema, legId);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date]);
    await tx.finInvoiceLeg.delete({ where: { id } });
  });
  revalidatePath("/finance", "layout");
}
