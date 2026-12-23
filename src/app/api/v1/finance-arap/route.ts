import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canViewFinanceRecon } from "@/lib/finance/finance-access";
import { pickScopeValue } from "@/lib/finance/finance-filter-model";
import { loadArApAging } from "@/lib/finance/finance-queries";
import { arapApiDto } from "@/lib/finance/recon-arap-api";

// GET /api/v1/finance-arap?client=<id|none>&brand=<id|none> (OGS-202) — tuổi nợ của tab AR & AP Tracker tới hôm nay (giờ VN):
// { as_of, ar, ap }, mỗi phần { total, buckets: [4 khoảng NOT_DUE · OVERDUE_1_30 · OVERDUE_31_60 · OVERDUE_60_PLUS { key, total, count }],
// items: [{ id, code, label, due_date, days_overdue, bucket, alert: "red" | "orange" | null, outstanding }] }. Quyền riêng
// finance.recon.view (ceo, v63_ceo, v63_fin, accountant; Admin qua bypass) — vai khác (kể cả HR cũ) → 403 { error: "forbidden" }, kiểm
// TRƯỚC khi đọc gì.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  if (!(await canViewFinanceRecon(session.user.id))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  const q = request.nextUrl.searchParams;
  return arapApiDto(await loadArApAging({ client: pickScopeValue(q.get("client")), brand: pickScopeValue(q.get("brand")) }));
});
