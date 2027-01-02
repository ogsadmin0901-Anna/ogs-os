import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { lockBank } from "@/lib/finance/finance-guards";
import { FIN_MSG, ymd } from "@/lib/finance/finance-model";
import { MATCH_SOURCE } from "@/lib/finance/bank-sheet06-model";
import { amountWithFeesOf } from "@/lib/finance/bank-sheet05-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { unlinkLegacy } from "@/lib/finance/bank-match-sync";
import { andWhere, dbDay, payableExpenseWhere } from "@/lib/finance/finance-scope";
import {
  bankPaymentsOverAmount,
  expensePayableOf,
  isApprovalStatus,
  paymentProblem,
  type ApprovalAction,
  type ApprovalStatus,
  type PayableParts,
  type PaymentProblem,
} from "@/lib/finance/expense-tab-model";

// OGS-403 — đợt chi của khoản chi (fin_expense_payment): MỘT nguồn số "Đã thanh toán" cho tab Chi phí, Tab 6 AP, Dashboard, Trang chủ
// Finance, CEO và file xuất. Server-only, chạy TRONG giao dịch ghi (action tự kiểm quyền trước khi gọi).
//  - Thêm đợt chi: khoá dòng khoản chi (FOR UPDATE) → chỉ khoản Đã duyệt, không vượt Còn phải trả (+1 ₫ làm tròn — OGS-432); kỳ của Ngày
//    chi chưa chốt; BNK (nếu có) phải chiều Ra, tổng các đợt chi gắn BNK đó không vượt số tiền giao dịch (+1 ₫) — OGS-432 G1: 1 BNK trả được
//    nhiều khoản chi (khoá dòng BNK). Đợt chi có BNK đi kèm 1 dòng khớp EXP ở Đối soát (bankMatchId) — tạo từ drawer thì tạo dòng khớp mới;
//    tạo từ Đối soát thì nối vào dòng khớp vừa thêm.
//  - OGS-432: Tổng phải trả = gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ (expensePayableOf); khoản chi cũ (2 cột trống) = gồm VAT.
//  - Xoá đợt chi = xoá mềm (deletedAt) + xoá dòng khớp đi kèm (dòng "OS (cũ)" → gỡ luôn liên kết BNK cũ của khoản chi). Ghi lịch sử.

type Tx = Prisma.TransactionClient;

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;

const PROBLEM_MSG: Record<PaymentProblem, string> = {
  notApproved: FIN_MSG.expenseNotApproved,
  amountPositive: FIN_MSG.paymentAmountPositive,
  overOutstanding: FIN_MSG.expenseOverOutstanding,
};

export interface LockedExpense {
  id: string;
  code: string;
  date: Date;
  approvalStatus: ApprovalStatus;
  /** Tổng phải trả (OGS-432: gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ). */
  gross: number;
  /** Σ đợt chi chưa xoá. */
  paid: number;
}

/** OGS-432: phần tiền DB → PayableParts (expensePayableOf). Cột TNCN / phí trống (khoản chi cũ) → như trước. */
export function payablePartsOf(e: {
  amountExVat: Prisma.Decimal | number;
  vatRate: Prisma.Decimal | number;
  pitWithheld?: Prisma.Decimal | number | null;
  fxFeeAmount?: Prisma.Decimal | number | null;
}): Required<PayableParts> {
  return {
    amountExVat: num(e.amountExVat),
    vatRate: num(e.vatRate),
    pitWithheld: e.pitWithheld == null ? null : num(e.pitWithheld),
    fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount),
  };
}

/** Tổng đợt chi chưa xoá của 1 khoản chi. */
export async function paidOfExpense(tx: Tx, expenseId: string, exceptPaymentId?: string): Promise<number> {
  const agg = await tx.finExpensePayment.aggregate({
    where: { expenseId, deletedAt: null, ...(exceptPaymentId ? { id: { not: exceptPaymentId } } : {}) },
    _sum: { amount: true },
  });
  return num(agg._sum.amount);
}

