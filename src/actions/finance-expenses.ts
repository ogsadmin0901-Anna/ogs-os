"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceExpenseApprover, requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import {
  costCenterBudgetSchema,
  expensePaymentSchema,
  expenseRejectSchema,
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
import { assertDocHasNoMatches, expenseLegacyRef, removeLegacyMatch } from "@/lib/finance/bank-match-sync";
import { createExpensePayment, lockExpense, logApproval, payablePartsOf, softDeleteExpensePayment } from "@/lib/finance/expense-payments";
import { approvalAfterEdit, expensePayableOf, moneyChanged, PAY_TOLERANCE, withholdingsAfterEdit } from "@/lib/finance/expense-tab-model";
import { expensePaymentSnapshot, expenseSnapshot, writeFinDeleteLog } from "@/lib/finance/fin-delete-log-server";
import { normalizePrepaid, prepaidMonths as prepaidMonthList } from "@/lib/finance/prepaid-model";

// Khoản chi EXP-YYYY-#### (OGS-69). Chỉ finance.manage. Gắn hợp đồng (tùy chọn) → tính vào COGS của hợp đồng đó.
// BNK tùy chọn, phải chiều Ra. Khóa kỳ theo date (cũ + mới), kiểm trong cùng giao dịch ghi.
// OGS-203 (Nhập Chi): Category + Sub-category bắt buộc khi tạo (khoản chi cũ "Chưa phân loại" sửa vẫn được khi còn trống, đã có thì không
// xoá được); Sub-category phải thuộc Category và đang dùng (giữ nguyên Sub-category cũ đã ngừng thì vẫn lưu được). PIT % 0 / 10, tiền PIT
// máy chủ tự tính. Gửi lại cùng client_request_id → trả khoản chi đã tạo, không tạo thêm, không tốn mã (finance-idempotency.ts).
// Thêm Sub-category (popup "+ Thêm mới"): chỉ finance.manage, trùng tên trong cùng Category → "Đã có".
// OGS-250: khoản chi còn dòng khớp Thủ công ở Đối soát → không xoá được.
// OGS-403 (Tab 4 V4) — luồng duyệt + đợt chi:
//  - Manager (finance.manage — người có quyền Nhập Chi) tạo → Chờ duyệt (ghi TAO). Sửa: đang Từ chối → gửi lại (Chờ duyệt, GUI_DUYET); sửa
//    tiền (trước VAT / VAT%) → Chờ duyệt (SUA_TIEN). Tổng phải trả mới không được nhỏ hơn số đã thanh toán.
//  - CEO (task.approve_final — requireFinanceExpenseApprover) duyệt / từ chối (bắt buộc lý do) khoản đang Chờ duyệt. Người khác → lỗi quyền.
//  - Đợt chi (finance.manage): chỉ khoản Đã duyệt, không vượt Còn phải trả, BNK chiều Ra chưa gắn đợt khác (expense-payments.ts). Xoá =
//    xoá mềm. Form Nhập Chi KHÔNG còn ô "Giao dịch NH chiều Ra" — liên kết BNK cũ của khoản chi giữ nguyên (đã tạo bù 1 đợt chi bằng SQL).
//  - Budget theo Cost Center + kỳ (finance.manage): nhập lại cùng Cost Center + kỳ = cập nhật dòng cũ.
// OGS-438: xoá khoản chi / đợt chi → 1 dòng nhật ký xoá (khoản chi: kèm lịch sử duyệt + mọi đợt chi, cả đợt đã xoá mềm), cùng giao dịch, sau mọi
// bước kiểm chặn.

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

/**
 * OGS-448: lịch phân bổ trả trước sẽ lưu — không gửi cả 2 ô → undefined (giữ nguyên lịch cũ); có gửi → chuẩn hoá (trống / 0 = bỏ phân bổ,
 * tháng bắt đầu trống = tháng của Ngày chi).
 */
