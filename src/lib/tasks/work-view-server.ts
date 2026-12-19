import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { workViewScopeOf, workViewWhere, type WorkViewScope } from "@/lib/tasks/work-view-model";

// OGS-174 — nạp phạm vi xem việc (bảng quyền V6.3) của 1 người từ DB. Gọi mỗi lượt xác thực (requireAuth) và khi cần kiểm hộ người khác
// (filterVisibleWorkItems / canUserSeeWorkItem). React cache chỉ gộp trong 1 request — đổi vai trò / team có hiệu lực ngay ở lượt đọc
// sau (spec mục 9). Team = bảng teams V6.3 (OGS-166). Luật: work-view-model.ts.

export const loadWorkViewScope = cache(async (userId: string): Promise<WorkViewScope> => {
  const none: WorkViewScope = { kind: "limited", userId, groups: [], clientTeamIds: [], internalTeamIds: [], ownTeamId: null };
  if (!isId(userId)) return none;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      roleAssignments: { select: { role: { select: { key: true, isAdmin: true } } } },
      team: { select: { id: true, archivedAt: true } },
      managedTeams: { where: { archivedAt: null }, select: { id: true } },
    },
  });
  if (!user) return none;
  return workViewScopeOf({
    userId,
    isAdmin: user.role === "ADMIN" || user.roleAssignments.some((a) => a.role.isAdmin),
    isBot: user.role === "SYSTEM",
    roleKeys: user.roleAssignments.map((a) => a.role.key),
    teamId: user.team && !user.team.archivedAt ? user.team.id : null,
    managedTeamIds: user.managedTeams.map((t) => t.id),
  });
});

/** Id trong `ids` thuộc phạm vi xem `scope` (1 query cho cả lô; "all" → trả nguyên). Dùng sau khi đọc cache dùng chung. */
export async function idsInWorkView(scope: WorkViewScope, ids: readonly string[]): Promise<Set<string>> {
  if (scope.kind === "all" || ids.length === 0) return new Set(ids);
  const rows = await db.workItem.findMany({ where: { AND: [{ id: { in: [...ids] } }, workViewWhere(scope)] }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}
