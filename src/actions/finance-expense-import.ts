"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { parseDateOnly } from "@/lib/date-only";
import { requireFinanceExpenseApprover, requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode, raiseFinanceCounter } from "@/lib/finance/finance-codes";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { ymd } from "@/lib/finance/finance-model";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { parseCsv, readXlsx } from "@/lib/import/table-reader";
import {
  codeKey,
  EXPENSE_DATA_SOURCE_EXCEL,
  expenseSeqOf,
  FO_APPROVED,
  locateSheet04,
  planSheet04Import,
  splitFoBatch,
  vendorSeqOf,
  type Sheet04FileRow,
  type Sheet04Lookups,
  type Sheet04Plan,
  type Sheet04PreviewRow,
  type Sheet04Table,
} from "@/lib/finance/expense-sheet04-model";

// OGS-432 — Nhập khoản chi từ sheet "04 Expense & Payment" của file FO (tab Chi phí & Thanh toán) + CEO duyệt một lượt khoản FO Approved.
//  1. previewExpenseImport (finance.manage — kiểm ĐẦU TIÊN): chỉ đọc — đọc file, đối chiếu (expense-sheet04-model planSheet04Import), trả từng
//     dòng Mới / Cảnh báo / Bỏ qua / Lỗi. Không ghi gì.
//  2. confirmExpenseImport (finance.manage): đọc lại file, đối chiếu lại; danh sách dòng sẽ tạo khác lúc xem trước → không ghi ("changed").
//     Trong 1 giao dịch: kiểm khóa kỳ, tạo nhà cung cấp mới (giữ Vendor_ID FO nếu đúng mẫu), tạo khoản chi Mới + Cảnh báo (giữ mã EXP của FO,
//     luôn CHO_DUYET, Nguồn dữ liệu "Nhập Excel", KHÔNG tạo đợt chi từ Paid Amount), ghi lịch sử TAO, đẩy bộ đếm EXP / VEN lên.
//     Người chỉ có quyền nhập không làm khoản chi thành Đã duyệt được (không có đường nào ở đây ghi DA_DUYET). OGS-439: "Link hóa đơn"
//     không phải link → ô link trống, chữ gốc vào invoiceFileName ("Tên file hóa đơn").
//  3. previewFoBatchApproval / approveFoBatch (quyền duyệt CEO có sẵn — requireFinanceExpenseApprover): khoản Chờ duyệt có Approval Status FO
//     = "Approved" → Đã duyệt một lượt; khoản thuộc kỳ đã chốt bị chặn (báo rõ mã + kỳ). Khoản FO trống / chữ khác: CEO duyệt từng khoản.
// Lỗi nghiệp vụ trả mã (chữ ở messages components.finance.expenseImport) — không ném câu tiếng Việt. Không ghi số tiền / tên người nhận vào log.

/** Giới hạn file (bodySizeLimit server action = 5 MB). */
const MAX_BYTES = 4 * 1024 * 1024;

export type ExpenseImportFileError = "needFile" | "tooBig" | "badTemplate" | "tooManyRows";

export type ExpenseImportPreview =
  | { ok: true; fileName: string; fileHash: string; rows: Sheet04PreviewRow[]; counts: Sheet04Plan["counts"]; newCodes: string[]; newVendors: number }
  | { ok: false; error: ExpenseImportFileError };

export type ExpenseImportConfirm =
  | { ok: true; created: number; warn: number; skipped: number; error: number; vendors: number }
  | { ok: false; error: ExpenseImportFileError | "changed" };

type Upload = { ok: true; fileName: string; buf: Buffer } | { ok: false; error: ExpenseImportFileError };

async function readUpload(formData: FormData): Promise<Upload> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "needFile" };
  if (file.size > MAX_BYTES) return { ok: false, error: "tooBig" };
  return { ok: true, fileName: file.name.slice(0, 255), buf: Buffer.from(await file.arrayBuffer()) };
}

function readRows(fileName: string, buf: Buffer): { ok: true; rows: Sheet04FileRow[] } | { ok: false; error: ExpenseImportFileError } {
  let sheets: Map<string, Sheet04Table>;
  try {
    sheets = /\.csv$/i.test(fileName) ? new Map([["csv", parseCsv(buf.toString("utf8"))]]) : readXlsx(buf);
  } catch {
    return { ok: false, error: "badTemplate" };
  }
  return locateSheet04(sheets);
}

const uniq = (xs: readonly (string | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))];

