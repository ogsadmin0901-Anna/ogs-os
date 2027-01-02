"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { vnDateOnly } from "@/lib/vn-time";
import { parseDateOnly } from "@/lib/date-only";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { raiseFinanceCounter } from "@/lib/finance/finance-codes";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { loadInvoiceRows } from "@/lib/finance/finance-queries";
import { withVat } from "@/lib/finance/finance-formulas";
import { legReachesOgs } from "@/lib/finance/finance-catalog";
import { assertLegBank } from "@/lib/finance/finance-guards";
import { ymd } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { findClientsSpaceId } from "@/lib/crm/clients-space-server";
import { parseCsv, readXlsx } from "@/lib/import/table-reader";
import {
  codeKey,
  DATA_SOURCE_EXCEL,
  IMPORT_COLLECTION_NOTE,
  importSignature,
  invoiceSeqOf,
  locateSheet03,
  parseSheetDate,
  planSheet03Import,
  sheet03Record,
  type ExistingInvoiceInfo,
  type ImportPlan,
  type ImportPreviewRow,
  type Sheet03FileRow,
  type Sheet03Lookups,
  type Sheet03Table,
} from "@/lib/finance/invoice-sheet03-model";

// OGS-249 — Nhập Excel bảng Hóa đơn (file sheet "03 Revenue & Invoice"). Quyền = quyền Nhập Thu (finance.manage) — kiểm ĐẦU TIÊN.
//  1. previewInvoiceImport: chỉ đọc — đọc file, đối chiếu với OS (invoice-sheet03-model planSheet03Import), trả từng dòng Mới / Khớp /
//     Cảnh báo / Lệch / Lỗi. Không ghi gì.
//  2. confirmInvoiceImport: đọc lại file, đối chiếu lại; kế hoạch ghi khác lúc xem trước (importSignature) → không ghi, báo xem trước lại.
//     Trong 1 giao dịch: TẠO hóa đơn Mới + Cảnh báo (giữ Invoice_ID của file, Nguồn dữ liệu "Nhập Excel"). Kiểm khóa kỳ trong giao dịch;
//     đẩy bộ đếm INV lên số lớn nhất đã nhập. OGS-412: hóa đơn Thu nhập tài chính có thể không gắn khách; Contract_ID chưa có trên OS →
//     không gắn hợp đồng, lưu mã gốc vào sourceContractCode.
// OGS-439:
//  - Mã khách trùng nhiều khách → chọn khách ở space Clients nếu chỉ có 1 (khách thử "Abc" CUS001 ở space khác không còn gây Lỗi trùng).
//  - Hóa đơn đã có mà Invoice Total của file khác → cập nhật amountExVat (giữ VAT %, không đổi trường khác) khi kỳ của hóa đơn chưa khóa.
//  - Collected Amount > 0 + Collected Date → tạo 1 lần thu (chặng về OGS, ghi chú IMPORT_COLLECTION_NOTE) cho hóa đơn chưa có lần thu nào;
//    nối giao dịch NH khi tìm được đúng 1 giao dịch (planSheet03Import). Lần thu đi qua cùng chốt chặn của form chặng thu: khóa kỳ theo ngày
//    thu, giao dịch NH chiều Vào, tổng chặng nối 1 giao dịch ≤ số tiền giao dịch (assertLegBank). KHÔNG tạo dòng khớp "OS (cũ)": khi Nhập
//    từ Sheet 05/06 sau đó, dòng khớp của file nhận lại lần thu này (bank-match-sync legForBankMatch) thay vì tạo lần thu thứ hai.
// Lỗi nghiệp vụ trả mã (chữ ở messages components.finance.invoiceImport) — không ném câu tiếng Việt.

/** Giới hạn file (bodySizeLimit server action = 5 MB). */
const MAX_BYTES = 4 * 1024 * 1024;

export type InvoiceImportFileError = "needFile" | "tooBig" | "badTemplate" | "tooManyRows";

export type InvoiceImportPreview =
  | { ok: true; fileName: string; fileHash: string; rows: ImportPreviewRow[]; counts: ImportPlan["counts"]; newCodes: string[]; signature: string }
  | { ok: false; error: InvoiceImportFileError };

