import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canViewFinanceRecon } from "@/lib/finance/finance-access";
import { isLineStatus } from "@/lib/finance/finance-formulas";
import { parseFinanceFilters } from "@/lib/finance/finance-filter-model";
import { loadReconciliation } from "@/lib/finance/finance-queries";
import { reconciliationApiDto } from "@/lib/finance/recon-arap-api";

// GET /api/v1/finance-reconciliation?from=YYYY-MM-DD&to=YYYY-MM-DD&status=UNMATCHED|PARTIAL|MATCHED (OGS-202) — bảng MAT của tab Bank
// Reconciliation, chỉ để xem: { from, to, line_status, bank_count, truncated, rows: [{ match_id, bank_txn_id, doc_type, doc_id,
// amount_matched, line_status }] }. From–To thiếu / sai → tháng hiện tại (giờ VN); status lạ → Tất cả. Quyền riêng finance.recon.view
// (ceo, v63_ceo, v63_fin, accountant; Admin qua bypass) — vai khác (kể cả HR cũ) → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  if (!(await canViewFinanceRecon(session.user.id))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const f = parseFinanceFilters(params, { tab: "reconciliation", sub: null }, new Date());
  const status = isLineStatus(f.status) ? f.status : null;
  const view = await loadReconciliation({ from: f.from, to: f.to, status });
  return reconciliationApiDto({ from: f.from, to: f.to, status }, view);
});
