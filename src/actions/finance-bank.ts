"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode, raiseFinanceCounter } from "@/lib/finance/finance-codes";
import { legSumOnBank, lockBank } from "@/lib/finance/finance-guards";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import {
  bankMatchSchema,
  bankMonthSchema,
  bankSchema,
  FIN_MSG,
  idSchema,
  parseFinanceInput,
  type BankInput,
  type BankMatchInput,
} from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { bankSeqOf, directionOf, SOURCE_FILE_OS } from "@/lib/finance/bank-sheet05-model";
import { MATCH_SOURCE } from "@/lib/finance/bank-sheet06-model";
import { unlinkLegacy } from "@/lib/finance/bank-match-sync";

// Giao dịch ngân hàng BNK-YYYY-#### (OGS-69) + Đối soát ngân hàng (OGS-250). Chỉ finance.manage (requireFinanceManage — kiểm ĐẦU TIÊN).
//  - Giao dịch: các cột nhập của sheet 05 (form Thêm / Sửa). Money In / Money Out → Chiều + Số tiền (1 dòng chỉ có 1 trong 2). Khóa kỳ theo
//    Transaction Date (cũ + mới). Đang được chặng thu / khoản chi nối: không đổi chiều, không giảm số tiền dưới tổng các chặng đã nối.
//    Còn dòng khớp ở Đối soát → không xóa được ("xóa dòng khớp trước"). Tạo tay → Nguồn file "OS".
//  - Dòng khớp (bảng A sheet 06): MAT-NNNN tự cấp; INV / EXP phải là hóa đơn / khoản chi có thật; Amount matched > 0. Dòng "OS (cũ)" chỉ
//    sửa Ghi chú; xoá → gỡ liên kết cũ (bank-match-sync.ts unlinkLegacy). OGS-404: tháng đã chốt (Transaction Date) → không thêm / sửa /
//    xoá phân bổ (sửa riêng Ghi chú dòng "OS (cũ)" vẫn được) — cùng luật với Nhập từ Sheet.
//  - Số sao kê tháng (bảng B sheet 06): 4 ô theo tháng; tháng đã chốt → không sửa.

type Tx = Prisma.TransactionClient;

/** Dữ liệu ghi DB của form giao dịch (trừ mã). */
function bankData(data: BankInput, fallback: "IN" | "OUT") {
  const { direction, amount } = directionOf(data.moneyIn, data.moneyOut, fallback);
  return {
    date: data.date,
    direction,
    amount,
    txnTime: data.txnTime,
    reference: data.reference,
    counterBank: data.counterBank,
    counterAccount: data.counterAccount,
    counterparty: data.counterparty,
    content: data.content,
    fee: data.fee,
    feeVat: data.feeVat,
    statementBalance: data.statementBalance,
    cashflowCategory: data.cashflowCategory,
    reviewFlag: data.reviewFlag,
    note: data.note,
  };
}

/** Mã nhập tay: không trùng giao dịch khác; dạng BNK-YYYY-NNNN thì đẩy bộ đếm BNK lên để mã tự cấp sau này không trùng. */
async function assertCodeFree(tx: Tx, code: string, exceptId?: string): Promise<void> {
  const hit = await tx.finBankTransaction.findFirst({ where: { code: { equals: code, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (hit) throw new ActionError(FIN_MSG.bankCodeTaken);
  const seq = bankSeqOf(code);
  if (seq !== null && seq < 1_000_000_000) await raiseFinanceCounter(tx, "BNK", seq);
}

function rethrowCode(err: unknown): never {
  if (isUniqueViolationError(err)) throw new ActionError(FIN_MSG.bankCodeTaken);
  throw err;
}

export async function createFinBankTransaction(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(bankSchema, input);
  const created = await db
    .$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [data.date]);
      if (data.code) await assertCodeFree(tx, data.code);
      const code = data.code ?? (await nextFinanceCode(tx, "BNK"));
      return tx.finBankTransaction.create({
        data: { ...bankData(data, "OUT"), code, sourceFile: SOURCE_FILE_OS, createdById: session.user.id },
        select: { id: true, code: true },
      });
    })
    .catch(rethrowCode);
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinBankTransaction(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const bankId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(bankSchema, input);
  await db
    .$transaction(async (tx) => {
      const old = await tx.finBankTransaction.findUnique({
        where: { id: bankId },
        select: { date: true, code: true, _count: { select: { legs: true, expenses: true } } },
      });
      if (!old) throw new ActionError(FIN_MSG.notFound);
      await assertPeriodsOpen(tx, [old.date, data.date]);
      const locked = await lockBank(tx, bankId);
      const next = bankData(data, locked.direction === "IN" ? "IN" : "OUT");
      if (locked.direction !== next.direction && old._count.legs + old._count.expenses > 0) throw new ActionError(FIN_MSG.bankDirectionLinked);
      if ((await legSumOnBank(tx, bankId)) > next.amount) throw new ActionError(FIN_MSG.bankAmountBelowLinked);
      const code = data.code ?? old.code;
      if (code !== old.code) await assertCodeFree(tx, code, bankId);
      await tx.finBankTransaction.update({ where: { id: bankId }, data: { ...next, code } });
    })
    .catch(rethrowCode);
  revalidatePath("/finance", "layout");
}

export async function deleteFinBankTransaction(id: unknown): Promise<void> {
  await requireFinanceManage();
  const bankId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finBankTransaction.findUnique({
      where: { id: bankId },
      select: { date: true, _count: { select: { legs: true, expenses: true, matches: true } } },
    });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    if (old._count.matches > 0) throw new ActionError(FIN_MSG.bankHasMatches);
    if (old._count.legs + old._count.expenses > 0) throw new ActionError(FIN_MSG.deleteBank);
    await assertPeriodsOpen(tx, [old.date]);
    await tx.finBankTransaction.delete({ where: { id: bankId } });
  });
  revalidatePath("/finance", "layout");
}

