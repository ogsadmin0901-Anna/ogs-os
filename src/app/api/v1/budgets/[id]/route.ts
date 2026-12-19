import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { updateBudgetLimitFor } from "@/lib/budgets/budget-server";

// PATCH /api/v1/budgets/<id> (OGS-178) — { amount_limit } sửa Hạn mức: CEO, Manager trong team. Đổi số → ngân sách về Nháp (duyệt lại 2 cấp);
// thấp hơn Đã cam kết + Đã dùng → 422. Luật: src/lib/budgets/budget-model.ts.
export const dynamic = "force-dynamic";

export const PATCH = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  updateBudgetLimitFor(session, params.id, await readJsonBody(request)),
);