export type InvoiceImportConfirm =
  | {
      ok: true;
      created: number;
      /** OGS-412: số hóa đơn đã tạo có cảnh báo (nhãn Cảnh báo). */
      warn: number;
      diff: number;
      error: number;
      /** OGS-439: số lần thu đã tạo / số hóa đơn đã cập nhật số tiền. */
      collections: number;
      updates: number;
    }
  | { ok: false; error: InvoiceImportFileError | "changed" };

type Upload = { ok: true; fileName: string; buf: Buffer } | { ok: false; error: InvoiceImportFileError };

async function readUpload(formData: FormData): Promise<Upload> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "needFile" };
  if (file.size > MAX_BYTES) return { ok: false, error: "tooBig" };
  return { ok: true, fileName: file.name.slice(0, 255), buf: Buffer.from(await file.arrayBuffer()) };
}

/** File → các dòng dữ liệu sheet 03. File hỏng / không có hàng tiêu đề khớp → badTemplate. */
function readRows(fileName: string, buf: Buffer): { ok: true; rows: Sheet03FileRow[] } | { ok: false; error: InvoiceImportFileError } {
  let sheets: Map<string, Sheet03Table>;
  try {
    sheets = /\.csv$/i.test(fileName) ? new Map([["csv", parseCsv(buf.toString("utf8"))]]) : readXlsx(buf);
  } catch {
    return { ok: false, error: "badTemplate" };
  }
  return locateSheet03(sheets);
}

const uniq = (xs: readonly (string | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))];

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}

const num = (v: { toString(): string } | number | null | undefined) => (v == null ? 0 : Number(v));

