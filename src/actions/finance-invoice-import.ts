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
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { parseCsv, readXlsx } from "@/lib/import/table-reader";
import {
  codeKey,
  DATA_SOURCE_EXCEL,
  invoiceSeqOf,
  locateSheet03,
  planSheet03Import,
  sheet03Record,
  type ImportPlan,
  type ImportPreviewRow,
  type Sheet03FileRow,
  type Sheet03Lookups,
  type Sheet03Table,
} from "@/lib/finance/invoice-sheet03-model";

// OGS-249 — Nhập Excel bảng Hóa đơn (file sheet "03 Revenue & Invoice"). Quyền = quyền Nhập Thu (finance.manage) — kiểm ĐẦU TIÊN.
//  1. previewInvoiceImport: chỉ đọc — đọc file, đối chiếu với OS (invoice-sheet03-model planSheet03Import), trả từng dòng Mới / Khớp /
//     Cảnh báo / Lệch / Lỗi. Không ghi gì.
//  2. confirmInvoiceImport: đọc lại file, đối chiếu lại; danh sách dòng Mới khác lúc xem trước → không ghi, báo xem trước lại. Chỉ TẠO
//     hóa đơn Mới + Cảnh báo (giữ Invoice_ID của file, Nguồn dữ liệu "Nhập Excel", không tạo lần thu → Đã thu = 0) trong 1 giao dịch; không
//     sửa hóa đơn đã có. Kiểm khóa kỳ trong giao dịch; đẩy bộ đếm INV lên số lớn nhất đã nhập. OGS-412: hóa đơn Thu nhập tài chính có thể
//     không gắn khách; Contract_ID chưa có trên OS → không gắn hợp đồng, lưu mã gốc vào sourceContractCode.
// Lỗi nghiệp vụ trả mã (chữ ở messages components.finance.invoiceImport) — không ném câu tiếng Việt.

/** Giới hạn file (bodySizeLimit server action = 5 MB). */
const MAX_BYTES = 4 * 1024 * 1024;

export type InvoiceImportFileError = "needFile" | "tooBig" | "badTemplate" | "tooManyRows";

export type InvoiceImportPreview =
  | { ok: true; fileName: string; fileHash: string; rows: ImportPreviewRow[]; counts: ImportPlan["counts"]; newCodes: string[] }
  | { ok: false; error: InvoiceImportFileError };

export type InvoiceImportConfirm =
  | { ok: true; created: number; /** OGS-412: số hóa đơn đã tạo có cảnh báo (nhãn Cảnh báo). */ warn: number; diff: number; error: number }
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

/** Tra mã trong file → bản ghi OS (chỉ các mã có trong file). */
async function loadLookups(rows: readonly Sheet03FileRow[]): Promise<Sheet03Lookups> {
  const invoiceCodes = uniq(rows.map((r) => r.cells.Invoice_ID));
  const customerCodes = uniq(rows.map((r) => r.cells.Customer_ID));
  const contractCodes = uniq(rows.map((r) => r.cells.Contract_ID));
  const projectCodes = uniq(rows.map((r) => r.cells.Project_ID));
  const [invoices, customers, contracts, projects, locks] = await Promise.all([
    invoiceCodes.length ? loadInvoiceRows({ code: { in: invoiceCodes, mode: "insensitive" } }) : Promise.resolve([]),
    customerCodes.length
      ? db.crmCustomer.findMany({ where: { code: { in: customerCodes, mode: "insensitive" } }, select: { id: true, code: true, name: true } })
      : Promise.resolve([]),
    contractCodes.length
      ? db.finContract.findMany({
          where: { code: { in: contractCodes, mode: "insensitive" } },
          select: { id: true, code: true, projectId: true, vatRate: true, project: { select: { projectCode: true } } },
        })
      : Promise.resolve([]),
    projectCodes.length
      ? db.spaceProject.findMany({ where: { projectCode: { in: projectCodes, mode: "insensitive" } }, select: { id: true, projectCode: true } })
      : Promise.resolve([]),
    db.finPeriodLock.findMany({ select: { month: true } }),
  ]);
  return {
    invoices: new Map(invoices.map((i) => [codeKey(i.code), sheet03Record(i)])),
    customers: groupBy(
      customers.map((c) => ({ id: c.id, name: c.name, code: c.code ?? "" })),
      (c) => codeKey(c.code),
    ),
    contracts: new Map(
      contracts.map((c) => [codeKey(c.code), { id: c.id, projectId: c.projectId, projectCode: c.project?.projectCode ?? null, vatRate: Number(c.vatRate) }]),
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
  return { ok: true, fileName: r.fileName, fileHash: r.fileHash, rows: r.plan.rows, counts: r.plan.counts, newCodes: r.plan.creates.map((c) => c.code) };
}

const day = (ymd: string | null) => (ymd ? parseDateOnly(ymd) : null);

/** Bước Xác nhận — formData: file + fileHash + newCodes (JSON) của lúc xem trước. Chỉ tạo dòng Mới. */
export async function confirmInvoiceImport(formData: FormData): Promise<InvoiceImportConfirm> {
  const { session } = await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const expectedCodes = formData.get("newCodes");
  const codes = r.plan.creates.map((c) => c.code);
  if (formData.get("fileHash") !== r.fileHash || typeof expectedCodes !== "string" || expectedCodes !== JSON.stringify(codes)) {
    return { ok: false, error: "changed" };
  }
  const { counts, creates } = r.plan;
  if (creates.length > 0) {
    try {
      await db.$transaction(
        async (tx) => {
          await assertPeriodsOpen(
            tx,
            creates.map((c) => day(c.issueDate)),
          );
          await tx.finInvoice.createMany({
            data: creates.map((c) => ({
              code: c.code,
              customerId: c.customerId,
              contractId: c.contractId,
              sourceContractCode: c.sourceContractCode,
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
              createdById: session.user.id,
            })),
          });
          const maxSeq = Math.max(0, ...creates.map((c) => invoiceSeqOf(c.code) ?? 0).filter((n) => n < 1_000_000_000));
          if (maxSeq > 0) await raiseFinanceCounter(tx, "INV", maxSeq);
        },
        { timeout: 60_000 },
      );
    } catch (err) {
      // Có người vừa tạo cùng Invoice_ID giữa lúc xem trước và lúc xác nhận.
      if (isUniqueViolationError(err)) return { ok: false, error: "changed" };
      throw err;
    }
    revalidatePath("/finance", "layout");
  }
  return { ok: true, created: creates.length, warn: counts.WARN, diff: counts.DIFF + counts.newWithDiff, error: counts.ERROR };
}
