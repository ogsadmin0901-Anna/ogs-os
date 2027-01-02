"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import { requireFinanceBankSheet } from "@/lib/finance/finance-access";
import { nextFinanceCode, raiseFinanceCounter } from "@/lib/finance/finance-codes";
import { legSumOnBank, lockBank } from "@/lib/finance/finance-guards";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { FIN_MSG } from "@/lib/finance/finance-model";

import { loadBankRows, loadReconciliation } from "@/lib/finance/finance-queries";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { payablePartsOf, paymentForBankMatch } from "@/lib/finance/expense-payments";
import { expensePayableOf } from "@/lib/finance/expense-tab-model";
import { ymd } from "@/lib/finance/finance-model";
import { legForBankMatch } from "@/lib/finance/bank-match-sync";
import { syncDepositsFromBank } from "@/lib/finance/deposit-queries";
import { foWorkbookFromUpload, type FoSourceError } from "@/lib/finance/bank-sheet-source";
import { amountWithFeesOf, bankSeqOf, locateFoSheet05, sheet05Key, type BankTxnPatch } from "@/lib/finance/bank-sheet05-model";
import { codeKey, locateSheet06, monthInputsOf, type Sheet06FileError } from "@/lib/finance/bank-sheet06-model";
import {
  foSignature,
  matSeqOf,
  planFoImport,
  type ExistingMatch,
  type FoCounts,
  type FoDiffRow,
  type FoErrorRow,
  type FoLookups,
  type FoPlan,
  type MonthInputs,
} from "@/lib/finance/bank-fo-sheet-model";

// OGS-395 — "Nhập từ Sheet" (tab Giao dịch NH + tab Đối soát): file .xlsx tải từ FO → sheet 05 + bảng A, bảng B của sheet 06.
// Quyền riêng finance.bank.sheet (CEO, Finance; Kế toán không) — requireFinanceBankSheet kiểm ĐẦU TIÊN, kể cả gọi thẳng action.
//  1. previewBankSheetImport: chỉ đọc — đọc file, đối chiếu (bank-fo-sheet-model planFoImport): số dòng mới, danh sách lệch, lỗi.
//  2. confirmBankSheetImport: đọc lại file, đối chiếu lại; file / kế hoạch khác lúc xem trước → không ghi ("changed"). OGS-432: dòng Lỗi bị
//     bỏ qua, các dòng khác vẫn lưu (trước: có dòng Lỗi → không ghi gì). Trong 1 giao dịch: tạo dòng mới 3 bảng (giữ Bank_Txn_ID / Match_ID
//     của file) + cập nhật ĐÚNG các dòng lệch người dùng chọn (dòng bị chặn — tháng đã chốt, "OS (cũ)" — không cập nhật được). Kiểm khóa kỳ
//     trong giao dịch; đẩy bộ đếm BNK / MAT lên. Dòng khớp INV / EXP mới mà máy chủ chặn lúc lưu (vd vừa có người thêm đợt chi) → chỉ bỏ
//     dòng đó (SAVEPOINT), trả danh sách dòng bỏ qua kèm lý do.
// OGS-403: dòng EXP = khớp NH cho khoản chi → tạo / gắn đợt chi (expense-payments.ts paymentForBankMatch), cùng chốt chặn với Đối soát:
//   khoản chưa duyệt báo lỗi ngay ở bước xem trước; lúc lưu server kiểm lại (chưa duyệt / vượt Còn phải trả / BNK đã gắn đợt khác).
// OGS-405: dòng INV (giao dịch chiều Vào) = khớp NH cho hóa đơn → tạo đợt thu đi kèm (bank-match-sync.ts legForBankMatch).
// Không ghi dữ liệu ngân hàng vào log. Lỗi nghiệp vụ trả mã (chữ ở messages components.finance.bankSheet).

export type BankSheetFileError = FoSourceError | "missingSheet05" | "badHeader05" | Sheet06FileError;

