import { agentRoute, readJson } from "@/lib/agent/api";
import { movePlanForAgent } from "@/lib/agent/projects";

// POST /api/agent/v1/projects/<id>/plan { to } — Agent lên plan (token canPlan) chuyển trạng thái plan: chưa có / can-sua → dang-len-plan →
// cho-duyet (nộp plan, cần ít nhất 1 Epic). da-duyet → 403 (chỉ người duyệt trên trang dự án). Sai bước / plan vừa đổi → 409.
// Trả { id, from, to }. Luật: src/lib/projects/plan.ts.
export const POST = agentRoute<{ id: string }>(async ({ session, request, params, canPlan }) => {
  const body = await readJson(request);
  return movePlanForAgent(session, params.id, body.to, canPlan);
});
