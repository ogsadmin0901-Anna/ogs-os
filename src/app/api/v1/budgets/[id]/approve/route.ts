import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { approveBudgetFor } from "@/lib/budgets/budget-server";

// POST /api/v1/budgets/<id>/approve (OGS-178) — Manager trong team: Nháp → Đã trình; CEO: → Đã duyệt (kế hoạch chưa Đã duyệt → 422).
// Duyệt lần nữa / không đủ quyền → 403. Luật: src/lib/budgets/budget-model.ts approveStep.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  return approveBudgetFor(session, params.id);
});
