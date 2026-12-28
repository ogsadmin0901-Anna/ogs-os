"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { assertExpenseBank } from "@/lib/finance/finance-guards";
import {
  expenseSchema,
  FIN_MSG,
  idSchema,
  parseFinanceInput,
  subCategoryCeoGroupSchema,
  subCategorySchema,
  type ExpenseInput,
} from "@/lib/finance/finance-model";
import { canHaveCeoGroup, pitAmountOf } from "@/lib/finance/finance-catalog";
import { createOnce, isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { assertPeriodsOpen } from "@/lib/finance/period-lock";
import { assertDocHasNoMatches, expenseLegacyRef, removeLegacyMatch, syncExpenseMatch } from "@/lib/finance/bank-match-sync";

// Khoản chi EXP-YYYY-#### (OGS-69). Chỉ finance.manage. Gắn hợp đồng (tùy chọn) → tính vào COGS của hợp đồng đó.
// BNK tùy chọn, phải chiều Ra. Khóa kỳ theo date (cũ + mới), kiểm trong cùng giao dịch ghi.
// OGS-203 (Nhập Chi): Category + Sub-category bắt buộc khi tạo (khoản chi cũ "Chưa phân loại" sửa vẫn được khi còn trống, đã có thì không
// xoá được); Sub-category phải thuộc Category và đang dùng (giữ nguyên Sub-category cũ đã ngừng thì vẫn lưu được). PIT % 0 / 10, tiền PIT
// máy chủ tự tính. Gửi lại cùng client_request_id → trả khoản chi đã tạo, không tạo thêm, không tốn mã (finance-idempotency.ts).
// Thêm Sub-category (popup "+ Thêm mới"): chỉ finance.manage, trùng tên trong cùng Category → "Đã có".
// OGS-250: khoản chi nối BNK ↔ 1 dòng khớp "OS (cũ)" ở Đối soát (bank-match-sync.ts) — lưu / xoá khoản chi thì dòng khớp đổi theo. Khoản chi
// còn dòng khớp Thủ công → không xoá được.

type Tx = Prisma.TransactionClient;

type OldCategory = { categoryId: string | null; subCategoryId: string | null } | null;

async function assertExpenseRefs(tx: Tx, data: ExpenseInput, old: OldCategory): Promise<void> {
  if (!(await tx.finCostCenter.findUnique({ where: { id: data.costCenterId }, select: { id: true } }))) throw new ActionError("Không tìm thấy Cost Center");
  if (data.vendorId && !(await tx.finVendor.findUnique({ where: { id: data.vendorId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy nhà cung cấp");
  }
  if (data.contractId && !(await tx.finContract.findUnique({ where: { id: data.contractId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy hợp đồng");
  }
  if (data.bankTransactionId) await assertExpenseBank(tx, data.bankTransactionId);
  await assertCategory(tx, data, old);
}

async function assertCategory(tx: Tx, data: ExpenseInput, old: OldCategory): Promise<void> {
  const required = !old || !!old.categoryId || !!old.subCategoryId;
  if (!data.categoryId) {
    if (required || data.subCategoryId) throw new ActionError(FIN_MSG.categoryRequired);
    return;
  }
  if (!data.subCategoryId) throw new ActionError(FIN_MSG.subCategoryRequired);
  if (!(await tx.finExpenseCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }))) throw new ActionError(FIN_MSG.categoryNotFound);
  const sub = await tx.finExpenseSubCategory.findUnique({ where: { id: data.subCategoryId }, select: { categoryId: true, active: true } });
  if (!sub) throw new ActionError(FIN_MSG.subCategoryNotFound);
  if (sub.categoryId !== data.categoryId) throw new ActionError(FIN_MSG.subCategoryMismatch);
  if (!sub.active && old?.subCategoryId !== data.subCategoryId) throw new ActionError(FIN_MSG.subCategoryInactive);
}

/** Dữ liệu ghi DB: bỏ mã gửi lại, thêm tiền PIT tự tính. */
function expenseData(data: ExpenseInput) {
  const { clientRequestId: _requestId, ...rest } = data;
  void _requestId;
  return { ...rest, pitAmount: pitAmountOf(data.amountExVat, data.pitRate) };
}

export async function createFinExpense(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(expenseSchema, input);
  const { row, reused } = await createOnce({
    requestId: data.clientRequestId,
    find: (clientRequestId) => db.finExpense.findUnique({ where: { clientRequestId }, select: { id: true, code: true } }),
    create: () =>
      db.$transaction(async (tx) => {
        await assertPeriodsOpen(tx, [data.date]);
        await assertExpenseRefs(tx, data, null);
        const code = await nextFinanceCode(tx, "EXP");
        const row = await tx.finExpense.create({
          data: { ...expenseData(data), code, clientRequestId: data.clientRequestId, createdById: session.user.id },
          select: { id: true, code: true },
        });
        await syncExpenseMatch(tx, row.id, session.user.id);
        return row;
      }),
    isUniqueViolation: isUniqueViolationError,
  });
  if (!reused) revalidatePath("/finance", "layout");
  return row;
}

export async function updateFinExpense(id: unknown, input: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(expenseSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { date: true, categoryId: true, subCategoryId: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    await assertExpenseRefs(tx, data, old);
    await tx.finExpense.update({ where: { id: expenseId }, data: expenseData(data) });
    await syncExpenseMatch(tx, expenseId, session.user.id);
  });
  revalidatePath("/finance", "layout");
}

/** OGS-203: "+ Thêm mới" Sub-category ở form Nhập Chi — trả dòng mới để form tự chọn. */
export async function createFinExpenseSubCategory(input: unknown): Promise<{ id: string; categoryId: string; name: string; accountCode: string; inPnl: boolean }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(subCategorySchema, input);
  if (!(await db.finExpenseCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }))) throw new ActionError(FIN_MSG.categoryNotFound);
  // Trùng tên trong cùng Category (không phân biệt hoa thường) → "Đã có". UNIQUE (category_id, name) ở DB chặn tiếp khi 2 người thêm cùng lúc.
  const dup = await db.finExpenseSubCategory.findFirst({
    where: { categoryId: data.categoryId, name: { equals: data.name, mode: "insensitive" } },
    select: { id: true },
  });
  if (dup) throw new ActionError(FIN_MSG.subCategoryDuplicate);
  try {
    const row = await db.finExpenseSubCategory.create({
      data: { categoryId: data.categoryId, name: data.name, accountCode: data.accountCode, inPnl: data.inPnl, createdById: session.user.id },
      select: { id: true, categoryId: true, name: true, accountCode: true, inPnl: true },
    });
    revalidatePath("/finance", "layout");
    return row;
  } catch (err) {
    if (isUniqueViolationError(err)) throw new ActionError(FIN_MSG.subCategoryDuplicate);
    throw err;
  }
}

/**
 * OGS-338: đổi "Nhóm CEO" (Lương / Bảo hiểm / Không) của 1 Sub-category — chỉ finance.manage; chỉ Sub-category thuộc Category Payroll (đặt
 * về "Không" thì luôn được). Ghi AuditLog. Khối D (P&L Summary) của /ceo đọc lại khi CEO tải lại tab.
 */
export async function setFinSubCategoryCeoGroup(input: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(subCategoryCeoGroupSchema, input);
  const row = await db.finExpenseSubCategory.findUnique({ where: { id: data.id }, select: { id: true, categoryId: true, ceoGroup: true } });
  if (!row) throw new ActionError(FIN_MSG.subCategoryNotFound);
  if (data.ceoGroup !== null && !canHaveCeoGroup(row.categoryId)) throw new ActionError(FIN_MSG.ceoGroupPayrollOnly);
  if ((row.ceoGroup ?? null) === data.ceoGroup) return;
  await db.$transaction([
    db.finExpenseSubCategory.update({ where: { id: row.id }, data: { ceoGroup: data.ceoGroup } }),
    db.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "finance.sub_category.ceo_group",
        entityType: "fin_expense_sub_category",
        entityId: row.id,
        before: { ceoGroup: row.ceoGroup },
        after: { ceoGroup: data.ceoGroup },
      },
    }),
  ]);
  revalidatePath("/finance", "layout");
  revalidatePath("/ceo");
}

export async function deleteFinExpense(id: unknown): Promise<void> {
  await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { date: true } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date]);
    await removeLegacyMatch(tx, expenseLegacyRef(expenseId));
    await assertDocHasNoMatches(tx, { expenseId });
    await tx.finExpense.delete({ where: { id: expenseId } });
  });
  revalidatePath("/finance", "layout");
}
