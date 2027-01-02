"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { exVatFromGross, ogsLegsExceedGross, withVat } from "@/lib/finance/finance-formulas";
import { DEFAULT_VAT_RATE } from "@/lib/finance/finance-catalog";
import { createOnce, isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { assertLegBank } from "@/lib/finance/finance-guards";
import { FIN_MSG, idSchema, invoiceSchema, legSchema, parseFinanceInput, type InvoiceInput } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { DATA_SOURCE_OS } from "@/lib/finance/invoice-sheet03-model";
import { assertDocHasNoMatches, legLegacyRef, removeLegacyMatch, syncLegMatch } from "@/lib/finance/bank-match-sync";
import { invoiceLegSnapshot, invoiceSnapshot, writeFinDeleteLog } from "@/lib/finance/fin-delete-log-server";

// Hóa đơn INV-YYYY-### + Chặng thu (OGS-69). Chỉ finance.manage. Mọi lệnh ghi chạy trong 1 giao dịch, kiểm khóa kỳ trong giao dịch:
//  - Hóa đơn theo issueDate (cũ + mới), chặng theo date (cũ + mới).
//  - OGS-203 (Nhập Thu): Hóa đơn = "Thu". Khách hàng + Hình thức thu bắt buộc khi tạo (hóa đơn cũ còn trống thì sửa vẫn được, đã có thì
//    không xoá được); hợp đồng, dự án "Không gắn" được. Chọn hợp đồng có dự án mà để trống dự án → lấy dự án của hợp đồng; chọn khác → lỗi.
//    Form gửi Invoice Total (gồm VAT) → máy chủ tính tiền trước VAT (exVatFromGross). VAT% bỏ trống → theo hợp đồng / mặc định 10.
//    Gửi lại cùng client_request_id → trả hóa đơn đã tạo, không tạo thêm, không tốn mã (finance-idempotency.ts).
//  - Chặng: chỉ chặng có đích OGS được nối BNK (chiều Vào); tổng các chặng nối 1 BNK ≤ số tiền BNK. Tổng chặng về OGS vượt
//    tiền gồm VAT → vẫn lưu, trả cảnh báo.
//  - OGS-250: chặng nối BNK ↔ 1 dòng khớp "OS (cũ)" ở Đối soát (bank-match-sync.ts) — lưu / xoá chặng thì dòng khớp đổi theo. Hóa đơn còn
//    dòng khớp Thủ công → không xoá được.
//  - OGS-438: xoá hóa đơn / lần thu → 1 dòng nhật ký xoá (nội dung cũ + dòng khớp xoá theo), ghi sau mọi bước kiểm, cùng giao dịch.

type Tx = Prisma.TransactionClient;

async function invoiceData(tx: Tx, data: InvoiceInput, old: { customerId: string | null; paymentMethod: string | null } | null) {
  // Bắt buộc khi tạo; hóa đơn cũ đã có thì không cho xoá trắng.
  if (!data.customerId && (!old || old.customerId)) throw new ActionError(FIN_MSG.customerRequired);
  if (!data.paymentMethod && (!old || old.paymentMethod)) throw new ActionError(FIN_MSG.paymentMethodRequired);
  const contract = data.contractId
    ? await tx.finContract.findUnique({ where: { id: data.contractId }, select: { vatRate: true, projectId: true } })
    : null;
  if (data.contractId && !contract) throw new ActionError(FIN_MSG.contractNotFound);
  if (data.customerId && !(await tx.crmCustomer.findUnique({ where: { id: data.customerId }, select: { id: true } }))) {
    throw new ActionError(FIN_MSG.customerNotFound);
  }
  if (data.projectId && !(await tx.spaceProject.findUnique({ where: { id: data.projectId }, select: { id: true } }))) {
    throw new ActionError(FIN_MSG.projectNotFound);
  }
  if (data.projectId && contract?.projectId && data.projectId !== contract.projectId) throw new ActionError(FIN_MSG.contractProjectMismatch);
  const vatRate = data.vatRate ?? (contract ? Number(contract.vatRate) : DEFAULT_VAT_RATE);
  const amountExVat = data.amountGross !== null ? exVatFromGross(data.amountGross, vatRate) : (data.amountExVat ?? 0);
  return {
    contractId: data.contractId,
    customerId: data.customerId,
    projectId: data.projectId ?? contract?.projectId ?? null,
    installment: data.installment,
    servicePeriod: data.servicePeriod,
    invoiceNo: data.invoiceNo,
    issueDate: data.issueDate,
    dueDate: data.dueDate,
    amountExVat,
    vatRate,
    docUrl: data.docUrl,
    note: data.note,
    revenueType: data.revenueType,
    paymentMethod: data.paymentMethod,
  };
}

export async function createFinInvoice(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(invoiceSchema, input);
  const { row, reused } = await createOnce({
    requestId: data.clientRequestId,
    find: (clientRequestId) => db.finInvoice.findUnique({ where: { clientRequestId }, select: { id: true, code: true } }),
    create: () =>
      db.$transaction(async (tx) => {
        await assertPeriodsOpen(tx, [data.issueDate]);
        const fields = await invoiceData(tx, data, null);
        const code = await nextFinanceCode(tx, "INV");
        return tx.finInvoice.create({
          // OGS-249: Nguồn dữ liệu của hóa đơn tạo trên OS (Nhập Thu) = "OS".
          data: { ...fields, code, clientRequestId: data.clientRequestId, createdById: session.user.id, dataSource: DATA_SOURCE_OS },
          select: { id: true, code: true },
        });
      }),
    isUniqueViolation: isUniqueViolationError,
  });
  if (!reused) revalidatePath("/finance", "layout");
  return row;
}

export async function updateFinInvoice(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const invoiceId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(invoiceSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoice.findUnique({ where: { id: invoiceId }, select: { issueDate: true, customerId: true, paymentMethod: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.issueDate, data.issueDate]);
    await tx.finInvoice.update({ where: { id: invoiceId }, data: await invoiceData(tx, data, old) });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinInvoice(id: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const invoiceId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoice.findUnique({ where: { id: invoiceId }, select: { issueDate: true, _count: { select: { legs: true } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    if (old._count.legs > 0) throw new ActionError(FIN_MSG.deleteInvoice);
    await assertDocHasNoMatches(tx, { invoiceId });
    await assertPeriodsOpen(tx, [old.issueDate]);
    await writeFinDeleteLog(tx, session.user.id, invoiceId, await invoiceSnapshot(tx, invoiceId));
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
    await syncLegMatch(tx, leg.id, session.user.id);
    return { id: leg.id, warning: await overReceivedWarning(tx, invId) };
  });
  revalidatePath("/finance", "layout");
  return result;
}

export async function updateFinInvoiceLeg(legId: unknown, input: unknown): Promise<LegSaveResult> {
  const { session } = await requireFinanceManage();
  const id = parseFinanceInput(idSchema, legId);
  const data = parseFinanceInput(legSchema, input);
  const result = await db.$transaction(async (tx) => {
    const old = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true, invoiceId: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    if (data.bankTransactionId) await assertLegBank(tx, data.bankTransactionId, data.amount, id);
    await tx.finInvoiceLeg.update({ where: { id }, data });
    await syncLegMatch(tx, id, session.user.id);
    return { id, warning: await overReceivedWarning(tx, old.invoiceId) };
  });
  revalidatePath("/finance", "layout");
  return result;
}

export async function deleteFinInvoiceLeg(legId: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const id = parseFinanceInput(idSchema, legId);
  await db.$transaction(async (tx) => {
    const old = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date]);
    // OGS-438: đọc nội dung cũ (kèm dòng khớp sắp xoá theo) rồi ghi nhật ký — không còn bước kiểm nào sau đây.
    await writeFinDeleteLog(tx, session.user.id, id, await invoiceLegSnapshot(tx, id));
    await removeLegacyMatch(tx, legLegacyRef(id));
    await tx.finInvoiceLeg.delete({ where: { id } });
  });
  revalidatePath("/finance", "layout");
}
