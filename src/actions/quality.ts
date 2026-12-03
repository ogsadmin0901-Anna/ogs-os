"use server";

import { db } from "@/lib/db";
import { cached } from "@/lib/cache";
import { BUG_TYPE_NAME_FILTER } from "@/lib/bug-rules";
import type { AuthSession } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import { assertId, assertSpaceAccess } from "@/lib/authz";
import { ActionError } from "@/lib/action-error";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { ENUM_ROLE_TO_KEY } from "@/lib/rbac/catalog";
import { humanUserWhere } from "@/lib/system-users";

// Điểm chất lượng theo dev (bug được giao). Quyền: getQualityComparison (trang Quality) và getQualityScorecard đều cần
// RBAC "quality.view" (leaderboard Dashboard — dashboard.ts — chỉ hiện cho người có quyền này).
// Lọc theo space → phải là thành viên space (hoặc ADMIN).

interface UserQuality {
  userId: string;
  userName: string;
  critical: number;
  major: number;
  minor: number;
  production: number;
  qualityPercent: number;
}

/** month 1–12, năm 2000–2100, productId / spaceId là id hợp lệ (spaceId: phải đọc được space). */
async function checkScorecardInput(session: AuthSession, month: unknown, year: unknown, productId?: unknown, spaceId?: unknown) {
  if (!Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) throw new ActionError("Tháng không hợp lệ");
  if (!Number.isInteger(year) || (year as number) < 2000 || (year as number) > 2100) throw new ActionError("Năm không hợp lệ");
  if (productId) assertId(productId, "Sản phẩm");
  if (spaceId) await assertSpaceAccess(session, spaceId, "read");
}

export async function getQualityScorecard(month: number, year: number, productId?: string, spaceId?: string): Promise<UserQuality[]> {
  const session = await requirePermission("quality.view");
  await checkScorecardInput(session, month, year, productId, spaceId);
  return computeScorecard(month, year, productId, spaceId);
}

async function computeScorecard(month: number, year: number, productId?: string, spaceId?: string): Promise<UserQuality[]> {
  // Anchor month boundaries to UTC (matching vnMonthRange used app-wide) instead of
  // server-local time, so the scorecard buckets bugs by the same month everywhere.
  const startDate = new Date(Date.UTC(year, month - 1, 1));
  const endDate = new Date(Date.UTC(year, month, 1));

  // Dev = user đang được gán role hệ thống "Developer" ở trang Roles (nguồn đúng — đổi role ở /roles thì đổi theo),
  // còn hoạt động. Trước đây lọc theo enum User.role nên đổi Dev → Sale ở /roles vẫn còn trong bảng xếp hạng.
  const users = await db.user.findMany({
    where: { locked: false, ...humanUserWhere(), roleAssignments: { some: { role: { key: ENUM_ROLE_TO_KEY.DEV } } } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  // Find bug type IDs for relevant spaces
  const bugTypeWhere: Record<string, unknown> = { name: BUG_TYPE_NAME_FILTER };
  if (spaceId) bugTypeWhere.spaceId = spaceId;
  const bugTypes = await db.workItemType.findMany({ where: bugTypeWhere, select: { id: true } });
  const bugTypeIds = bugTypes.map((t) => t.id);

  if (bugTypeIds.length === 0) {
    return users.map((user) => ({ userId: user.id, userName: user.name, critical: 0, major: 0, minor: 0, production: 0, qualityPercent: 100 }));
  }

  // Query bug-type stories
  const bugs = await db.workItem.findMany({
    where: {
      typeId: { in: bugTypeIds },
      createdAt: { gte: startDate, lt: endDate },
      assigneeId: { not: null },
      ...IN_DELIVERY,
      // Việc PO đề xuất chưa duyệt không tính (lib/projects/plan-visibility.ts).
      AND: [visibleWorkWhere()],
      ...(productId ? { productId } : {}),
      ...(spaceId ? { spaceId } : {}),
    },
    select: {
      assigneeId: true,
      severity: true,
      status: true,
      environment: true,
    },
  });

  // Single-pass groupBy instead of O(n*m) filter per user
  const grouped = new Map<string, { critical: number; major: number; minor: number; production: number }>();
  for (const b of bugs) {
    if (!b.assigneeId) continue;
    const g = grouped.get(b.assigneeId) ?? { critical: 0, major: 0, minor: 0, production: 0 };
    if (b.severity === "CRITICAL") g.critical++;
    else if (b.severity === "MAJOR") g.major++;
    else if (b.severity === "MINOR") g.minor++;
    if (b.environment === "PRODUCTION") g.production++;
    grouped.set(b.assigneeId, g);
  }

  return users.map((user) => {
    const g = grouped.get(user.id) ?? { critical: 0, major: 0, minor: 0, production: 0 };
    const penalty = g.critical * 12 + g.major * 5 + g.minor * 2 + g.production * 5;
    const qualityPercent = Math.max(0, 100 - penalty);
    return { userId: user.id, userName: user.name, ...g, qualityPercent };
  });
}

export async function getQualityComparison(month: number, year: number, productId?: string, spaceId?: string) {
  // Kiểm quyền TRƯỚC khi đọc cache (cache dùng chung cho mọi người).
  const session = await requirePermission("quality.view");
  await checkScorecardInput(session, month, year, productId, spaceId);
  const cacheKey = `perf:${month}-${year}-${productId ?? "all"}-${spaceId ?? "all"}`;
  return cached(cacheKey, 120, async () => {
  let prevMonth = month - 1;
  let prevYear = year;
  if (prevMonth === 0) { prevMonth = 12; prevYear--; }
  // 2 tháng độc lập → tính song song thay vì tuần tự.
  const [current, previous] = await Promise.all([
    computeScorecard(month, year, productId, spaceId),
    computeScorecard(prevMonth, prevYear, productId, spaceId),
  ]);

  return current.map((c) => {
    const prev = previous.find((p) => p.userId === c.userId);
    const diff = prev ? c.qualityPercent - prev.qualityPercent : 0;
    return {
      ...c,
      prevScore: prev?.qualityPercent ?? null,
      diff,
      trend: diff > 0 ? "up" : diff < 0 ? "down" : "same",
    };
  });
  });
}
