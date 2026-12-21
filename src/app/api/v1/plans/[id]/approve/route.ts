import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { approvePlanFor } from "@/lib/budgets/budget-server";

// POST /api/v1/plans/<id>/approve (OGS-178) — Manager trong team: Nháp → Đã trình; CEO: → Đã duyệt. Duyệt lần nữa / không đủ quyền → 403,
// CEO duyệt bản đã duyệt → 409. Luật: src/lib/budgets/budget-model.ts approveStep.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  return approvePlanFor(session, params.id);
});