export type BankSheetPreview =
  | { ok: true; fileName: string; fileHash: string; signature: string; counts: FoCounts; diffs: FoDiffRow[]; errors: FoErrorRow[] }
  | { ok: false; error: BankSheetFileError };

export type BankSheetConfirm =
  | {
      ok: true;
      created: Record<"05" | "06A" | "06B", number>;
      updated: number;
      /** OGS-432: số dòng Lỗi của bản xem trước (bỏ qua, không lưu). */
      skippedErrors: number;
      /** OGS-432: dòng khớp bị máy chủ chặn lúc lưu (bỏ qua) — Match_ID + lý do. */
      skippedRows: { code: string; message: string }[];
    }
  | { ok: false; error: BankSheetFileError | "changed" };

type Tx = Prisma.TransactionClient;

async function loadLookups(): Promise<FoLookups> {
  const [banks, recon, invoices, expenses, locks, paidRows, bankPaidRows] = await Promise.all([
    loadBankRows(),
    loadReconciliation({ withOptions: false }),
    db.finInvoice.findMany({ select: { code: true } }),
    db.finExpense.findMany({
      select: { id: true, code: true, approvalStatus: true, date: true, amountExVat: true, vatRate: true, pitWithheld: true, fxFeeAmount: true, fxFeePct: true },
    }),
    db.finPeriodLock.findMany({ select: { month: true } }),
    // OGS-432: Đã thanh toán theo khoản chi + Σ đợt chi theo BNK — kiểm số của dòng EXP ngay ở bản xem trước.
    db.finExpensePayment.groupBy({ by: ["expenseId"], where: { deletedAt: null }, _sum: { amount: true } }),
    db.finExpensePayment.groupBy({ by: ["bankTxnId"], where: { deletedAt: null, bankTxnId: { not: null } }, _sum: { amount: true } }),
  ]);
  const paidOf = new Map(paidRows.map((p) => [p.expenseId, Number(p._sum.amount ?? 0)]));
  const bankPaid = new Map(bankPaidRows.map((p) => [p.bankTxnId ?? "", Number(p._sum.amount ?? 0)]));
  const byKey = new Map<string, string>();
  for (const b of banks) {
    const k = sheet05Key(b.date, b.reference, Number(b.sheet["Money In"] ?? 0), Number(b.sheet["Money Out"] ?? 0));
    if (!byKey.has(k)) byKey.set(k, b.code);
  }
  const lockedMonths = new Set(locks.map((l) => l.month));
  return {
    sheet05: { byCode: new Map(banks.map((b) => [codeKey(b.code), b.sheet])), byKey, lockedMonths },
    bankDates: new Map(banks.map((b) => [codeKey(b.code), b.date])),
    matches: new Map<string, ExistingMatch>(recon.matches.map((m) => [codeKey(m.code), { record: m.record, legacy: m.legacy }])),
    invoiceCodes: new Set(invoices.map((i) => codeKey(i.code))),
    expenseCodes: new Set(expenses.map((e) => codeKey(e.code))),
    unapprovedExpenseCodes: new Set(expenses.filter((e) => e.approvalStatus !== "DA_DUYET").map((e) => codeKey(e.code))),
    expenseMoney: new Map(
      expenses.map((e) => [
        codeKey(e.code),
        { payable: expensePayableOf(payablePartsOf(e)), paid: paidOf.get(e.id) ?? 0, date: ymd(e.date)!, fx: (e.fxFeeAmount != null && Number(e.fxFeeAmount) > 0) || (e.fxFeePct != null && Number(e.fxFeePct) > 0) },
      ]),
    ),
    // OGS-451: trần đợt chi trên 1 BNK = Money Out + Phí + VAT phí (cùng luật assertPaymentBank).
    bankPayments: new Map(banks.filter((b) => b.direction === "OUT").map((b) => [codeKey(b.code), { amount: amountWithFeesOf(b), allocated: bankPaid.get(b.id) ?? 0 }])),
    statements: new Map(recon.months.filter((m) => m.hasStatement).map((m) => [m.month, monthInputsOf(m.record)])),
    lockedMonths,
  };
}

