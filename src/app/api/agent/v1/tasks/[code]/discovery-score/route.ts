import { agentRoute, readJson } from "@/lib/agent/api";
import { scoreDiscoveryForAgent } from "@/lib/agent/discovery";

// PUT /api/agent/v1/tasks/KEY-12/discovery-score { impact, reach, effort, reasons: { impact, reach, effort } } — Agent PO chấm mục
// Discovery: 3 số nguyên 1–5 + lý do ≤ 500 ký tự mỗi điểm. Chỉ token canPlan của bot sở hữu mục; mục đã Làm ngay / Không làm → 409.
export const PUT = agentRoute<{ code: string }>(async ({ session, request, params, canPlan }) =>
  scoreDiscoveryForAgent(session, params.code, await readJson(request), canPlan),
);
