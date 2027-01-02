import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { matchLegExceedsGross, withVat } from "@/lib/finance/finance-formulas";
import { assertLegBank } from "@/lib/finance/finance-guards";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { expensePayableOf } from "@/lib/finance/expense-tab-model";
import { MATCH_SOURCE } from "@/lib/finance/bank-sheet06-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { legReachesOgs } from "@/lib/finance/finance-catalog";
import { IMPORT_COLLECTION_NOTE } from "@/lib/finance/invoice-sheet03-model";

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

/** Khoản chi vừa lưu: như syncLegMatch, Amount matched = Tổng phải trả (OGS-432: gồm VAT − thuế TNCN + phí ngoại tệ). */
export async function syncExpenseMatch(tx: Tx, expenseId: string, userId: string | null): Promise<void> {
  const e = await tx.finExpense.findUnique({
    where: { id: expenseId },
    select: { code: true, amountExVat: true, vatRate: true, pitWithheld: true, fxFeeAmount: true, bankTransactionId: true },
  });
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
      amount: expensePayableOf({
        amountExVat: Number(e.amountExVat),
        vatRate: Number(e.vatRate),
        pitWithheld: e.pitWithheld == null ? null : Number(e.pitWithheld),
        fxFeeAmount: e.fxFeeAmount == null ? null : Number(e.fxFeeAmount),
      }),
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
 * OGS-439: lần thu tạo từ Nhập Excel sheet 03 (ghi chú IMPORT_COLLECTION_NOTE, không có dòng khớp đi kèm) cùng hóa đơn, cùng số tiền với dòng
 * khớp INV vừa thêm → dòng khớp NHẬN lần thu đó (legacyRef = leg:<id>) thay vì tạo lần thu thứ hai (tránh trừ AR 2 lần khi Nhập từ Sheet
 * 05/06 sau khi nhập sheet 03). Ưu tiên lần thu đã nối đúng giao dịch này; không có thì lần thu chưa nối giao dịch nào → nối vào giao dịch
 * của dòng khớp (qua cùng chốt chặn assertLegBank). Trả true = đã nhận.
 */
async function adoptImportedLeg(tx: Tx, match: { id: string; bankTransactionId: string; invoiceId: string; amount: number }): Promise<boolean> {
  const legs = await tx.finInvoiceLeg.findMany({
    where: { invoiceId: match.invoiceId, note: IMPORT_COLLECTION_NOTE, amount: match.amount, OR: [{ bankTransactionId: match.bankTransactionId }, { bankTransactionId: null }] },
    select: { id: true, route: true, bankTransactionId: true },
    orderBy: { createdAt: "asc" },
  });
  const taken = new Set(
    (await tx.finBankMatch.findMany({ where: { legacyRef: { in: legs.map((l) => legLegacyRef(l.id)) } }, select: { legacyRef: true } })).map((m) => m.legacyRef),
  );
  const free = legs.filter((l) => legReachesOgs(l.route) && !taken.has(legLegacyRef(l.id)));
  const leg = free.find((l) => l.bankTransactionId === match.bankTransactionId) ?? free.find((l) => l.bankTransactionId === null);
  if (!leg) return false;
  if (!leg.bankTransactionId) {
    await assertLegBank(tx, match.bankTransactionId, match.amount);
    await tx.finInvoiceLeg.update({ where: { id: leg.id }, data: { bankTransactionId: match.bankTransactionId } });
  }
  await tx.finBankMatch.update({ where: { id: match.id }, data: { legacyRef: legLegacyRef(leg.id) } });
  return true;
}

/**
 * OGS-405: dòng khớp INV vừa thêm / vừa đổi sang hóa đơn khác (Đối soát, Nhập từ Sheet) với giao dịch NH chiều Vào → tạo đợt thu (chặng thu
 * về OGS) đi kèm, như OGS-403 làm cho khoản chi: số tiền = Amount matched, ngày = ngày giao dịch, nối giao dịch đó (→ "Đã về OGS" của hóa đơn
 * tăng, Còn nợ AR giảm đúng số của đợt). Dòng khớp thành dòng đi theo chặng (legacyRef = leg:<id>, nguồn giữ nguyên): sửa / xoá chặng ở trang
 * hóa đơn cập nhật / xoá dòng khớp; xoá dòng khớp ở Đối soát xoá luôn chặng tự tạo (unlinkLegacy). Hợp đồng thu qua đối tác → chặng
 * "Đối tác → OGS", còn lại "Client → OGS". Giao dịch chiều Ra (hoàn tiền) → không tạo (không phải tiền về OGS). Chạy TRONG giao dịch ghi.
 */
export async function legForBankMatch(
  tx: Tx,
  match: { id: string; bankTransactionId: string; invoiceId: string; amount: number; note: string | null },
  userId: string | null,
): Promise<void> {
  const bank = await tx.finBankTransaction.findUnique({ where: { id: match.bankTransactionId }, select: { date: true, direction: true } });
  if (!bank || bank.direction !== "IN" || match.amount <= 0) return;
  if (await adoptImportedLeg(tx, match)) return;
  // Như form chặng thu: khoá BNK + tổng chặng nối vào BNK (kể cả chặng này) ≤ số tiền BNK.
  await assertLegBank(tx, match.bankTransactionId, match.amount);
  // Khoá hóa đơn (2 lần khớp cùng hóa đơn cùng lúc thì lần sau đợi) rồi chặn tổng chặng về OGS vượt tiền gồm VAT.
  await tx.$queryRaw`SELECT "id" FROM "fin_invoice" WHERE "id" = ${match.invoiceId} FOR UPDATE`;
  const inv = await tx.finInvoice.findUnique({
    where: { id: match.invoiceId },
    select: { code: true, amountExVat: true, vatRate: true, contract: { select: { collectionRoute: true } }, legs: { select: { route: true, amount: true } } },
  });
  if (!inv) throw new ActionError(FIN_MSG.notFound);
  const route = inv.contract?.collectionRoute === "PARTNER" ? "PARTNER_OGS" : "CLIENT_OGS";
  const legs = inv.legs.map((l) => ({ route: l.route, amount: Number(l.amount) }));
  if (matchLegExceedsGross(legs, { route, amount: match.amount }, withVat(Number(inv.amountExVat), Number(inv.vatRate)))) {
    throw new ActionError(FIN_MSG.matchLegOverGross.replace("{code}", inv.code));
  }
  const leg = await tx.finInvoiceLeg.create({
    data: { invoiceId: match.invoiceId, route, amount: match.amount, date: bank.date, bankTransactionId: match.bankTransactionId, note: match.note, createdById: userId },
    select: { id: true },
  });
  await tx.finBankMatch.update({ where: { id: match.id }, data: { legacyRef: legLegacyRef(leg.id) } });
}

/**
 * Xoá dòng "OS (cũ)" ở tab Đối soát → gỡ liên kết cũ tương ứng (chặng thu / khoản chi thôi nối giao dịch NH). Kỳ của chặng / khoản chi đã
 * chốt → chặn (như sửa chặng / khoản chi). OGS-405: `source` = nguồn của dòng khớp — dòng KHÔNG phải "OS (cũ)" mà trỏ tới chặng thu là chặng
 * tự tạo khi xác nhận khớp (legForBankMatch) → xoá luôn chặng đó (Đã thu giảm theo).
 */
export async function unlinkLegacy(tx: Tx, legacyRef: string, source?: string): Promise<void> {
  const [kind, id] = legacyRef.split(":");
  if (kind === "leg" && id) {
    const leg = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { date: true, bankTransactionId: true } });
    if (!leg) return;
    if (source !== undefined && source !== MATCH_SOURCE.LEGACY) {
      await assertPeriodsOpen(tx, [leg.date]);
      await tx.finInvoiceLeg.delete({ where: { id } });
      return;
    }
    if (!leg.bankTransactionId) return;
    await assertPeriodsOpen(tx, [leg.date]);
    await tx.finInvoiceLeg.update({ where: { id }, data: { bankTransactionId: null } });
  } else if (kind === "exp" && id) {
    const e = await tx.finExpense.findUnique({ where: { id }, select: { date: true, bankTransactionId: true } });
    if (!e?.bankTransactionId) return;
    await assertPeriodsOpen(tx, [e.date]);
    await tx.finExpense.update({ where: { id }, data: { bankTransactionId: null } });
  }
}
