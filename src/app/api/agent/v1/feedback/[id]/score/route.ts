import { agentRoute, readJson } from "@/lib/agent/api";
import { scoreFeedbackForAgent } from "@/lib/agent/feedback";

// PUT /api/agent/v1/feedback/<id>/score { reach: 0–5, impact: 1–5, effort: 1–5, reasons: { reach, impact, effort }, spec } — Agent PO
// chấm + viết spec cho mục trên bảng Feedback. Chỉ bot làm (403); không có / đã lưu trữ → 404; đã quyết / người chấm tay → 409; body
// sai → 400. → { ok: true }.
export const PUT = agentRoute<{ id: string }>(async ({ session, request, params, canPlan }) =>
  scoreFeedbackForAgent(session, params.id, await readJson(request), canPlan),
);