function prepaidOf(data: ExpenseInput): { prepaidMonths: number | null; prepaidStartMonth: string | null } | undefined {
  if (data.prepaidMonths === undefined && data.prepaidStartMonth === undefined) return undefined;
  const r = normalizePrepaid({ months: data.prepaidMonths, startMonth: data.prepaidStartMonth }, data.date.toISOString().slice(0, 10));
  if (!r.ok) throw new ActionError(r.error);
  return { prepaidMonths: r.months, prepaidStartMonth: r.startMonth };
}

/** Dữ liệu ghi DB: bỏ mã gửi lại + ô BNK cũ (OGS-403: thanh toán ghi bằng đợt chi, liên kết cũ giữ nguyên), thêm tiền PIT tự tính. */
function expenseData(data: ExpenseInput) {
  const { clientRequestId: _requestId, bankTransactionId: _bank, prepaidMonths: _months, prepaidStartMonth: _start, ...rest } = data;
  void _requestId;
  void _bank;
  void _months;
  void _start;
  return { ...rest, ...(prepaidOf(data) ?? {}), pitAmount: pitAmountOf(data.amountExVat, data.pitRate) };
}

const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;

/** Sau mọi thay đổi khoản chi / đợt chi / budget: tab Finance + Tổng quan CEO (Phải trả, dòng tiền) đọc lại. */
function revalidateFinance(): void {
  revalidatePath("/finance", "layout");
  revalidatePath("/ceo");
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
        // OGS-448: khoản trả trước có lịch phân bổ → mọi tháng được phân bổ phải đang mở.
        const prepaid = prepaidOf(data);
        if (prepaid) {
          await assertPeriodsOpen(tx, prepaidMonthList({ months: prepaid.prepaidMonths, startMonth: prepaid.prepaidStartMonth }).map((m) => new Date(`${m}-01T00:00:00.000Z`)));
        }
        await assertExpenseRefs(tx, data, null);
        const code = await nextFinanceCode(tx, "EXP");
        // OGS-403: khoản chi mới luôn Chờ duyệt (CEO duyệt rồi mới thêm đợt chi / tính Phải trả).
        const row = await tx.finExpense.create({
          data: { ...expenseData(data), code, clientRequestId: data.clientRequestId, createdById: session.user.id, approvalStatus: "CHO_DUYET" },
          select: { id: true, code: true },
        });
        await logApproval(tx, row.id, "TAO", session.user.id);
        return row;
      }),
    isUniqueViolation: isUniqueViolationError,
  });
  if (!reused) revalidateFinance();
  return row;
}