/** Tra mã trong file → bản ghi OS (chỉ các mã có trong file). */
async function loadLookups(rows: readonly Sheet03FileRow[]): Promise<Sheet03Lookups> {
  const invoiceCodes = uniq(rows.map((r) => r.cells.Invoice_ID));
  const customerCodes = uniq(rows.map((r) => r.cells.Customer_ID));
  const contractCodes = uniq(rows.map((r) => r.cells.Contract_ID));
  const projectCodes = uniq(rows.map((r) => r.cells.Project_ID));
  // OGS-439: ngày thu trong file → chỉ nạp giao dịch NH chiều Vào của các ngày đó (ứng viên nối lần thu).
  const collectedDates = uniq(
    rows.map((r) => {
      const d = parseSheetDate(r.cells["Collected Date"] ?? "");
      return d.ok ? (d.value ?? "") : "";
    }),
  );
  const [invoices, existing, customers, clientsSpaceId, contracts, projects, locks, freeBanks] = await Promise.all([
    invoiceCodes.length ? loadInvoiceRows({ code: { in: invoiceCodes, mode: "insensitive" } }) : Promise.resolve([]),
    invoiceCodes.length
      ? db.finInvoice.findMany({
          where: { code: { in: invoiceCodes, mode: "insensitive" } },
          select: {
            id: true,
            code: true,
            vatRate: true,
            issueDate: true,
            revenueType: true,
            contract: { select: { collectionRoute: true } },
            legs: { select: { route: true, amount: true } },
            bankMatches: { select: { bankTransaction: { select: { id: true, code: true, direction: true, amount: true, legs: { select: { amount: true } } } } } },
          },
        })
      : Promise.resolve([]),
    customerCodes.length
      ? db.crmCustomer.findMany({ where: { code: { in: customerCodes, mode: "insensitive" } }, select: { id: true, code: true, name: true, spaceId: true } })
      : Promise.resolve([]),
    customerCodes.length ? findClientsSpaceId() : Promise.resolve(null),
    contractCodes.length
      ? db.finContract.findMany({
          where: { code: { in: contractCodes, mode: "insensitive" } },
          select: { id: true, code: true, projectId: true, vatRate: true, collectionRoute: true, project: { select: { projectCode: true } } },
        })
      : Promise.resolve([]),
    projectCodes.length
      ? db.spaceProject.findMany({ where: { projectCode: { in: projectCodes, mode: "insensitive" } }, select: { id: true, projectCode: true } })
      : Promise.resolve([]),
    db.finPeriodLock.findMany({ select: { month: true } }),
    collectedDates.length
      ? db.finBankTransaction.findMany({
          where: { direction: "IN", legs: { none: {} }, date: { in: collectedDates.map((d) => parseDateOnly(d)).filter((d): d is Date => !!d) } },
          select: { id: true, code: true, date: true, amount: true, matches: { select: { docCode: true } } },
        })
      : Promise.resolve([]),
  ]);
  return {
    invoices: new Map(invoices.map((i) => [codeKey(i.code), sheet03Record(i)])),
    existing: new Map(
      existing.map((i): [string, ExistingInvoiceInfo] => {
        const banks = new Map<string, { id: string; code: string; free: number }>();
        for (const m of i.bankMatches) {
          const b = m.bankTransaction;
          if (b.direction !== "IN") continue;
          banks.set(b.id, { id: b.id, code: b.code, free: num(b.amount) - b.legs.reduce((s, l) => s + num(l.amount), 0) });
        }
        return [
          codeKey(i.code),
          {
            id: i.id,
            vatRate: num(i.vatRate),
            issueDate: ymd(i.issueDate),
            revenueType: i.revenueType,
            collectionRoute: i.contract?.collectionRoute ?? null,
            legCount: i.legs.length,
            legTotal: i.legs.reduce((s, l) => (legReachesOgs(l.route) ? s + num(l.amount) : s), 0),
            matchedBanks: [...banks.values()],
          },
        ];
      }),
    ),
    freeBanks: freeBanks.map((b) => ({ id: b.id, code: b.code, date: ymd(b.date)!, amount: num(b.amount), matchedDocs: b.matches.map((m) => codeKey(m.docCode)) })),
    customers: groupBy(
      customers.map((c) => ({ id: c.id, name: c.name, code: c.code ?? "", inClients: clientsSpaceId !== null && c.spaceId === clientsSpaceId })),
      (c) => codeKey(c.code),
    ),
    contracts: new Map(
      contracts.map((c) => [
        codeKey(c.code),
        { id: c.id, projectId: c.projectId, projectCode: c.project?.projectCode ?? null, vatRate: Number(c.vatRate), collectionRoute: c.collectionRoute },
      ]),
    ),
    projects: groupBy(
      projects.map((p) => ({ id: p.id, code: p.projectCode ?? "" })),
      (p) => codeKey(p.code),
    ),
    lockedMonths: new Set(locks.map((l) => l.month)),
    today: vnDateOnly(),
  };
}

async function planOf(formData: FormData) {
  const up = await readUpload(formData);
  if (!up.ok) return up;
  const read = readRows(up.fileName, up.buf);
  if (!read.ok) return read;
  const plan = planSheet03Import(read.rows, await loadLookups(read.rows));
  return { ok: true as const, fileName: up.fileName, fileHash: createHash("sha256").update(up.buf).digest("hex"), plan };
}

/** Bước xem trước — chỉ đọc, không ghi gì. */
export async function previewInvoiceImport(formData: FormData): Promise<InvoiceImportPreview> {
  await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  return {
    ok: true,
    fileName: r.fileName,
    fileHash: r.fileHash,
    rows: r.plan.rows,
    counts: r.plan.counts,
    newCodes: r.plan.creates.map((c) => c.code),
    signature: importSignature(r.plan),
  };
}

const day = (ymdText: string | null) => (ymdText ? parseDateOnly(ymdText) : null);

/** Dữ liệu vừa đổi giữa lúc xem trước và lúc ghi (hóa đơn vừa có lần thu / số tiền vừa đổi) → quay lui, báo xem trước lại. */
class ImportChangedError extends Error {}

