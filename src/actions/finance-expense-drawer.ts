"use server";

import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { FIN_MSG, type ExpenseRow } from "@/lib/finance/finance-model";
import { loadExpenseDrawer } from "@/lib/finance/finance-queries";
import type { ExpenseDrawerData } from "@/lib/finance/expense-tab-model";

// OGS-403 — đọc dữ liệu drawer chi tiết khoản chi (tab Chi phí & Thanh toán V4). Chỉ đọc; loader tự kiểm finance.view trước khi đọc
// (không có quyền → ActionError, không trả số nào). Thêm / xoá đợt chi, duyệt / từ chối: src/actions/finance-expenses.ts.

export async function getExpenseDrawer(expenseId: string): Promise<ExpenseDrawerData<ExpenseRow>> {
  if (!isId(expenseId)) throw new ActionError(FIN_MSG.notFound);
  return loadExpenseDrawer(expenseId);
}