export async function updateFinExpense(id: unknown, input: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(expenseSchema, input);
  await db.$transaction(async (tx) => {
    const locked = await lockExpense(tx, expenseId);
    const old = await tx.finExpense.findUnique({
      where: { id: expenseId },
      select: {
        date: true,
        categoryId: true,
        subCategoryId: true,
        amountExVat: true,
        vatRate: true,
        pitWithheld: true,
        fxFeePct: true,
        fxFeeAmount: true,
        prepaidMonths: true,
        prepaidStartMonth: true,
      },
    });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date, data.date]);
    // OGS-448: đổi lịch phân bổ trả trước → số P&L của mọi tháng trong lịch cũ / mới đổi → các tháng đó phải đang mở.
    const prepaid = prepaidOf(data);
    if (prepaid && (prepaid.prepaidMonths !== old.prepaidMonths || prepaid.prepaidStartMonth !== old.prepaidStartMonth)) {
      const months = [
        ...prepaidMonthList({ months: old.prepaidMonths, startMonth: old.prepaidStartMonth }),
        ...prepaidMonthList({ months: prepaid.prepaidMonths, startMonth: prepaid.prepaidStartMonth }),
      ];
      await assertPeriodsOpen(tx, [...new Set(months)].map((m) => new Date(`${m}-01T00:00:00.000Z`)));
    }
    await assertExpenseRefs(tx, data, old);
    // OGS-403: Tổng phải trả mới ≥ Đã thanh toán; sửa tiền → duyệt lại; đang Từ chối → gửi lại.
    // OGS-432: Tổng phải trả gồm thuế TNCN khấu trừ + phí ngoại tệ — form không có 2 ô này, máy chủ tính lại theo số mới
    // (withholdingsAfterEdit); cho lệch 1 ₫ làm tròn. Tổng phải trả đổi (kể cả do đổi PIT %) → duyệt lại.
    const parts = payablePartsOf(old);
    const withholdings = withholdingsAfterEdit(
      { pitWithheld: parts.pitWithheld, fxFeePct: old.fxFeePct == null ? null : Number(old.fxFeePct), fxFeeAmount: parts.fxFeeAmount },
      data,
    );
    const nextGross = expensePayableOf({ amountExVat: data.amountExVat, vatRate: data.vatRate, ...withholdings });
    if (nextGross + PAY_TOLERANCE < locked.paid) throw new ActionError(FIN_MSG.expenseBelowPaid);
    const changed = moneyChanged({ amountExVat: Number(old.amountExVat), vatRate: Number(old.vatRate) }, data) || nextGross !== locked.gross;
    const next = approvalAfterEdit(locked.approvalStatus, changed);
    await tx.finExpense.update({
      where: { id: expenseId },
      data: {
        ...expenseData(data),
        ...withholdings,
        // OGS-432: số đã khác bản FO → bỏ nhãn "Approved" của FO, khoản này không còn vào lượt "Duyệt các khoản FO đã Approved".
        ...(changed ? { foApprovalStatus: null } : {}),
        approvalStatus: next.status,
        ...(next.status === "CHO_DUYET" ? { approvedById: null, approvedAt: null, rejectReason: null } : {}),
      },
    });
    if (next.action === "SUA_TIEN") await logApproval(tx, expenseId, "SUA_TIEN", session.user.id, `${vnd(locked.gross)} → ${vnd(nextGross)}`);
    else if (next.action) await logApproval(tx, expenseId, next.action, session.user.id);
  });
  revalidateFinance();
}

// ---------- OGS-403: duyệt ----------

/** CEO duyệt khoản chi đang Chờ duyệt. */
export async function approveFinExpense(id: unknown): Promise<void> {
  const { session } = await requireFinanceExpenseApprover();
  const expenseId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const e = await lockExpense(tx, expenseId);
    if (e.approvalStatus !== "CHO_DUYET") throw new ActionError(FIN_MSG.expenseNotPending);
    await tx.finExpense.update({ where: { id: expenseId }, data: { approvalStatus: "DA_DUYET", approvedById: session.user.id, approvedAt: new Date(), rejectReason: null } });
    await logApproval(tx, expenseId, "DUYET", session.user.id);
  });
  revalidateFinance();
}

/** CEO từ chối khoản chi đang Chờ duyệt — bắt buộc lý do. */
export async function rejectFinExpense(input: unknown): Promise<void> {
  const { session } = await requireFinanceExpenseApprover();
  const data = parseFinanceInput(expenseRejectSchema, input);
  await db.$transaction(async (tx) => {
    const e = await lockExpense(tx, data.expenseId);
    if (e.approvalStatus !== "CHO_DUYET") throw new ActionError(FIN_MSG.expenseNotPending);
    // OGS-432: CEO đã từ chối → gửi lại thì CEO duyệt từng khoản, không vào lượt "Duyệt các khoản FO đã Approved" nữa.
    await tx.finExpense.update({
      where: { id: data.expenseId },
      data: { approvalStatus: "TU_CHOI", rejectReason: data.reason, approvedById: null, approvedAt: null, foApprovalStatus: null },
    });
    await logApproval(tx, data.expenseId, "TU_CHOI", session.user.id, data.reason);
  });
  revalidateFinance();
}

