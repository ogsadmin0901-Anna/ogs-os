import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { withVat } from "@/lib/finance/finance-formulas";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { MATCH_SOURCE } from "@/lib/finance/bank-sheet06-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";

// OGS-250 — giữ dòng khớp "OS (cũ)" (fin_bank_match.legacy_ref) KHỚP 2 CHIỀU với liên kết cũ chặng thu / khoản chi → giao dịch NH.
// Đã thu của hóa đơn / Đã trả của khoản chi vẫn tính theo liên kết cũ (không đổi số tab Hóa đơn, Khoản chi); bảng khớp mới là nguồn của
// tab Đối soát + cột Số đã khớp / Matching Status / Chứng từ khớp của sheet 05. Vì vậy:
//  - Lưu / xoá chặng thu, khoản chi (form cũ) → syncLegMatch / syncExpenseMatch / removeLegacyMatch tạo · sửa · xoá dòng "OS (cũ)".
//  - Xoá dòng "OS (cũ)" ở tab Đối soát → unlinkLegacy gỡ liên kết cũ (Đã thu / Đã trả đổi theo, như gỡ BNK trong form cũ).
// Amount matched: chặng thu = số tiền chặng; khoản chi = tiền gồm VAT (như bảng MAT cũ — OGS-202). Chạy TRONG giao dịch ghi. Server-only.
// OGS-403: "Đã thanh toán" của khoản chi = Σ đợt chi (expense-payments.ts), không còn theo liên kết cũ. Form khoản chi không sửa liên kết BNK
// nữa → không gọi syncExpenseMatch; dòng "exp:" cũ đi theo đợt chi tạo bù (fin_expense_payment.bank_match_id) — xoá dòng / đợt chi gỡ cả 2.

type Tx = Prisma.TransactionClient;

export const legLegacyRef = (legId: string) => `leg:${legId}`;
export const expenseLegacyRef = (expenseId: string) => `exp:${expenseId}`;

interface LegacyData {
  bankTransactionId: string;
  docType: "INV" | "EXP";
  docCode: string;
  invoiceId: string | null;
  expenseId: string | null;
  amount: number;
}

async function upsertLegacy(tx: Tx, legacyRef: string, data: LegacyData, userId: string | null): Promise<void> {
  const existing = await tx.finBankMatch.findUnique({ where: { legacyRef }, select: { id: true } });
  if (existing) {
    await tx.finBankMatch.update({ where: { id: existing.id }, data });
    return;
  }
  const code = await nextFinanceCode(tx, "MAT");
  await tx.finBankMatch.create({ data: { ...data, code, source: MATCH_SOURCE.LEGACY, legacyRef, createdById: userId } });
}

/** Chặng thu vừa lưu: có nối giao dịch NH → tạo / cập nhật dòng "OS (cũ)"; không nối → xoá dòng đó (nếu có). */
export async function syncLegMatch(tx: Tx, legId: string, userId: string | null): Promise<void> {
  const leg = await tx.finInvoiceLeg.findUnique({
    where: { id: legId },
    select: { amount: true, bankTransactionId: true, invoice: { select: { id: true, code: true } } },
  });
  const ref = legLegacyRef(legId);
  if (!leg?.bankTransactionId) {
    await tx.finBankMatch.deleteMany({ where: { legacyRef: ref } });
    return;
  }
  await upsertLegacy(
    tx,
    ref,
    { bankTransactionId: leg.bankTransactionId, docType: "INV", docCode: leg.invoice.code, invoiceId: leg.invoice.id, expenseId: null, amount: Number(leg.amount) },
    userId,
  );
}

/** Khoản chi vừa lưu: như syncLegMatch, Amount matched = tiền gồm VAT. */
export async function syncExpenseMatch(tx: Tx, expenseId: string, userId: string | null): Promise<void> {
  const e = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { code: true, amountExVat: true, vatRate: true, bankTransactionId: true } });
  const ref = expenseLegacyRef(expenseId);
  if (!e?.bankTransactionId) {
    await tx.finBankMatch.deleteMany({ where: { legacyRef: ref } });
    return;
  }
  await upsertLegacy(
    tx,
    ref,
    {
      bankTransactionId: e.bankTransactionId,
      docType: "EXP",
      docCode: e.code,
      invoiceId: null,
      expenseId,
      amount: withVat(Number(e.amountExVat), Number(e.vatRate)),
    },
    userId,
  );
}

/** Trước khi xoá chặng thu / khoản chi: xoá dòng "OS (cũ)" của nó. */
export async function removeLegacyMatch(tx: Tx, legacyRef: string): Promise<void> {
  await tx.finBankMatch.deleteMany({ where: { legacyRef } });
}

/** Còn dòng khớp (Thủ công) trỏ tới hóa đơn / khoản chi → chặn xoá chứng từ. Gọi sau removeLegacyMatch. */
export async function assertDocHasNoMatches(tx: Tx, where: { invoiceId: string } | { expenseId: string }): Promise<void> {
  if ((await tx.finBankMatch.count({ where })) > 0) throw new ActionError(FIN_MSG.docHasMatches);
}

/**
 * Xoá dòng "OS (cũ)" ở tab Đối soát → gỡ liên kết cũ tương ứng (chặng thu / khoản chi thôi nối giao dịch NH). Kỳ của chặng / khoản chi đã
 * chốt → chặn (như sửa chặng / khoản chi).
 */
export async function unlinkLegacy(tx: Tx, legacyRef: string): Promise<void> {
  const [kind, id] = legacyRef.split(":");
  if (kind === "leg" && id) {
    const leg = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true, bankTransactionId: true } });
    if (!leg?.bankTransactionId) return;
    await assertPeriodsOpen(tx, [leg.date]);
    await tx.finInvoiceLeg.update({ where: { id }, data: { bankTransactionId: null } });
  } else if (kind === "exp" && id) {
    const e = await tx.finExpense.findUnique({ where: { id }, select: { date: true, bankTransactionId: true } });
    if (!e?.bankTransactionId) return;
    await assertPeriodsOpen(tx, [e.date]);
    await tx.finExpense.update({ where: { id }, data: { bankTransactionId: null } });
  }
}
