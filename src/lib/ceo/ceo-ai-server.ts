import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { waitingByBot } from "@/lib/data-hub/agent-control-queries";
import { CEO_ALERT_MSG, CeoAlertError } from "@/lib/ceo/ceo-alerts-model";
import { canUseCeoAlerts } from "@/lib/ceo/ceo-alerts-server";
import { buildCeoAgentsView, vnRangeInstants, type CeoAgentRunGroup, type CeoAgentsView } from "@/lib/ceo/ceo-ai-model";

// Tab 7 «Quản trị bằng AI» (OGS-344) — đọc số Agent rồi gọi luật thuần ceo-ai-model.ts. Server-only, CHỈ ĐỌC (không ghi, không gửi thông
// báo, không gọi AI, không cache — số CEO phải mới).
//  - Quyền: cùng cổng trang /ceo (luật CEO Radar — canUseCeoAlerts); thiếu → CeoAlertError 403. Không thêm luật phân quyền mới.
//  - Nguồn dùng lại của Agent Control (Data Hub): bot = AGENT_WHERE (Users → Agent AI); lượt chạy + chi phí = AgentUsageRun (ok, costUsd)
//    trong kỳ; trạng thái = AgentStatus (mất kết nối sau 5 phút) + cờ Dừng của AgentControlProfile; chờ duyệt = waitingByBot (lúc xem).

export async function loadCeoAgentsData(session: AuthSession, range: { from: string; to: string }, now: Date): Promise<CeoAgentsView> {
  if (!(await canUseCeoAlerts(session))) throw new CeoAlertError(CEO_ALERT_MSG.denied, 403);
  const bots = await db.user.findMany({
    where: AGENT_WHERE,
    orderBy: [{ locked: "asc" }, { name: "asc" }],
    select: { id: true, name: true, locked: true, agentControlProfile: { select: { stopped: true } } },
  });
  const ids = bots.map((b) => b.id);
  const span = vnRangeInstants(range);
  const [runs, lanes, waiting] = await Promise.all([
    ids.length && span
      ? db.agentUsageRun.groupBy({
          by: ["userId", "ok"],
          where: { userId: { in: ids }, createdAt: { gte: span.gte, lt: span.lt } },
          _count: { _all: true, costUsd: true },
          _sum: { costUsd: true },
        })
      : Promise.resolve([]),
    ids.length ? db.agentStatus.findMany({ where: { userId: { in: ids } }, select: { userId: true, state: true, updatedAt: true } }) : Promise.resolve([]),
    waitingByBot(ids),
  ]);
  const groups: CeoAgentRunGroup[] = runs.map((g) => ({
    userId: g.userId,
    ok: g.ok,
    runs: g._count._all,
    costRuns: g._count.costUsd,
    costUsd: Number(g._sum.costUsd ?? 0),
  }));
  return buildCeoAgentsView(
    {
      bots: bots.map((b) => ({ id: b.id, name: b.name, locked: b.locked, stopped: b.agentControlProfile?.stopped === true })),
      runs: groups,
      lanes,
      waiting,
    },
    now,
  );
}
