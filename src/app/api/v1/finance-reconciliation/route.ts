import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canViewFinanceRecon } from "@/lib/finance/finance-access";
import { isLineStatus } from "@/lib/finance/finance-formulas";
import { parseFinanceFilters } from "@/lib/finance/finance-filter-model";
import { loadReconciliation } from "@/lib/finance/finance-queries";
import { reconciliationApiDto } from "@/lib/finance/recon-arap-api";

// GET /api/v1/finance-reconciliation?from=YYYY-MM-DD&to=YYYY-MM-DD&status=MATCHED|UNMATCHED (OGS-202 → OGS-250) — bảng A (dòng khớp) của
// tab Đối soát ngân hàng, chỉ để xem: { from, to, line_status, bank_count, truncated, rows: [{ match_id, bank_txn_id, doc_type, doc_id,
// amount_matched, line_status }] } — lọc theo Ngày NH trong From–To. doc_type = INV | EXP | CAP | TD | OTH; line_status = MATCHED ("Khớp") |
// UNMATCHED ("Chưa khớp"). From–To thiếu / sai → tháng hiện tại (giờ VN); status lạ → Tất cả. Quyền riêng finance.recon.view
// (ceo, v63_ceo, v63_fin, accountant; Admin qua bypass) — vai khác (kể cả HR cũ) → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  if (!(await canViewFinanceRecon(session.user.id))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  const params = Object.fromEntries(request.nextUrl.searchParams);
  // Tab Đối soát không còn ô lọc (OGS-250) → Line Status của API đọc thẳng từ tham số. OGS-404: Đối soát là sub-tab của tab Ngân hàng & Đối
  // soát — API giữ nguyên From–To tự do + Line Status.
  const f = parseFinanceFilters(params, { tab: "bank", sub: "reconciliation" }, new Date());
  const status = isLineStatus(params.status) ? params.status : null;
  const view = await loadReconciliation({ withOptions: false, filter: { from: f.from, to: f.to, status } });
  return reconciliationApiDto({ from: f.from, to: f.to, status }, view.matches);
});
