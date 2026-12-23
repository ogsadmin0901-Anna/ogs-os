import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canOpenFinanceHomeFor, loadFinanceHome } from "@/lib/finance/finance-home";
import { financeHomeApiDto } from "@/lib/finance/finance-home-model";

// GET /api/v1/finance-home (OGS-197) — số liệu Trang chủ Finance (W34): 3 nút nhanh, 4 ô (receivable · payable · bank_balance ·
// open_tasks) và 3 thẻ (due_tasks · attention_invoices · recurring). Mỗi phần { status: "ok", data } hoặc { status: "error" } (phần lỗi
// không kéo phần khác). Chỉ vai ceo, v63_ceo, v63_fin, accountant hoặc Admin (còn quyền Xem Finance); vai khác (kể cả HR cũ có
// finance.view) → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì. Tiền là số nguyên ₫.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => {
  if (!(await canOpenFinanceHomeFor(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return financeHomeApiDto(await loadFinanceHome(session));
});
