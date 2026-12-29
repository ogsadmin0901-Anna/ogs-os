import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { systemUserWhere, withAgentsMarked, withoutPeople } from "@/lib/system-users";
import { agentsForSpace, newAgentIds, spaceAllowsAgents } from "@/lib/people-options";
import { currentAgentUserId } from "@/lib/agent/context";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { getUserGrants } from "@/lib/rbac/can";
import { v63HasRole } from "@/lib/rbac/v63-model";
import { isFeedbackAdminRole } from "@/lib/feedback-box-model";
import { pickAgentDev } from "@/lib/feedback-approve-model";
import type { AuthzSession } from "@/lib/authz";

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

/** Người gọi (đã xác thực) — chỉ cần id + vai hệ thống. */
type Viewer = Pick<AuthzSession, "user">;

/** CEO / Admin (vai CEO V6.3 hoặc ADMIN hệ thống — cùng nhóm xem Hộp góp ý, OGS-265). */
async function isCeoOrAdmin(viewer: Viewer): Promise<boolean> {
  if (viewer.user.role === "ADMIN") return true;
  const grants = await getUserGrants(viewer.user.id);
  return isFeedbackAdminRole({ systemRole: viewer.user.role, ceo: v63HasRole(grants.v63Roles, "ceo") });
}

/**
 * Người gọi có được thấy / chọn Agent ở ô Người làm không (OGS-297): chỉ CEO / Admin; bot (dây chuyền agent qua API agent) như cũ.
 * Không truyền `viewer` → người gọi của request (requireAuth — chỗ gọi đã xác thực trước đó).
 */
export async function viewerSeesAgents(viewer?: Viewer): Promise<boolean> {
  if (currentAgentUserId() !== undefined) return true;
  return isCeoOrAdmin(viewer ?? (await requireAuth()));
}

/**
 * Ô chọn Người làm / Người phối hợp theo space của việc (OGS-145, OGS-297): space OGS + người xem là CEO / Admin → như withAgentsLast (người
 * thật, rồi nhóm "Agent"); còn lại → chỉ người thật. Agent đã gán từ trước vẫn hiện nhờ ô chọn tự chèn người đang chọn (withCurrentPerson /
 * chip của ô phối hợp).
 */
export async function withAgentsForSpace<T extends { id: string }>(
  spaceId: string | null | undefined,
  people: readonly T[],
  viewer?: Viewer,
): Promise<(T & { isAgent: boolean })[]> {
  const [list, allow] = await Promise.all([withAgentsLast(people), spaceAllowsAgentsById(spaceId)]);
  return agentsForSpace(list, allow && (await viewerSeesAgents(viewer)));
}

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const AGENT_NOT_ALLOWED_IN_SPACE = "Space này không giao việc cho Agent — chỉ space OGS mới chọn được Agent";
// i18n-ignore — câu lỗi gốc
export const AGENT_CEO_ONLY = "Chỉ CEO hoặc Admin giao việc cho Agent";

/**
 * Người dùng (không phải bot gọi qua API agent) chọn Agent MỚI ở space không cho Agent, hoặc không phải CEO / Admin (OGS-297) → chặn. Agent
 * đã gán từ trước giữ / gỡ được. Bot (dây chuyền agent) không bị chặn để việc cũ đang chạy trong dây chuyền không kẹt.
 */
export async function assertNoNewAgents(
  spaceId: string | null | undefined,
  next: readonly (string | null | undefined)[],
  current: readonly (string | null | undefined)[],
  viewer?: Viewer,
): Promise<void> {
  if (currentAgentUserId() !== undefined) return;
  const nextIds = next.filter((id): id is string => !!id);
  if (nextIds.length === 0) return;
  const agentIds = await getAgentUserIds();
  const fresh = newAgentIds(nextIds, current.filter((id): id is string => !!id), agentIds);
  if (fresh.length === 0) return;
  if (!(await spaceAllowsAgentsById(spaceId))) throw new ActionError(AGENT_NOT_ALLOWED_IN_SPACE);
  if (!(await viewerSeesAgents(viewer))) throw new ActionError(AGENT_CEO_ONLY);
}

/**
 * Agent Dev của space (OGS-297 — công tắc "Giao Agent Dev" khi duyệt góp ý): bot đang dùng được, là thành viên space, vai báo gần nhất là
 * "dev". Không có → null.
 */
export async function findSpaceAgentDev(spaceId: string): Promise<{ id: string; name: string | null } | null> {
  const agentIds = await getAgentUserIds();
  if (agentIds.size === 0) return null;
  const rows = await db.spaceMember.findMany({
    where: { spaceId, userId: { in: [...agentIds] } },
    select: { user: { select: { id: true, name: true, agentRoleProfiles: { orderBy: { reportedAt: "desc" }, take: 1, select: { role: true } } } } },
  });
  const picked = pickAgentDev(rows.map(({ user }) => ({ id: user.id, name: user.name, role: user.agentRoleProfiles[0]?.role })));
  return picked ? { id: picked.id, name: picked.name } : null;
}