/** Khoá dòng khoản chi tới hết giao dịch (2 người thêm đợt chi cùng lúc → người sau đợi, rồi tính lại số còn phải trả) rồi đọc. */
export async function lockExpense(tx: Tx, id: string): Promise<LockedExpense> {
  const rows = await tx.$queryRaw<
    { id: string; code: string; date: Date; approvalStatus: string; amountExVat: Prisma.Decimal; vatRate: Prisma.Decimal; pitWithheld: Prisma.Decimal | null; fxFeeAmount: Prisma.Decimal | null }[]
  >`
    SELECT "id", "code", "date", "approval_status"::text AS "approvalStatus", "amountExVat", "vatRate", "pit_withheld" AS "pitWithheld", "fx_fee_amount" AS "fxFeeAmount"
    FROM "fin_expense" WHERE "id" = ${id} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new ActionError(FIN_MSG.notFound);
  const approvalStatus = isApprovalStatus(row.approvalStatus) ? row.approvalStatus : "CHO_DUYET";
  return { id: row.id, code: row.code, date: row.date, approvalStatus, gross: expensePayableOf(payablePartsOf(row)), paid: await paidOfExpense(tx, row.id) };
}

/**
 * Đợt chi `amount` gắn BNK: BNK chiều Ra; OGS-432 (G1): tổng các đợt chi đang gắn BNK này + đợt mới ≤ số tiền giao dịch + 1 ₫ (OGS-451: số
 * tiền giao dịch = Money Out + Phí + VAT phí) (1 BNK trả
 * được nhiều khoản chi — trước chỉ 1 đợt chi / BNK); và chưa có dòng khớp EXP cũ (không đi theo đợt chi — khớp Thủ công trước OGS-403) giữa
 * chính BNK này và khoản chi này (tránh 2 dòng khớp cho cùng 1 lần trả). `exceptMatchId` = dòng khớp vừa thêm ở Đối soát mà đợt chi sẽ nối
 * vào. Khoá dòng BNK (người sau đợi).
 */
export async function assertPaymentBank(
  tx: Tx,
  bankId: string,
  expenseId: string,
  amount: number,
  exceptMatchId?: string,
): Promise<{ id: string; code: string; date: Date }> {
  const bank = await lockBank(tx, bankId);
  if (bank.direction !== "OUT") throw new ActionError(FIN_MSG.bankMustBeOut);
  const row = await tx.finBankTransaction.findUnique({ where: { id: bankId }, select: { id: true, code: true, date: true, fee: true, feeVat: true } });
  if (!row) throw new ActionError(FIN_MSG.matchBankNotFound);
  // OGS-451: trần = Money Out + Phí + VAT phí — giao dịch thẻ trả cả phí ngoại tệ nằm trong Tổng phải trả của khoản chi.
  const cap = amountWithFeesOf({ direction: bank.direction, amount: bank.amount, fee: row.fee == null ? null : num(row.fee), feeVat: row.feeVat == null ? null : num(row.feeVat) });
  const used = await tx.finExpensePayment.aggregate({ where: { bankTxnId: bankId, deletedAt: null }, _sum: { amount: true } });
  if (bankPaymentsOverAmount({ amount: cap, allocated: num(used._sum.amount) }, amount)) throw new ActionError(FIN_MSG.paymentBankOverAmount);
  const oldMatch = await tx.finBankMatch.findFirst({
    where: { bankTransactionId: bankId, expenseId, expensePayment: { is: null }, ...(exceptMatchId ? { id: { not: exceptMatchId } } : {}) },
    select: { id: true },
  });
  if (oldMatch) throw new ActionError(FIN_MSG.paymentBankMatchedOld);
  return { id: row.id, code: row.code, date: row.date };
}

export async function logApproval(tx: Tx, expenseId: string, action: ApprovalAction, userId: string | null, note: string | null = null): Promise<void> {
  await tx.finExpenseApprovalLog.create({ data: { expenseId, action, byUserId: userId, note: note ? note.slice(0, 1000) : null } });
}

export interface NewPayment {
  expenseId: string;
  amount: number;
  paidDate: Date;
  note: string | null;
  bankTxnId: string | null;
}

/**
 * Thêm 1 đợt chi. `match`:
 *  - "create": đợt chi có BNK → tạo dòng khớp EXP mới ở Đối soát (thêm từ drawer).
 *  - { id }: nối vào dòng khớp có sẵn (dòng khớp EXP vừa thêm ở Đối soát).
 */
export async function createExpensePayment(tx: Tx, input: NewPayment, userId: string, match: "create" | { id: string }): Promise<{ id: string }> {
  const e = await lockExpense(tx, input.expenseId);
  const problem = paymentProblem(e, input.amount);
  if (problem) throw new ActionError(PROBLEM_MSG[problem]);
  await assertPeriodsOpen(tx, [input.paidDate]);
  const bank = input.bankTxnId ? await assertPaymentBank(tx, input.bankTxnId, e.id, input.amount, match === "create" ? undefined : match.id) : null;
  let bankMatchId: string | null = null;
  if (bank && match === "create") {
    const code = await nextFinanceCode(tx, "MAT");
    const m = await tx.finBankMatch.create({
      data: {
        code,
        bankTransactionId: bank.id,
        docType: "EXP",
        docCode: e.code,
        expenseId: e.id,
        amount: input.amount,
        source: MATCH_SOURCE.MANUAL,
        note: input.note,
        createdById: userId,
      },
      select: { id: true },
    });
    bankMatchId = m.id;
  } else if (bank && match !== "create") {
    bankMatchId = match.id;
  }
  const row = await tx.finExpensePayment.create({
    data: { expenseId: e.id, amount: input.amount, paidDate: input.paidDate, note: input.note, bankTxnId: bank?.id ?? null, bankMatchId, createdById: userId },
    select: { id: true },
  });
  await logApproval(tx, e.id, "THEM_DOT_CHI", userId, [vnd(input.amount), bank?.code].filter(Boolean).join(" · "));
  return row;
}

/**
 * Dòng khớp EXP vừa thêm / vừa đổi sang khoản chi khác (Đối soát, Nhập từ Sheet) → tạo đợt chi đi kèm: số tiền = Amount matched, ngày chi =
 * ngày giao dịch, nối vào chính dòng khớp. Chặn như thêm đợt chi: khoản chưa duyệt, vượt Còn phải trả, BNK đã gắn đợt khác, kỳ đã chốt.
 */
export async function paymentForBankMatch(
  tx: Tx,
  match: { id: string; bankTransactionId: string; expenseId: string; amount: number; note: string | null },
  userId: string,
): Promise<void> {
  const bank = await tx.finBankTransaction.findUnique({ where: { id: match.bankTransactionId }, select: { date: true } });
  if (!bank) throw new ActionError(FIN_MSG.matchBankNotFound);
  await createExpensePayment(
    tx,
    { expenseId: match.expenseId, amount: match.amount, paidDate: bank.date, note: match.note, bankTxnId: match.bankTransactionId },
    userId,
    { id: match.id },
  );
}

/**
 * Xoá mềm 1 đợt chi + ghi lịch sử. `removeMatch` = xoá dòng khớp đi kèm (xoá từ drawer); xoá dòng khớp ở Đối soát thì nơi gọi tự xoá dòng.
 * `requireApproved` = chỉ xoá được khi khoản chi Đã duyệt (xoá từ drawer — spec mục 8); xoá dòng khớp ở Đối soát không kiểm.
 * Dòng khớp "OS (cũ)" (khoản chi cũ nối BNK) → gỡ luôn liên kết BNK cũ của khoản chi (bank-match-sync.ts unlinkLegacy).
 */
export async function softDeleteExpensePayment(
  tx: Tx,
  paymentId: string,
  userId: string,
  opts: { removeMatch: boolean; requireApproved: boolean },
): Promise<{ expenseId: string }> {
  const p = await tx.finExpensePayment.findUnique({
    where: { id: paymentId },
    select: { id: true, expenseId: true, amount: true, paidDate: true, deletedAt: true, bankTxn: { select: { code: true } }, bankMatch: { select: { id: true, legacyRef: true } } },
  });
  if (!p || p.deletedAt) throw new ActionError(FIN_MSG.paymentNotFound);
  if (opts.requireApproved && (await lockExpense(tx, p.expenseId)).approvalStatus !== "DA_DUYET") throw new ActionError(FIN_MSG.paymentDeleteNotApproved);
  await assertPeriodsOpen(tx, [p.paidDate]);
  await tx.finExpensePayment.update({ where: { id: p.id }, data: { deletedAt: new Date(), deletedById: userId, bankMatchId: null } });
  if (opts.removeMatch && p.bankMatch) {
    if (p.bankMatch.legacyRef) await unlinkLegacy(tx, p.bankMatch.legacyRef);
    await tx.finBankMatch.delete({ where: { id: p.bankMatch.id } });
  }
  await logApproval(tx, p.expenseId, "XOA_DOT_CHI", userId, [vnd(num(p.amount)), p.bankTxn?.code].filter(Boolean).join(" · "));
  return { expenseId: p.expenseId };
}

// ---------- Đọc: Đã thanh toán theo khoản chi (Phải trả của Dashboard / Trang chủ / CEO / file xuất) ----------

/** Σ đợt chi chưa xoá theo khoản chi (khoản chi thoả `where`), chỉ đợt có Ngày chi ≤ `to` (nếu truyền). Không tự kiểm quyền. */
export async function paidByExpense(where: Prisma.FinExpenseWhereInput, to?: string): Promise<Map<string, number>> {
  const rows = await db.finExpensePayment.groupBy({
    by: ["expenseId"],
    where: { deletedAt: null, ...(to ? { paidDate: { lte: dbDay(to) } } : {}), expense: { is: where } },
    _sum: { amount: true },
  });
  return new Map(rows.map((r) => [r.expenseId, num(r._sum.amount)]));
}

export interface PayableFact {
  id: string;
  amountExVat: number;
  vatRate: number;
  /** OGS-432: thuế TNCN khấu trừ / phí ngoại tệ (trống = khoản chi cũ). */
  pitWithheld: number | null;
  fxFeeAmount: number | null;
  /** Đã thanh toán tới ngày `to`. */
  paid: number;
}

/**
 * Khoản chi tính vào Phải trả tới ngày `to`: ĐÃ DUYỆT, ngày chi ≤ To (payableExpenseWhere) + `scope`; kèm Đã thanh toán = Σ đợt chi có
 * Ngày chi ≤ To. Còn phải trả = Tổng phải trả (OGS-432: gồm VAT − thuế TNCN + phí ngoại tệ) − Đã thanh toán (> 0 mới tính). Không tự kiểm
 * quyền — nơi gọi đã kiểm.
 */
export async function loadPayableFacts(to: string, scope: Prisma.FinExpenseWhereInput | null = null): Promise<PayableFact[]> {
  const where = andWhere<Prisma.FinExpenseWhereInput>(payableExpenseWhere(to), scope);
  const [rows, paid] = await Promise.all([
    db.finExpense.findMany({ where, select: { id: true, amountExVat: true, vatRate: true, pitWithheld: true, fxFeeAmount: true } }),
    paidByExpense(where, to),
  ]);
  return rows.map((e) => ({ id: e.id, ...payablePartsOf(e), paid: paid.get(e.id) ?? 0 }));
}

/** Ngày "YYYY-MM-DD" của đợt chi gần nhất trong danh sách (null khi trống). */
export function lastPaidDateOf(payments: readonly { paidDate: Date }[]): string | null {
  let last: string | null = null;
  for (const p of payments) {
    const d = ymd(p.paidDate);
    if (d && (!last || d > last)) last = d;
  }
  return last;
}
