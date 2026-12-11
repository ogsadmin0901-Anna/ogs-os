import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { systemUserWhere, withAgentsMarked, withoutPeople } from "@/lib/system-users";
import { agentsForSpace, newAgentIds, spaceAllowsAgents } from "@/lib/people-options";
import { currentAgentUserId } from "@/lib/agent/context";
import { ActionError } from "@/lib/action-error";

// Bản server của src/lib/system-users.ts: lọc tài khoản hệ thống khỏi danh sách người đã nạp sẵn mà KHÔNG có username
// (vd getSpaceMembers trả id / tên / avatar) — tra id tài khoản hệ thống 1 lần mỗi request (React cache).

/** Id các tài khoản hệ thống (username trong SYSTEM_USERNAMES). */
export const getSystemUserIds = cache(async (): Promise<ReadonlySet<string>> => {
  const rows = await db.user.findMany({ where: systemUserWhere(), select: { id: true } });
  return new Set(rows.map((row) => row.id));
});

/** Id bot AI đang dùng được: có token agent chưa thu hồi, chưa hết hạn, user chưa khoá (scripts/agent-token.ts). */
export const getAgentUserIds = cache(async (): Promise<ReadonlySet<string>> => {
  const now = new Date();
  const rows = await db.agentToken.findMany({
    where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], user: { locked: false } },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
});

/** Ô chọn PIC dự án / người làm: người thật trước, rồi bot AI (`isAgent: true` — nhóm "Agent"); bỏ tài khoản hệ thống khác. */
export async function withAgentsLast<T extends { id: string }>(people: readonly T[]): Promise<(T & { isAgent: boolean })[]> {
  const [systemIds, agentIds] = await Promise.all([getSystemUserIds(), getAgentUserIds()]);
  return withAgentsMarked(people, systemIds, agentIds);
}

/** Danh sách chọn người (PIC, người phụ trách, thành viên…) không gồm tài khoản hệ thống. */
export async function withoutSystemUsers<T extends { id: string }>(people: readonly T[]): Promise<T[]> {
  return withoutPeople(people, await getSystemUserIds());
}

/** Mã space (1 lần mỗi request). */
const spaceKeyOf = cache(async (spaceId: string): Promise<string | null> => {
  const row = await db.space.findUnique({ where: { id: spaceId }, select: { key: true } });
  return row?.key ?? null;
});

/** Space có được chọn Agent ở ô Người làm / Người phối hợp không (OGS-145 — chỉ space mã AGENT_SPACE_KEY). */
export async function spaceAllowsAgentsById(spaceId: string | null | undefined): Promise<boolean> {
  return spaceId ? spaceAllowsAgents(await spaceKeyOf(spaceId)) : false;
}

/**
 * Ô chọn Người làm / Người phối hợp theo space của việc (OGS-145): space OGS → như withAgentsLast (người thật, rồi nhóm "Agent"); space
 * khác → chỉ người thật. Agent đã gán từ trước vẫn hiện nhờ ô chọn tự chèn người đang chọn (withCurrentPerson / chip của ô phối hợp).
 */
export async function withAgentsForSpace<T extends { id: string }>(
  spaceId: string | null | undefined,
  people: readonly T[],
): Promise<(T & { isAgent: boolean })[]> {
  const [list, allow] = await Promise.all([withAgentsLast(people), spaceAllowsAgentsById(spaceId)]);
  return agentsForSpace(list, allow);
}

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const AGENT_NOT_ALLOWED_IN_SPACE = "Space này không giao việc cho Agent — chỉ space OGS mới chọn được Agent";

/**
 * Người dùng (không phải bot gọi qua API agent) chọn Agent MỚI ở space không cho Agent → chặn. Agent đã gán từ trước giữ / gỡ được.
 * Bot (dây chuyền agent) không bị chặn để việc cũ đang chạy trong dây chuyền không kẹt.
 */
export async function assertNoNewAgents(
  spaceId: string | null | undefined,
  next: readonly (string | null | undefined)[],
  current: readonly (string | null | undefined)[],
): Promise<void> {
  if (currentAgentUserId() !== undefined) return;
  const nextIds = next.filter((id): id is string => !!id);
  if (nextIds.length === 0) return;
  const agentIds = await getAgentUserIds();
  const fresh = newAgentIds(nextIds, current.filter((id): id is string => !!id), agentIds);
  if (fresh.length === 0 || (await spaceAllowsAgentsById(spaceId))) return;
  throw new ActionError(AGENT_NOT_ALLOWED_IN_SPACE);
}
