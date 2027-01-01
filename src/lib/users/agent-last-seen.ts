import "server-only";
import { db } from "@/lib/db";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { latestDate } from "@/lib/users/user-activity-model";

/**
 * Lần thấy agent gần nhất theo luật Agent Hub (actions/agent-hub.ts): token còn hạn gọi OS hoặc báo hồ sơ vai. Chỉ đọc thời điểm dùng
 * token (lastUsedAt) — KHÔNG đọc / trả giá trị token (OGS-421). Dùng ở danh sách Người dùng và mục Tài khoản hệ thống.
 */
export async function agentLastSeen(now: Date): Promise<Map<string, Date | null>> {
  const liveToken = { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
  const [bots, profiles] = await Promise.all([
    db.user.findMany({ where: AGENT_WHERE, select: { id: true, agentTokens: { where: liveToken, select: { lastUsedAt: true } } } }),
    db.agentRoleProfile.groupBy({ by: ["userId"], _max: { reportedAt: true } }),
  ]);
  const reported = new Map(profiles.map((p) => [p.userId, p._max.reportedAt]));
  return new Map(bots.map((b) => [b.id, latestDate([...b.agentTokens.map((t) => t.lastUsedAt), reported.get(b.id)])]));
}

/** Vai agent đã báo lên (mới nhất trước) theo từng bot — để đoán vai của bot (agentRoleOf). */
export async function agentReportedRoles(userIds: readonly string[]): Promise<Map<string, string[]>> {
  if (userIds.length === 0) return new Map();
  const rows = await db.agentRoleProfile.findMany({
    where: { userId: { in: [...userIds] } },
    orderBy: { reportedAt: "desc" },
    select: { userId: true, role: true },
  });
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), r.role]);
  return out;
}