/** Manager gửi lại khoản chi bị từ chối (không sửa gì) → Chờ duyệt. Sửa rồi lưu cũng tự gửi lại (updateFinExpense). */
export async function resubmitFinExpense(id: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const e = await lockExpense(tx, expenseId);
    if (e.approvalStatus !== "TU_CHOI") throw new ActionError(FIN_MSG.expenseNotRejected);
    await tx.finExpense.update({ where: { id: expenseId }, data: { approvalStatus: "CHO_DUYET", rejectReason: null } });
    await logApproval(tx, expenseId, "GUI_DUYET", session.user.id);
  });
  revalidateFinance();
}

// ---------- OGS-403: đợt chi ----------

/** Thêm 1 đợt chi (drawer). Có BNK → tạo kèm dòng khớp EXP ở Đối soát. */
export async function addFinExpensePayment(input: unknown): Promise<{ id: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(expensePaymentSchema, input);
  const row = await db.$transaction((tx) =>
    createExpensePayment(tx, { expenseId: data.expenseId, amount: data.amount, paidDate: data.paidDate, note: data.note, bankTxnId: data.bankTransactionId }, session.user.id, "create"),
  );
  revalidateFinance();
  return row;
}

/** Xoá mềm 1 đợt chi (drawer) + xoá dòng khớp đi kèm. Chỉ khoản Đã duyệt (spec mục 8). */
export async function deleteFinExpensePayment(id: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const paymentId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    // OGS-438: đọc nội dung cũ TRƯỚC (đợt chi + dòng khớp xoá theo), ghi nhật ký SAU khi xoá mềm qua hết các bước kiểm — bị chặn thì cả
    // giao dịch quay lui, không còn dòng nhật ký.
    const snapshot = await expensePaymentSnapshot(tx, paymentId, { removeMatch: true });
    await softDeleteExpensePayment(tx, paymentId, session.user.id, { removeMatch: true, requireApproved: true });
    if (snapshot) await writeFinDeleteLog(tx, session.user.id, paymentId, snapshot);
  });
  revalidateFinance();
}

// ---------- OGS-403: budget theo Cost Center ----------

/** Nhập budget Cost Center + kỳ: chưa có → tạo; đã có → cập nhật đúng dòng đó (UNIQUE cost_center_id + period). */
export async function saveFinCostCenterBudget(input: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(costCenterBudgetSchema, input);
  if (!(await db.finCostCenter.findUnique({ where: { id: data.costCenterId }, select: { id: true } }))) throw new ActionError("Không tìm thấy Cost Center");
  const values = { amount: data.amount, note: data.note };
  await db.finCostCenterBudget.upsert({
    where: { costCenterId_period: { costCenterId: data.costCenterId, period: data.period } },
    create: { costCenterId: data.costCenterId, period: data.period, ...values, createdById: session.user.id },
    update: values,
  });
  revalidateFinance();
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
  const { session } = await requireFinanceManage();
  const expenseId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const old = await tx.finExpense.findUnique({ where: { id: expenseId }, select: { date: true, _count: { select: { payments: { where: { deletedAt: null } } } } } });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    await assertPeriodsOpen(tx, [old.date]);
    // OGS-403: còn đợt chi → xoá đợt chi trước (đợt đã xoá mềm + lịch sử duyệt xoá theo khoản chi).
    if (old._count.payments > 0) throw new ActionError(FIN_MSG.expenseHasPayments);
    // OGS-438: đọc nội dung cũ trước khi xoá dòng khớp "OS (cũ)" (để còn ghi lại), ghi nhật ký sau bước kiểm cuối.
    const snapshot = await expenseSnapshot(tx, expenseId);
    await removeLegacyMatch(tx, expenseLegacyRef(expenseId));
    await assertDocHasNoMatches(tx, { expenseId });
    await writeFinDeleteLog(tx, session.user.id, expenseId, snapshot);
    await tx.finExpense.delete({ where: { id: expenseId } });
  });
  revalidatePath("/finance", "layout");
}
