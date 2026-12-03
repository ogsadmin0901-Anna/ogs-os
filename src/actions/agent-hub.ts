"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isHumanUser } from "@/lib/projects/project-item-access";
import { ActionError } from "@/lib/action-error";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { buildHubAgents, TRAINER_ONLY, type HubOverview } from "@/lib/agent-training/hub";

// Trang Kiến thức (Users → Agent AI): 3 ô tổng quan (Chờ duyệt / Kho kiến thức / agent đang chạy) + cột "Xem theo" (từng agent có token
// còn hạn, vai, model, số mục chờ duyệt của vai). Mọi người thật (owner 2026-11-27), như actions/agent-training.ts. Chỉ đọc.

export async function getAgentHubOverview(): Promise<HubOverview> {
  const session = await requireAuth();
  if (!(await isHumanUser(session.user.id))) throw new ActionError(TRAINER_ONLY);

  const now = new Date();
  const liveToken = { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
  const [bots, profiles, drafts, active, files] = await Promise.all([
    db.user.findMany({
      where: { AND: [AGENT_WHERE, { locked: false, agentTokens: { some: liveToken } }] },
      select: { id: true, name: true, username: true, avatarUrl: true, agentTokens: { where: liveToken, select: { lastUsedAt: true } } },
    }),
    db.agentRoleProfile.findMany({ select: { userId: true, agentName: true, role: true, model: true, effort: true, limits: true, reportedAt: true } }),
    db.agentMemory.findMany({ where: { status: "DRAFT" }, select: { roles: true } }),
    db.agentMemory.count({ where: { status: "ACTIVE" } }),
    db.agentMemoryFile.count({ where: { memory: { status: "ACTIVE" } } }),
  ]);

  const agents = buildHubAgents(
    bots.map((b) => ({ id: b.id, name: b.name, username: b.username, avatarUrl: b.avatarUrl, tokenLastUsed: b.agentTokens.map((t) => t.lastUsedAt) })),
    profiles,
    drafts.map((d) => d.roles),
    now,
  );
  return { agents, counts: { draft: drafts.length, active, files } };
}