async function planOf(formData: FormData): Promise<{ ok: true; fileName: string; fileHash: string; plan: FoPlan } | { ok: false; error: BankSheetFileError }> {
  const src = await foWorkbookFromUpload(formData);
  if (!src.ok) return src;
  const s05 = locateFoSheet05(src.book.sheets);
  if (!s05.ok) return s05;
  const s06 = locateSheet06(src.book.sheets);
  if (!s06.ok) return s06;
  const plan = planFoImport({ sheet05: s05.rows, sheet06A: s06.a, sheet06B: s06.b }, await loadLookups());
  return { ok: true, fileName: src.book.name, fileHash: createHash("sha256").update(src.book.bytes).digest("hex"), plan };
}

/** Bước xem trước — chỉ đọc, không ghi gì. */
export async function previewBankSheetImport(formData: FormData): Promise<BankSheetPreview> {
  await requireFinanceBankSheet();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const { plan } = r;
  return { ok: true, fileName: r.fileName, fileHash: r.fileHash, signature: foSignature(plan), counts: plan.counts, diffs: plan.diffs, errors: plan.errors };
}

// ---------- Ghi ----------

/** Patch của dòng sheet 05 → dữ liệu ghi DB (chỉ các cột lệch). */
function bankUpdateData(patch: BankTxnPatch): Prisma.FinBankTransactionUpdateInput {
  const { date, ...rest } = patch;
  return { ...rest, ...(date ? { date: parseDateOnly(date)! } : {}) };
}

async function updateBank(tx: Tx, code: string, patch: BankTxnPatch): Promise<void> {
  const old = await tx.finBankTransaction.findFirst({
    where: { code: { equals: code, mode: "insensitive" } },
    select: { id: true, date: true, _count: { select: { legs: true, expenses: true } } },
  });
  if (!old) throw new ActionError(FIN_MSG.notFound);
  await assertPeriodsOpen(tx, [old.date, patch.date ? parseDateOnly(patch.date) : null]);
  if (patch.direction !== undefined || patch.amount !== undefined) {
    // Như Sửa giao dịch: đang được chặng thu / khoản chi nối → không đổi chiều, không giảm dưới tổng các chặng đã nối.
    const locked = await lockBank(tx, old.id);
    if (patch.direction && patch.direction !== locked.direction && old._count.legs + old._count.expenses > 0) throw new ActionError(FIN_MSG.bankDirectionLinked);
    if (patch.amount !== undefined && (await legSumOnBank(tx, old.id)) > patch.amount) throw new ActionError(FIN_MSG.bankAmountBelowLinked);
  }
  await tx.finBankTransaction.update({ where: { id: old.id }, data: bankUpdateData(patch) });
}

interface Refs {
  banks: Map<string, { id: string; date: Date }>;
  invoices: Map<string, { id: string; code: string }>;
  expenses: Map<string, { id: string; code: string }>;
}

async function loadRefs(tx: Tx): Promise<Refs> {
  const [banks, invoices, expenses] = await Promise.all([
    tx.finBankTransaction.findMany({ select: { id: true, code: true, date: true } }),
    tx.finInvoice.findMany({ select: { id: true, code: true } }),
    tx.finExpense.findMany({ select: { id: true, code: true } }),
  ]);
  return {
    banks: new Map(banks.map((b) => [codeKey(b.code), { id: b.id, date: b.date }])),
    invoices: new Map(invoices.map((i) => [codeKey(i.code), i])),
    expenses: new Map(expenses.map((e) => [codeKey(e.code), e])),
  };
}

