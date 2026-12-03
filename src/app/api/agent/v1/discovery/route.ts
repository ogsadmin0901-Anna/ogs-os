import { agentRoute } from "@/lib/agent/api";
import { listDiscoveryForAgent, parseDiscoveryScope } from "@/lib/agent/discovery";

// GET /api/agent/v1/discovery?scope=score|adopt[&space=<KEY>] — hàng Discovery của Agent PO (chỉ token canPlan, ≤ 50 mục):
// [{ code, title, description, projectId, projectName, intake, score: {impact,reach,effort,reasons}|null, comments }].
// score = mục bot sở hữu chưa chấm / người bình luận sau lần chấm; adopt = mục "Làm ngay" chờ đưa vào dự án bot lên plan (plan đã duyệt
// hoặc chưa có plan). Luật: lib/agent/discovery.ts, lib/discovery-queue.ts.
export const GET = agentRoute(async ({ session, request, canPlan }) => {
  const q = request.nextUrl.searchParams;
  return listDiscoveryForAgent(session, {
    scope: parseDiscoveryScope(q.get("scope")),
    spaceKey: q.get("space")?.trim() || undefined,
    canPlan,
  });
});