// ---------- Dòng khớp (bảng A sheet 06) ----------

/** Chứng từ của dòng khớp: INV / EXP tra đúng hóa đơn / khoản chi (không có → lỗi); CAP / TD / OTH giữ Doc_ID đã nhập. */
async function resolveDoc(tx: Tx, data: BankMatchInput): Promise<{ docCode: string; invoiceId: string | null; expenseId: string | null }> {
  const notFound = () => new ActionError(FIN_MSG.matchDocNotFound.replace("{code}", data.docCode));
  if (data.docType === "INV") {
    const inv = await tx.finInvoice.findFirst({ where: { code: { equals: data.docCode, mode: "insensitive" } }, select: { id: true, code: true } });
    if (!inv) throw notFound();
    return { docCode: inv.code, invoiceId: inv.id, expenseId: null };
  }
  if (data.docType === "EXP") {
    const e = await tx.finExpense.findFirst({ where: { code: { equals: data.docCode, mode: "insensitive" } }, select: { id: true, code: true } });
    if (!e) throw notFound();
    return { docCode: e.code, invoiceId: null, expenseId: e.id };
  }
  return { docCode: data.docCode, invoiceId: null, expenseId: null };
}

/** Giao dịch của dòng khớp phải có thật → Transaction Date (để chặn kỳ đã chốt). */
async function bankDateOf(tx: Tx, bankId: string): Promise<Date> {
  const bank = await tx.finBankTransaction.findUnique({ where: { id: bankId }, select: { date: true } });
  if (!bank) throw new ActionError(FIN_MSG.matchBankNotFound);
  return bank.date;
}

export async function createFinBankMatch(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(bankMatchSchema, input);
  const created = await db.$transaction(async (tx) => {
    // OGS-404: tháng đã chốt (theo Transaction Date) → không thêm phân bổ — cùng luật với Nhập từ Sheet (bảng A).
    await assertPeriodsOpen(tx, [await bankDateOf(tx, data.bankTransactionId)]);
    const doc = await resolveDoc(tx, data);
    const code = await nextFinanceCode(tx, "MAT");
    return tx.finBankMatch.create({
      data: {
        code,
        bankTransactionId: data.bankTransactionId,
        docType: data.docType,
        ...doc,
        amount: data.amount,
        source: MATCH_SOURCE.MANUAL,
        note: data.note,
        createdById: session.user.id,
      },
      select: { id: true, code: true },
    });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinBankMatch(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const matchId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(bankMatchSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finBankMatch.findUnique({
      where: { id: matchId },
      select: { legacyRef: true, bankTransactionId: true, docType: true, docCode: true, amount: true, bankTransaction: { select: { date: true } } },
    });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    if (old.legacyRef) {
      // Dòng "OS (cũ)": số tiền / chứng từ / giao dịch đi theo chặng thu / khoản chi — chỉ sửa Ghi chú.
      const same =
        old.bankTransactionId === data.bankTransactionId &&
        old.docType === data.docType &&
        old.docCode.toUpperCase() === data.docCode.toUpperCase() &&
        Number(old.amount) === data.amount;
      if (!same) throw new ActionError(FIN_MSG.matchLegacyLocked);
      await tx.finBankMatch.update({ where: { id: matchId }, data: { note: data.note } });
      return;
    }
    // OGS-404: tháng đã chốt (giao dịch cũ + mới) → không sửa phân bổ.
    await assertPeriodsOpen(tx, [old.bankTransaction.date, await bankDateOf(tx, data.bankTransactionId)]);
    const doc = await resolveDoc(tx, data);
    await tx.finBankMatch.update({
      where: { id: matchId },
      data: { bankTransactionId: data.bankTransactionId, docType: data.docType, ...doc, amount: data.amount, note: data.note },
    });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinBankMatch(id: unknown): Promise<void> {
  await requireFinanceManage();
  const matchId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finBankMatch.findUnique({ where: { id: matchId }, select: { legacyRef: true, bankTransaction: { select: { date: true } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    // OGS-404: tháng đã chốt → không xoá phân bổ.
    await assertPeriodsOpen(tx, [old.bankTransaction.date]);
    if (old.legacyRef) await unlinkLegacy(tx, old.legacyRef);
    await tx.finBankMatch.delete({ where: { id: matchId } });
  });
  revalidatePath("/finance", "layout");
}

// ---------- Số sao kê tháng (bảng B sheet 06) ----------

export async function saveFinBankMonthStatement(input: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(bankMonthSchema, input);
  await db.$transaction(async (tx) => {
    await assertPeriodsOpen(tx, [parseDateOnly(`${data.month}-01`)]);
    const values = { opening: data.opening, totalCredit: data.totalCredit, totalDebit: data.totalDebit, closing: data.closing, updatedById: session.user.id };
    await tx.finBankMonthStatement.upsert({ where: { month: data.month }, create: { month: data.month, ...values }, update: values });
  });
  revalidatePath("/finance", "layout");
}