/** Bước Xác nhận — formData: file + fileHash + signature của lúc xem trước. Tạo dòng Mới, lần thu, cập nhật số tiền (OGS-439). */
export async function confirmInvoiceImport(formData: FormData): Promise<InvoiceImportConfirm> {
  const { session } = await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const expected = formData.get("signature");
  if (formData.get("fileHash") !== r.fileHash || typeof expected !== "string" || expected !== importSignature(r.plan)) {
    return { ok: false, error: "changed" };
  }
  const { counts, creates, collections, updates } = r.plan;
  const userId = session.user.id;
  if (creates.length + collections.length + updates.length > 0) {
    try {
      await db.$transaction(
        async (tx) => {
          await assertPeriodsOpen(tx, [...creates.map((c) => day(c.issueDate)), ...collections.map((c) => day(c.date)), ...updates.map((u) => day(u.issueDate))]);
          // 1. Hóa đơn mới.
          const idByCode = new Map<string, string>();
          if (creates.length > 0) {
            const created = await tx.finInvoice.createManyAndReturn({
              data: creates.map((c) => ({
                code: c.code,
                customerId: c.customerId,
                contractId: c.contractId,
                sourceContractCode: c.sourceContractCode,
                sourceProjectCode: c.sourceProjectCode,
                projectId: c.projectId,
                revenueType: c.revenueType,
                installment: c.installment,
                invoiceNo: c.invoiceNo,
                docUrl: c.docUrl,
                issueDate: day(c.issueDate),
                servicePeriod: c.servicePeriod,
                revenueRecognitionDate: day(c.revenueRecognitionDate),
                vatRate: c.vatRate,
                amountExVat: c.amountExVat,
                dueDate: day(c.dueDate),
                note: c.note,
                paymentMethod: c.paymentMethod,
                dataSource: DATA_SOURCE_EXCEL,
                createdById: userId,
              })),
              select: { id: true, code: true },
            });
            for (const c of created) idByCode.set(codeKey(c.code), c.id);
            const maxSeq = Math.max(0, ...creates.map((c) => invoiceSeqOf(c.code) ?? 0).filter((n) => n < 1_000_000_000));
            if (maxSeq > 0) await raiseFinanceCounter(tx, "INV", maxSeq);
          }
          // 2. OGS-439: hóa đơn đã có — chỉ đổi tiền trước VAT (giữ VAT %), đúng số cũ lúc xem trước mới đổi.
          for (const u of updates) {
            await tx.$queryRaw`SELECT "id" FROM "fin_invoice" WHERE "id" = ${u.invoiceId} FOR UPDATE`;
            const cur = await tx.finInvoice.findUnique({ where: { id: u.invoiceId }, select: { amountExVat: true, vatRate: true } });
            if (!cur || withVat(num(cur.amountExVat), num(cur.vatRate)) !== u.oldGross) throw new ImportChangedError();
            await tx.finInvoice.update({ where: { id: u.invoiceId }, data: { amountExVat: u.amountExVat } });
          }
          // 3. OGS-439: lần thu — hóa đơn phải vẫn chưa có lần thu nào; giao dịch NH qua cùng chốt chặn với form chặng thu.
          for (const c of collections) {
            const invoiceId = c.invoiceId ?? idByCode.get(codeKey(c.invoiceCode));
            if (!invoiceId) throw new ImportChangedError();
            await tx.$queryRaw`SELECT "id" FROM "fin_invoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
            if ((await tx.finInvoiceLeg.count({ where: { invoiceId } })) > 0) throw new ImportChangedError();
            if (c.bankTransactionId) await assertLegBank(tx, c.bankTransactionId, c.amount);
            await tx.finInvoiceLeg.create({
              data: {
                invoiceId,
                route: c.route,
                amount: c.amount,
                date: day(c.date)!,
                bankTransactionId: c.bankTransactionId,
                note: IMPORT_COLLECTION_NOTE,
                createdById: userId,
              },
            });
          }
        },
        { timeout: 60_000 },
      );
    } catch (err) {
      // Có người vừa tạo cùng Invoice_ID / thêm lần thu / sửa số tiền giữa lúc xem trước và lúc xác nhận.
      if (err instanceof ImportChangedError || isUniqueViolationError(err)) return { ok: false, error: "changed" };
      throw err;
    }
    revalidatePath("/finance", "layout");
    revalidatePath("/ceo");
  }
  return {
    ok: true,
    created: creates.length,
    warn: counts.WARN,
    diff: counts.DIFF + counts.newWithDiff,
    error: counts.ERROR,
    collections: collections.length,
    updates: updates.length,
  };
}
