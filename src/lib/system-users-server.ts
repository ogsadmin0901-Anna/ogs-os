import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { systemUserWhere, withAgentsMarked, withoutPeople } from "@/lib/system-users";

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
