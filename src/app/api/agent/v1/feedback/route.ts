import { agentRoute } from "@/lib/agent/api";
import { listFeedbackForAgent, listFeedbackInboxForAgent } from "@/lib/agent/feedback";

// GET /api/agent/v1/feedback?scope=score[&space=<KEY>][&limit=N] — "hàng chấm" của Agent PO trên bảng Feedback (chỉ token canPlan; bot
// làm = bot canPlan có username nhỏ nhất, bot khác nhận danh sách rỗng). limit mặc định 10, tối đa 50.
// → { items: [{ id, space, kind, status, title, description, product, theme, epic, reporter, createdAt, reach, impact, effort, scoredAt,
//      reasons, spec, insights, comments }], scales: { <KEY>: { reach, impact, effort } } }. Luật: lib/agent/feedback.ts, lib/feedback-po.ts.
// GET /api/agent/v1/feedback?scope=inbox[&box=new,in_progress,done,rejected][&limit=N] — Hộp góp ý (OGS-265): token canPlan hoặc tài khoản
// CEO/Admin; lọc theo trạng thái hộp → { items: [{ id, space, kind, status, box, title, description, reporter, createdAt, seenAt, workItem }],
// counts }. Luật: listFeedbackInboxForAgent (lib/agent/feedback.ts).
export const GET = agentRoute(async ({ session, request, canPlan }) => {
  const q = request.nextUrl.searchParams;
  if (q.get("scope") === "inbox") return listFeedbackInboxForAgent(session, { box: q.get("box"), limit: q.get("limit"), canPlan });
  return listFeedbackForAgent(session, {
    scope: q.get("scope"),
    spaceKey: q.get("space")?.trim() || undefined,
    limit: q.get("limit"),
    canPlan,
  });
});
