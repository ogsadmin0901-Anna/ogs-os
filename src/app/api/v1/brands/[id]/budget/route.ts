import { apiV1Route } from "@/lib/tasks/api-v1";
import { brandBudgetFor } from "@/lib/budgets/budget-server";

// GET /api/v1/brands/<id>/budget (OGS-178) — kế hoạch + ngân sách theo kỳ của 1 Nhãn, có Đã cam kết / Đã dùng / Còn được dùng.
// Chỉ CEO và Finance (chỉ xem); Manager, Staff → 403. Luật: src/lib/budgets/budget-model.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => brandBudgetFor(session, params.id));