/** Bank_Txn_ID + chứng từ của dòng khớp → id (INV / EXP lấy mã đúng như bản ghi). Không có → ActionError (dữ liệu vừa đổi). */
function resolveMatchRefs(refs: Refs, m: { bankCode: string; docType: string; docCode: string }) {
  const bank = refs.banks.get(codeKey(m.bankCode));
  if (!bank) throw new ActionError(FIN_MSG.matchBankNotFound);
  const notFound = () => new ActionError(FIN_MSG.matchDocNotFound.replace("{code}", m.docCode));
  if (m.docType === "INV") {
    const inv = refs.invoices.get(codeKey(m.docCode));
    if (!inv) throw notFound();
    return { bank, docCode: inv.code, invoiceId: inv.id, expenseId: null };
  }
  if (m.docType === "EXP") {
    const e = refs.expenses.get(codeKey(m.docCode));
    if (!e) throw notFound();
    return { bank, docCode: e.code, invoiceId: null, expenseId: e.id };
  }
  return { bank, docCode: m.docCode, invoiceId: null, expenseId: null };
}

/**
 * OGS-432: chạy `run` trong SAVEPOINT — máy chủ chặn dòng này (ActionError, vd vượt Còn phải trả vì vừa có người thêm đợt chi) → quay lui
 * riêng dòng đó, ghi vào `skipped`, các dòng khác vẫn lưu. Lỗi khác (DB, mất kết nối) → ném tiếp (cả lần lưu quay lui).
 */
async function skippable(tx: Tx, code: string, skipped: { code: string; message: string }[], run: () => Promise<void>): Promise<void> {
  await tx.$executeRawUnsafe("SAVEPOINT ogs_fo_row");
  try {
    await run();
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT ogs_fo_row");
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT ogs_fo_row");
    skipped.push({ code, message: err.message });
  }
}

/** Lỗi nghiệp vụ của 1 dòng khớp (vd khoản chi chưa duyệt) → ghi kèm Match_ID để người dùng biết sửa dòng nào. */
async function withRowCode<T>(code: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(FIN_MSG.sheetRowError.replace("{code}", code).replace("{message}", err.message));
    throw err;
  }
}

const monthStart = (month: string) => parseDateOnly(`${month}-01`);
const monthData = (v: Partial<MonthInputs>) => ({ opening: v.opening, totalCredit: v.totalCredit, totalDebit: v.totalDebit, closing: v.closing });

/**
 * Bước Lưu — formData: file + fileHash + signature (lúc xem trước) + selected (JSON mảng id dòng lệch người dùng chọn cập nhật).
 * OGS-432: dòng Lỗi → bỏ qua, các dòng khác vẫn lưu. Dòng lệch không chọn → bỏ qua (không ghi đè).
 */
