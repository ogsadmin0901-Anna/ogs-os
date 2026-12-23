"use server";

import { requireAuth } from "@/lib/require-auth";
import { ceoApproveBudgetFor, ceoApprovePlanFor } from "@/lib/budgets/budget-server";

// Trang Nhãn hàng — tab Kế hoạch & ngân sách (OGS-211): nút "CEO duyệt kế hoạch" / "CEO duyệt ngân sách". Quyền kiểm ở budget-server.ts
// (chỉ CEO — budgetCan "final-approve"; sai vai / sai lượt → 403 / 409 / 422). Giao diện tự tải lại trang sau khi bấm.
// Không mở cho agent / MCP (OS_BLOCKED_MODULES — luồng ra tiền).

export async function ceoApproveBrandPlan(planId: string): Promise<void> {
  await ceoApprovePlanFor(await requireAuth(), planId);
}

export async function ceoApproveBrandBudget(budgetId: string): Promise<void> {
  await ceoApproveBudgetFor(await requireAuth(), budgetId);
}
