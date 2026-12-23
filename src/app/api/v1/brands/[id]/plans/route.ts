import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { createPlanFor } from "@/lib/budgets/budget-server";

// POST /api/v1/brands/<id>/plans (OGS-178) — { period: "YYYY-MM", budgets: [{ project_id, amount_limit }] } → kế hoạch + ngân sách ở Nháp (201).
// CEO; Manager khi khách của Nhãn thuộc team mình. Nhãn đã có kế hoạch kỳ này → 409. Luật: src/lib/budgets/budget-model.ts.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await createPlanFor(session, params.id, await readJsonBody(request))),
);
