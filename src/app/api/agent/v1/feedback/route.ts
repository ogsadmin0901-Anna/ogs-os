import { agentRoute } from "@/lib/agent/api";
import { listFeedbackForAgent } from "@/lib/agent/feedback";

// GET /api/agent/v1/feedback?scope=score[&space=<KEY>][&limit=N] — "hàng chấm" của Agent PO trên bảng Feedback (chỉ token canPlan; bot
// làm = bot canPlan có username nhỏ nhất, bot khác nhận danh sách rỗng). limit mặc định 10, tối đa 50.
// → { items: [{ id, space, kind, status, title, description, product, theme, epic, reporter, createdAt, reach, impact, effort, scoredAt,
//      reasons, spec, insights, comments }], scales: { <KEY>: { reach, impact, effort } } }. Luật: lib/agent/feedback.ts, lib/feedback-po.ts.
export const GET = agentRoute(async ({ session, request, canPlan }) => {
  const q = request.nextUrl.searchParams;
  return listFeedbackForAgent(session, {
    scope: q.get("scope"),
    spaceKey: q.get("space")?.trim() || undefined,
    limit: q.get("limit"),
    canPlan,
  });
});