async function loadLookups(rows: readonly Sheet04FileRow[]): Promise<Sheet04Lookups> {
  const codes = uniq(rows.map((r) => r.cells.Transaction_ID));
  const projectCodes = uniq(rows.map((r) => r.cells.Project_ID));
  const [expenses, costCenters, categories, subCategories, projects, vendors, locks] = await Promise.all([
    codes.length ? db.finExpense.findMany({ where: { code: { in: codes, mode: "insensitive" } }, select: { code: true } }) : Promise.resolve([]),
    db.finCostCenter.findMany({ select: { id: true, code: true, name: true } }),
    db.finExpenseCategory.findMany({ select: { id: true, code: true, name: true } }),
    db.finExpenseSubCategory.findMany({ select: { id: true, categoryId: true, name: true, accountCode: true } }),
    projectCodes.length
      ? db.spaceProject.findMany({ where: { projectCode: { in: projectCodes, mode: "insensitive" } }, select: { id: true, projectCode: true } })
      : Promise.resolve([]),
    db.finVendor.findMany({ select: { id: true, code: true, name: true } }),
    db.finPeriodLock.findMany({ select: { month: true } }),
  ]);
  const projectMap = new Map<string, { id: string; code: string }[]>();
  for (const p of projects) {
    const k = codeKey(p.projectCode ?? "");
    projectMap.set(k, [...(projectMap.get(k) ?? []), { id: p.id, code: p.projectCode ?? "" }]);
  }
  return {
    expenseCodes: new Set(expenses.map((e) => codeKey(e.code))),
    costCenters,
    categories,
    subCategories,
    projects: projectMap,
    vendors,
    lockedMonths: new Set(locks.map((l) => l.month)),
  };
}

async function planOf(formData: FormData) {
  const up = await readUpload(formData);
  if (!up.ok) return up;
  const read = readRows(up.fileName, up.buf);
  if (!read.ok) return read;
  const plan = planSheet04Import(read.rows, await loadLookups(read.rows));
  return { ok: true as const, fileName: up.fileName, fileHash: createHash("sha256").update(up.buf).digest("hex"), plan };
}

/** Bước xem trước — chỉ đọc, không ghi gì. */
export async function previewExpenseImport(formData: FormData): Promise<ExpenseImportPreview> {
  await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const { plan } = r;
  return { ok: true, fileName: r.fileName, fileHash: r.fileHash, rows: plan.rows, counts: plan.counts, newCodes: plan.creates.map((c) => c.code), newVendors: plan.vendors.length };
}

const day = (v: string | null) => (v ? parseDateOnly(v) : null);

/** Bước Lưu — formData: file + fileHash + newCodes (JSON) của lúc xem trước. Chỉ tạo dòng Mới + Cảnh báo; dòng Bỏ qua / Lỗi không ghi. */
export async function confirmExpenseImport(formData: FormData): Promise<ExpenseImportConfirm> {
  const { session } = await requireFinanceManage();
  const r = await planOf(formData);
  if (!r.ok) return r;
  const { plan } = r;
  const codes = plan.creates.map((c) => c.code);
  const expected = formData.get("newCodes");
  if (formData.get("fileHash") !== r.fileHash || typeof expected !== "string" || expected !== JSON.stringify(codes)) return { ok: false, error: "changed" };
  const userId = session.user.id;
  if (plan.creates.length > 0) {
    try {
      await db.$transaction(
        async (tx) => {
          // Kỳ đã chốt → chặn cả lần lưu (bản xem trước đã báo Lỗi từng dòng; đây là chốt chặn khi có người vừa chốt kỳ).
          await assertPeriodsOpen(
            tx,
            plan.creates.map((c) => day(c.date)),
          );
          // 1. Nhà cung cấp mới (mỗi tên 1 nhà cung cấp — G7).
          const vendorIds = new Map<string, string>();
          const maxVen = Math.max(0, ...plan.vendors.map((v) => (v.code ? (vendorSeqOf(v.code) ?? 0) : 0)).filter((n) => n < 1_000_000_000));
          if (maxVen > 0) await raiseFinanceCounter(tx, "VEN", maxVen);
          for (const v of plan.vendors) {
            const row = await tx.finVendor.create({ data: { code: v.code ?? (await nextFinanceCode(tx, "VEN")), name: v.name, createdById: userId }, select: { id: true } });
            vendorIds.set(v.key, row.id);
          }
          // 2. Khoản chi — luôn Chờ duyệt; không tạo đợt chi.
          const created = await tx.finExpense.createManyAndReturn({
            data: plan.creates.map((c) => ({
              code: c.code,
              date: day(c.date)!,
              dueDate: day(c.dueDate),
              description: c.description,
              vendorId: c.vendor ? (c.vendor.kind === "existing" ? c.vendor.id : (vendorIds.get(c.vendor.key) ?? null)) : null,
              costCenterId: c.costCenterId,
              categoryId: c.categoryId,
              subCategoryId: c.subCategoryId,
              projectId: c.projectId,
              amountExVat: c.amountExVat,
              vatRate: c.vatRate,
              pitRate: c.pitRate,
              pitAmount: c.pitAmount,
              pitWithheld: c.pitWithheld,
              fxFeePct: c.fxFeePct,
              fxFeeAmount: c.fxFeeAmount,
              accountOverride: c.accountOverride,
              excludeFromPnl: c.excludeFromPnl,
              foApprovalStatus: c.foApprovalStatus,
              docUrl: c.docUrl,
              invoiceFileName: c.invoiceFileName,
              dataSource: EXPENSE_DATA_SOURCE_EXCEL,
              approvalStatus: "CHO_DUYET" as const,
              createdById: userId,
            })),
            select: { id: true },
          });
          await tx.finExpenseApprovalLog.createMany({ data: created.map((e) => ({ expenseId: e.id, action: "TAO", byUserId: userId, note: "Nhập từ sheet 04 FO" })) });
          const maxSeq = Math.max(0, ...codes.map((c) => expenseSeqOf(c) ?? 0).filter((n) => n < 1_000_000_000));
          if (maxSeq > 0) await raiseFinanceCounter(tx, "EXP", maxSeq);
        },
        { timeout: 120_000 },
      );
    } catch (err) {
      // Có người vừa tạo cùng mã EXP / VEN giữa lúc xem trước và lúc lưu.
      if (isUniqueViolationError(err)) return { ok: false, error: "changed" };
      throw err;
    }
    revalidatePath("/finance", "layout");
    revalidatePath("/ceo");
  }
  return { ok: true, created: plan.creates.length, warn: plan.counts.WARN, skipped: plan.counts.SKIP, error: plan.counts.ERROR, vendors: plan.vendors.length };
}