export async function confirmBankSheetImport(formData: FormData): Promise<BankSheetConfirm> {
  const { session } = await requireFinanceBankSheet();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const { plan } = r;
  if (formData.get("fileHash") !== r.fileHash || formData.get("signature") !== foSignature(plan)) return { ok: false, error: "changed" };
  const skippedErrors = plan.errors.length;
  const skippedRows: { code: string; message: string }[] = [];
  let selected: unknown;
  try {
    selected = JSON.parse(String(formData.get("selected") ?? "[]"));
  } catch {
    selected = null;
  }
  if (!Array.isArray(selected) || selected.some((id) => typeof id !== "string" || !plan.updates.has(id))) return { ok: false, error: "changed" };
  const chosen = [...new Set(selected as string[])].map((id) => plan.updates.get(id)!);
  const { bank, matches, months } = plan.creates;
  if (bank.length + matches.length + months.length + chosen.length === 0) return { ok: true, created: { "05": 0, "06A": 0, "06B": 0 }, updated: 0, skippedErrors, skippedRows };
  const userId = session.user.id;
  try {
    await db.$transaction(
      async (tx) => {
        // 1. Giao dịch NH mới (sheet 05).
        if (bank.length > 0) {
          await assertPeriodsOpen(
            tx,
            bank.map((c) => parseDateOnly(c.date)),
          );
          const maxSeq = Math.max(0, ...bank.map((c) => (c.code ? (bankSeqOf(c.code) ?? 0) : 0)).filter((n) => n < 1_000_000_000));
          if (maxSeq > 0) await raiseFinanceCounter(tx, "BNK", maxSeq);
          const data = [];
          for (const c of bank) {
            data.push({
              code: c.code ?? (await nextFinanceCode(tx, "BNK")),
              date: parseDateOnly(c.date)!,
              direction: c.direction,
              amount: c.amount,
              account: c.account,
              txnTime: c.txnTime,
              reference: c.reference,
              counterBank: c.counterBank,
              counterAccount: c.counterAccount,
              counterparty: c.counterparty,
              content: c.content,
              fee: c.fee,
              feeVat: c.feeVat,
              statementBalance: c.statementBalance,
              cashflowCategory: c.cashflowCategory,
              reviewFlag: c.reviewFlag,
              note: c.note,
              sourceFile: r.fileName,
              createdById: userId,
            });
          }
          await tx.finBankTransaction.createMany({ data });
        }
        // 2. Cập nhật sheet 05 đã chọn (trước bảng A — dòng khớp đọc ngày NH mới).
        for (const u of chosen) if (u.table === "05") await updateBank(tx, u.code, u.patch);
        const refs = matches.length > 0 || chosen.some((u) => u.table === "06A") ? await loadRefs(tx) : null;
        // 3. Dòng khớp mới (bảng A) — giữ Match_ID của file. OGS-446: đẩy bộ đếm MAT tới số lớn nhất của MỌI dòng bảng A trong file (kể cả dòng
        // Lỗi bị bỏ qua) để OS không tự cấp trùng Match_ID FO sẽ nhập lại; dòng renumber (Match_ID đã bị dòng khớp khác dùng) → OS cấp mã mới.
        const reserve = Math.max(plan.reserveMatchSeq, ...matches.filter((m) => !m.renumber).map((m) => matSeqOf(m.code) ?? 0).filter((n) => n < 1_000_000_000));
        if (reserve > 0) await raiseFinanceCounter(tx, "MAT", reserve);
        if (matches.length > 0 && refs) {
          const codes = new Map<number, string>();
          for (const m of matches) if (m.renumber) codes.set(m.line, await nextFinanceCode(tx, "MAT"));
          const rows = matches.map((m) => {
            const ref = resolveMatchRefs(refs, m);
            const data = {
              code: codes.get(m.line) ?? m.code,
              bankTransactionId: ref.bank.id,
              docType: m.docType,
              docCode: ref.docCode,
              invoiceId: ref.invoiceId,
              expenseId: ref.expenseId,
              amount: m.amount,
              source: m.source,
              note: m.note,
              createdById: userId,
            };
            return { code: m.code, data, expenseId: ref.expenseId, invoiceId: ref.invoiceId };
          });
          const plain = rows.filter((x) => !x.expenseId && !x.invoiceId).map((x) => x.data);
          if (plain.length > 0) await tx.finBankMatch.createMany({ data: plain });
          // OGS-403: dòng EXP = khớp NH cho khoản chi → tạo từng dòng + đợt chi đi kèm (như Thêm dòng khớp ở Đối soát): khoản chưa duyệt,
          // vượt Còn phải trả, BNK đã gắn đợt chi khác → chặn cả lần lưu.
          // OGS-432: dòng bị chặn lúc lưu → chỉ bỏ dòng đó (skippable), không quay lui cả lần lưu.
          for (const x of rows) {
            if (!x.expenseId) continue;
            const expenseId = x.expenseId;
            await skippable(tx, x.code, skippedRows, async () => {
              const row = await tx.finBankMatch.create({ data: x.data, select: { id: true } });
              await paymentForBankMatch(tx, { id: row.id, bankTransactionId: x.data.bankTransactionId, expenseId, amount: x.data.amount, note: x.data.note }, userId);
            });
          }
          // OGS-405: dòng INV (giao dịch chiều Vào) = khớp NH cho hóa đơn → tạo đợt thu đi kèm (như Thêm dòng khớp ở Đối soát).
          for (const x of rows) {
            if (!x.invoiceId || x.expenseId) continue;
            const invoiceId = x.invoiceId;
            await skippable(tx, x.code, skippedRows, async () => {
              const row = await tx.finBankMatch.create({ data: x.data, select: { id: true } });
              await legForBankMatch(tx, { id: row.id, bankTransactionId: x.data.bankTransactionId, invoiceId, amount: x.data.amount, note: x.data.note }, userId);
            });
          }
        }
        // 4. Cập nhật bảng A đã chọn.
        for (const u of chosen) {
          if (u.table !== "06A" || !refs) continue;
          const old = await tx.finBankMatch.findFirst({
            where: { code: { equals: u.plan.code, mode: "insensitive" } },
            select: { id: true, legacyRef: true, expenseId: true, invoiceId: true, expensePayment: { select: { id: true } } },
          });
          if (!old) throw new ActionError(FIN_MSG.notFound);
          // OGS-403: dòng đi theo đợt chi (như dòng "OS (cũ)") chỉ cập nhật Ghi chú — số tiền / chứng từ đổi ở đợt chi của khoản chi.
          if (u.plan.noteOnly || old.legacyRef || old.expensePayment) {
            await tx.finBankMatch.update({ where: { id: old.id }, data: { note: u.plan.note } });
            continue;
          }
          const ref = resolveMatchRefs(refs, u.plan);
          await assertPeriodsOpen(tx, [u.osBankDate ? parseDateOnly(u.osBankDate) : null, ref.bank.date]);
          await tx.finBankMatch.update({
            where: { id: old.id },
            data: { bankTransactionId: ref.bank.id, docType: u.plan.docType, docCode: ref.docCode, invoiceId: ref.invoiceId, expenseId: ref.expenseId, amount: u.plan.amount, note: u.plan.note },
          });
          // OGS-403: dòng (chưa đi theo đợt chi) đổi sang khoản chi khác → tạo đợt chi đi kèm, như Sửa dòng khớp ở Đối soát.
          if (ref.expenseId && ref.expenseId !== old.expenseId) {
            const expenseId = ref.expenseId;
            await withRowCode(u.plan.code, () =>
              paymentForBankMatch(tx, { id: old.id, bankTransactionId: ref.bank.id, expenseId, amount: u.plan.amount, note: u.plan.note }, userId),
            );
          }
          // OGS-405: dòng đổi sang hóa đơn khác → tạo đợt thu đi kèm.
          if (ref.invoiceId && ref.invoiceId !== old.invoiceId) {
            const invoiceId = ref.invoiceId;
            await withRowCode(u.plan.code, () =>
              legForBankMatch(tx, { id: old.id, bankTransactionId: ref.bank.id, invoiceId, amount: u.plan.amount, note: u.plan.note }, userId),
            );
          }
        }
        // 5. Số sao kê tháng (bảng B): tháng mới + tháng lệch đã chọn.
        if (months.length > 0) {
          await assertPeriodsOpen(
            tx,
            months.map((m) => monthStart(m.month)),
          );
          await tx.finBankMonthStatement.createMany({ data: months.map((m) => ({ month: m.month, ...monthData(m.values), updatedById: userId })) });
        }
        for (const u of chosen) {
          if (u.table !== "06B") continue;
          await assertPeriodsOpen(tx, [monthStart(u.plan.month)]);
          await tx.finBankMonthStatement.update({ where: { month: u.plan.month }, data: { ...monthData(u.plan.patch), updatedById: userId } });
        }
        // 6. OGS-449: sổ Tiền gửi & CCTG theo "Phân loại dòng tiền" (Gửi tiền có kỳ hạn / Tất toán tiền gửi) — giao dịch đã gắn khoản chỉ cập nhật.
        await syncDepositsFromBank(tx, userId);
      },
      { timeout: 120_000 },
    );
  } catch (err) {
    // Có người vừa tạo cùng Bank_Txn_ID / Match_ID / Tháng giữa lúc xem trước và lúc lưu.
    if (isUniqueViolationError(err)) return { ok: false, error: "changed" };
    throw err;
  }
  revalidatePath("/finance", "layout");
  return { ok: true, created: { "05": bank.length, "06A": matches.length - skippedRows.length, "06B": months.length }, updated: chosen.length, skippedErrors, skippedRows };
}
