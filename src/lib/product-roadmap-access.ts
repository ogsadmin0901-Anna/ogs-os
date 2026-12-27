import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { canAccessSpace, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { canViewGoalsUser } from "@/lib/goal-access";
import type { RoadmapSpace } from "@/lib/product-roadmap-types";

// Phạm vi người xem của tab Roadmap (docs/AUTHZ.md): đúng 1 space SCRUM mình là thành viên (ADMIN: mọi space) + security
// level (KHÔNG có bypass ADMIN). Module server-only, KHÔNG "use server" (export của file "use server" là endpoint public).

export interface RoadmapScope {
  session: AuthzSession;
  space: RoadmapSpace;
  /** OGS-267: chỉ CEO có goals.view (canViewGoalsUser) — không thì Lộ trình ẩn mọi phần goal. */
  canViewGoals: boolean;
}

/** null = không phải thành viên / space không tồn tại / không phải SCRUM → trang trả 404. */
export async function getSpaceRoadmapScope(session: AuthzSession, spaceId: string): Promise<RoadmapScope | null> {
  if (!(await canAccessSpace(session, spaceId))) return null;
  const [space, canViewGoals] = await Promise.all([
    db.space.findUnique({ where: { id: spaceId }, select: { id: true, key: true, name: true, type: true } }),
    canViewGoalsUser(session.user.id),
  ]);
  if (!space || space.type !== "SCRUM") return null;
  return { session, space: { id: space.id, key: space.key, name: space.name }, canViewGoals };
}

/** Work item người xem đọc được trong space của tab (thành viên + security level). */
export function scopeWhere(scope: Pick<RoadmapScope, "session" | "space">): Prisma.WorkItemWhereInput {
  return { AND: [{ spaceId: scope.space.id }, readableWorkItemWhere(scope.session)] };
}
