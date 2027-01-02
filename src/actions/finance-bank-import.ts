"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { parseDateOnly } from "@/lib/date-only";
import { syncDepositsFromBank } from "@/lib/finance/deposit-queries";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode, raiseFinanceCounter } from "@/lib/finance/finance-codes";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { loadBankRows } from "@/lib/finance/finance-queries";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { parseCsv, readXlsx } from "@/lib/import/table-reader";
import { codeKey } from "@/lib/finance/bank-sheet06-model";
import {
  bankSeqOf,
  locateSheet05,
  planSheet05Import,
  sheet05Key,
  type BankImportPlan,
  type BankImportPreviewRow,
  type Sheet05FileRow,
  type Sheet05Lookups,
  type Sheet05Table,
} from "@/lib/finance/bank-sheet05-model";

// OGS-250 — Nhập sao kê Excel vào tab Giao dịch ngân hàng (file theo cột sheet "05 Bank Transactions"; chưa đọc thẳng file gốc
// Techcombank — spec G3). Quyền finance.manage — kiểm ĐẦU TIÊN. Cách làm như Nhập Excel hóa đơn (OGS-249):
//  1. previewBankImport: chỉ đọc — đọc file, đối chiếu với OS (bank-sheet05-model planSheet05Import), trả từng dòng Mới / Trùng / Lỗi.
//  2. confirmBankImport: đọc lại file, đối chiếu lại; file hoặc danh sách dòng Mới khác lúc xem trước → không ghi, báo xem trước lại.
//     Có dòng Lỗi → không lưu dòng nào. Chỉ TẠO dòng Mới (giữ Bank_Txn_ID của file, trống → tự cấp BNK-YYYY-NNNN; Nguồn file = tên file)
//     trong 1 giao dịch; không sửa giao dịch đã có. Kiểm khóa kỳ trong giao dịch; đẩy bộ đếm BNK lên số lớn nhất đã nhập.
// Lỗi nghiệp vụ trả mã (chữ ở messages components.finance.bankImport) — không ném câu tiếng Việt.

/** Giới hạn file (bodySizeLimit server action = 5 MB). */
const MAX_BYTES = 4 * 1024 * 1024;

export type BankImportFileError = "needFile" | "tooBig" | "badTemplate" | "tooManyRows";

export type BankImportPreview =
  | { ok: true; fileName: string; fileHash: string; rows: BankImportPreviewRow[]; counts: BankImportPlan["counts"]; newKeys: string[] }
  | { ok: false; error: BankImportFileError };

export type BankImportConfirm = { ok: true; created: number; duplicate: number } | { ok: false; error: BankImportFileError | "changed" | "hasErrors" };

type Upload = { ok: true; fileName: string; buf: Buffer } | { ok: false; error: BankImportFileError };

async function readUpload(formData: FormData): Promise<Upload> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "needFile" };
  if (file.size > MAX_BYTES) return { ok: false, error: "tooBig" };
  return { ok: true, fileName: file.name.slice(0, 255), buf: Buffer.from(await file.arrayBuffer()) };
}

function readRows(fileName: string, buf: Buffer): { ok: true; rows: Sheet05FileRow[] } | { ok: false; error: BankImportFileError } {
  let sheets: Map<string, Sheet05Table>;
  try {
    sheets = /\.csv$/i.test(fileName) ? new Map([["csv", parseCsv(buf.toString("utf8"))]]) : readXlsx(buf);
  } catch {
    return { ok: false, error: "badTemplate" };
  }
  return locateSheet05(sheets);
}

/** Giao dịch đã có: 25 cột của các mã có trong file + Key của MỌI giao dịch. */
async function loadLookups(rows: readonly Sheet05FileRow[]): Promise<Sheet05Lookups> {
  const codes = new Set(rows.map((r) => codeKey(r.cells.Bank_Txn_ID ?? "")).filter(Boolean));
  const [all, locks] = await Promise.all([loadBankRows(), db.finPeriodLock.findMany({ select: { month: true } })]);
  const byKey = new Map<string, string>();
  for (const b of all) {
    const k = sheet05Key(b.date, b.reference, Number(b.sheet["Money In"] ?? 0), Number(b.sheet["Money Out"] ?? 0));
    if (!byKey.has(k)) byKey.set(k, b.code);
  }
  return {
    byCode: new Map(all.filter((b) => codes.has(codeKey(b.code))).map((b) => [codeKey(b.code), b.sheet])),
    byKey,
    lockedMonths: new Set(locks.map((l) => l.month)),
  };
}

async function planOf(formData: FormData) {
  const up = await readUpload(formData);
  if (!up.ok) return up;
  const read = readRows(up.fileName, up.buf);
  if (!read.ok) return read;
  const plan = planSheet05Import(read.rows, await loadLookups(read.rows));
  return { ok: true as const, fileName: up.fileName, fileHash: createHash("sha256").update(up.buf).digest("hex"), plan };
}

/** Bước xem trước — chỉ đọc, không ghi gì. */
export async function previewBankImport(formData: FormData): Promise<BankImportPreview> {
  await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  return { ok: true, fileName: r.fileName, fileHash: r.fileHash, rows: r.plan.rows, counts: r.plan.counts, newKeys: r.plan.creates.map((c) => c.key) };
}

/** Bước Xác nhận — formData: file + fileHash + newKeys (JSON) của lúc xem trước. Chỉ tạo dòng Mới; có dòng Lỗi thì không lưu gì. */
export async function confirmBankImport(formData: FormData): Promise<BankImportConfirm> {
  const { session } = await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const expected = formData.get("newKeys");
  const keys = r.plan.creates.map((c) => c.key);
  if (formData.get("fileHash") !== r.fileHash || typeof expected !== "string" || expected !== JSON.stringify(keys)) return { ok: false, error: "changed" };
  const { counts, creates } = r.plan;
  if (counts.ERROR > 0) return { ok: false, error: "hasErrors" };
  if (creates.length > 0) {
    try {
      await db.$transaction(
        async (tx) => {
          await assertPeriodsOpen(
            tx,
            creates.map((c) => parseDateOnly(c.date)),
          );
          const maxSeq = Math.max(0, ...creates.map((c) => (c.code ? (bankSeqOf(c.code) ?? 0) : 0)).filter((n) => n < 1_000_000_000));
          if (maxSeq > 0) await raiseFinanceCounter(tx, "BNK", maxSeq);
          const data = [];
          for (const c of creates) {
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
              createdById: session.user.id,
            });
          }
          await tx.finBankTransaction.createMany({ data });
          // OGS-449: sổ Tiền gửi & CCTG theo "Phân loại dòng tiền".
          await syncDepositsFromBank(tx, session.user.id);
        },
        { timeout: 60_000 },
      );
    } catch (err) {
      // Có người vừa tạo cùng Bank_Txn_ID giữa lúc xem trước và lúc xác nhận.
      if (isUniqueViolationError(err)) return { ok: false, error: "changed" };
      throw err;
    }
    revalidatePath("/finance", "layout");
  }
  return { ok: true, created: creates.length, duplicate: counts.DUP };
}