// ---------- CEO duyệt một lượt khoản FO Approved ----------

export interface FoBatchPreview {
  /** Mã EXP sẽ được duyệt (sắp theo mã). */
  codes: string[];
  /** Khoản FO Approved thuộc kỳ đã chốt — không duyệt được. */
  locked: { code: string; month: string }[];
}

export type FoBatchResult = { ok: true; approved: number } | { ok: false; error: "changed" | "nothing" };

async function foBatchOf() {
  const [rows, locks] = await Promise.all([
    db.finExpense.findMany({
      where: { approvalStatus: "CHO_DUYET", foApprovalStatus: { equals: FO_APPROVED, mode: "insensitive" } },
      select: { id: true, code: true, date: true },
    }),
    db.finPeriodLock.findMany({ select: { month: true } }),
  ]);
  return splitFoBatch(
    rows.map((r) => ({ id: r.id, code: r.code, date: ymd(r.date)! })),
    new Set(locks.map((l) => l.month)),
  );
}

/** Xem trước lượt duyệt: số khoản (mã) sẽ duyệt + khoản bị chặn vì kỳ đã chốt. Chỉ CEO. */
export async function previewFoBatchApproval(): Promise<FoBatchPreview> {
  await requireFinanceExpenseApprover();
  const { approvable, locked } = await foBatchOf();
  return { codes: approvable.map((r) => r.code), locked: locked.map((r) => ({ code: r.code, month: r.date.slice(0, 7) })) };
}

/** CEO xác nhận — formData: codes (JSON, đúng danh sách lúc xem trước). Danh sách đổi → "changed" (xem lại). */
export async function approveFoBatch(formData: FormData): Promise<FoBatchResult> {
  const { session } = await requireFinanceExpenseApprover();
  const userId = session.user.id;
  const result = await db.$transaction(async (tx) => {
    // Khoá các dòng Chờ duyệt FO Approved (2 CEO bấm cùng lúc → người sau đợi rồi thấy danh sách đã đổi).
    await tx.$queryRaw`SELECT "id" FROM "fin_expense" WHERE "approval_status"::text = 'CHO_DUYET' AND lower("fo_approval_status") = lower(${FO_APPROVED}) FOR UPDATE`;
    const rows = await tx.finExpense.findMany({
      where: { approvalStatus: "CHO_DUYET", foApprovalStatus: { equals: FO_APPROVED, mode: "insensitive" } },
      select: { id: true, code: true, date: true },
    });
    const locks = await tx.finPeriodLock.findMany({ select: { month: true } });
    const { approvable } = splitFoBatch(
      rows.map((r) => ({ id: r.id, code: r.code, date: ymd(r.date)! })),
      new Set(locks.map((l) => l.month)),
    );
    if (formData.get("codes") !== JSON.stringify(approvable.map((r) => r.code))) return { ok: false as const, error: "changed" as const };
    if (approvable.length === 0) return { ok: false as const, error: "nothing" as const };
    // Chốt chặn kỳ đã chốt ngay trong giao dịch ghi.
    await assertPeriodsOpen(
      tx,
      approvable.map((r) => parseDateOnly(r.date)),
    );
    const ids = approvable.map((r) => r.id);
    const now = new Date();
    await tx.finExpense.updateMany({ where: { id: { in: ids }, approvalStatus: "CHO_DUYET" }, data: { approvalStatus: "DA_DUYET", approvedById: userId, approvedAt: now, rejectReason: null } });
    await tx.finExpenseApprovalLog.createMany({ data: ids.map((expenseId) => ({ expenseId, action: "DUYET", byUserId: userId, note: "Duyệt một lượt khoản FO Approved" })) });
    return { ok: true as const, approved: ids.length };
  });
  if (result.ok) {
    revalidatePath("/finance", "layout");
    revalidatePath("/ceo");
  }
  return result;
}
