"use server";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { cached } from "@/lib/cache";
import { getQualityScorecard } from "@/actions/quality";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace, isSystemAdmin, readableSpaceWhere } from "@/lib/authz";
import { can } from "@/lib/rbac/can";
import { parseInput } from "@/lib/validations/goal";

const CACHE_TTL_SECONDS = 30;
const DATE_RANGES = ["all", "today", "thisWeek", "thisMonth", "last30"] as const;
type DateRange = (typeof DATE_RANGES)[number];

function getDateRange(range?: DateRange): { gte?: Date } {
  if (!range || range === "all") return {};
  const now = new Date();
  switch (range) {
    case "today": {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { gte: start };
    }
    case "thisWeek": {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      start.setHours(0, 0, 0, 0);
      return { gte: start };
    }
    case "thisMonth":
      return { gte: new Date(now.getFullYear(), now.getMonth(), 1) };
    case "last30": {
      const start = new Date();
      start.setDate(start.getDate() - 30);
      return { gte: start };
    }
    default: return {};
  }
}

const optionalId = z.string().min(1).max(40).optional();
const filtersSchema = z
  .object({ spaceId: optionalId, sprintId: optionalId, productId: optionalId, dateRange: z.enum(DATE_RANGES).optional() })
  .optional();
/** Kiểu tham số public (client có thể gửi bất cứ gì — bugScope kiểm lại bằng zod, dateRange lạ bị từ chối). */
type DashboardFilters = { spaceId?: string; sprintId?: string; productId?: string; dateRange?: string };
type ParsedFilters = NonNullable<z.output<typeof filtersSchema>>;

// Build where clause for Bug queries — filter by space + sprint + product
function buildBugWhere(opts: ParsedFilters): Prisma.BugWhereInput {
  const where: Prisma.BugWhereInput = {};
  if (opts.spaceId) where.spaceId = opts.spaceId;
  if (opts.productId) where.productId = opts.productId;
  if (opts.sprintId) where.workItem = { sprintId: opts.sprintId };
  const dateFilter = getDateRange(opts.dateRange);
  if (dateFilter.gte) where.createdAt = dateFilter;
  return where;
}

interface BugScope {
  /** Điều kiện Bug: bộ lọc AND chỉ các space người xem đọc được (ADMIN: mọi space). */
  where: Prisma.BugWhereInput;
  filters: ParsedFilters;
  /** Hậu tố cache: tách theo người xem (non-admin) + bộ lọc — không chia sẻ số liệu giữa người có phạm vi khác nhau. */
  cacheKey: string;
}

/**
 * Phạm vi dữ liệu bug của người gọi. Non-admin chỉ thấy bug thuộc space mình là thành viên (bug không thuộc space nào
 * → chỉ ADMIN), giống readableSpaceWhere. Bộ lọc từ client được kiểm bằng zod (id là chuỗi, dateRange thuộc enum).
 */
async function bugScope(filters: unknown): Promise<BugScope> {
  const session = await requireAuth();
  const parsed = parseInput(filtersSchema, filters) ?? {};
  const viewer = isSystemAdmin(session) ? "all" : `u:${session.user.id}`;
  return {
    where: { AND: [readableSpaceWhere(session), buildBugWhere(parsed)] },
    filters: parsed,
    cacheKey: `${viewer}:${parsed.spaceId ?? "all"}:${parsed.sprintId ?? "all"}:${parsed.productId ?? "all"}:${parsed.dateRange ?? "all"}`,
  };
}

/** Gộp điều kiện riêng của từng truy vấn với phạm vi (luôn AND, không spread đè). */
const withScope = (scope: BugScope, extra: Prisma.BugWhereInput): Prisma.BugWhereInput => ({ AND: [scope.where, extra] });

export async function getDashboardStats(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:stats:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    // All dashboard stats and charts derive from the Bug model so the headline
    // numbers reconcile with the per-product/per-status/per-space breakdowns.
    const [openBugs, criticalBugs, productionBugs, resolvedBugs] =
      await Promise.all([
        db.bug.count({ where: withScope(scope, { status: { notIn: ["RESOLVED"] } }) }),
        db.bug.count({ where: withScope(scope, { severity: "CRITICAL", status: { notIn: ["RESOLVED"] } }) }),
        db.bug.count({ where: withScope(scope, { environment: "PRODUCTION", status: { notIn: ["RESOLVED"] } }) }),
        db.bug.findMany({
          where: withScope(scope, { status: "RESOLVED" }),
          select: { createdAt: true, resolvedAt: true, updatedAt: true },
        }),
      ]);

    const totalResolved = resolvedBugs.length;
    let avgResolutionDays = 0;
    if (totalResolved > 0) {
      const totalDays = resolvedBugs.reduce((sum, bug) => {
        // resolvedAt is the true resolution moment; fall back to updatedAt only for
        // legacy rows that predate the resolvedAt column.
        const end = new Date(bug.resolvedAt ?? bug.updatedAt).getTime();
        const diff = end - new Date(bug.createdAt).getTime();
        return sum + diff / (1000 * 60 * 60 * 24);
      }, 0);
      avgResolutionDays = Math.round((totalDays / totalResolved) * 10) / 10;
    }

    return {
      openBugs,
      criticalBugs,
      productionBugs,
      totalResolved,
      avgResolutionDays,
    };
  });
}

export async function getBugsByEnvironment(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:bugsByEnvironment:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const results = await db.bug.groupBy({
      by: ["environment"],
      where: withScope(scope, { status: { notIn: ["RESOLVED"] } }),
      _count: { _all: true },
    });

    const envOrder = ["PRODUCTION", "BETA"] as const;
    return envOrder.map((env) => ({
      environment: env,
      count: results.find((r: { environment: string; _count: { _all: number } }) => r.environment === env)?._count._all ?? 0,
    }));
  });
}

export async function getBugsByStatus(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:bugsByStatus:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const results = await db.bug.groupBy({
      by: ["status"],
      where: scope.where,
      _count: { _all: true },
    });
    const statusOrder = ["NEW", "IN_PROGRESS", "RESOLVED"] as const;
    return statusOrder.map((status) => ({
      status,
      count: results.find((r: { status: string; _count: { _all: number } }) => r.status === status)?._count._all ?? 0,
    }));
  });
}

export async function getMonthlyBugTrend(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:monthlyBugTrend:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    // "created" buckets by createdAt; "resolved" must bucket by resolvedAt
    // (a bug resolved in March is a March resolution, even if created in January;
    // a bug created before the window but resolved this month must still count).
    const [createdBugs, resolvedBugs] = await Promise.all([
      db.bug.findMany({
        where: withScope(scope, { createdAt: { gte: sixMonthsAgo } }),
        select: { createdAt: true },
      }),
      db.bug.findMany({
        where: withScope(scope, { resolvedAt: { gte: sixMonthsAgo } }),
        select: { resolvedAt: true },
      }),
    ]);

    const months: { month: string; created: number; resolved: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const year = d.getFullYear();
      const month = d.getMonth();
      const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });

      const created = createdBugs.filter((b) => {
        const bd = new Date(b.createdAt);
        return bd.getFullYear() === year && bd.getMonth() === month;
      }).length;

      const resolved = resolvedBugs.filter((b) => {
        if (!b.resolvedAt) return false;
        const bd = new Date(b.resolvedAt);
        return bd.getFullYear() === year && bd.getMonth() === month;
      }).length;

      months.push({ month: label, created, resolved });
    }

    return months;
  });
}

export async function getBugsByPerson(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:bugsByPerson:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const bugs = await db.bug.groupBy({
      by: ["assigneeId"],
      where: withScope(scope, { status: { notIn: ["RESOLVED"] }, assigneeId: { not: null } }),
      _count: { _all: true },
      orderBy: { _count: { assigneeId: "desc" } },
      take: 10,
    });

    const userIds = bugs.map((b) => b.assigneeId).filter(Boolean) as string[];
    const users = await db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u.name]));

    return bugs.map((b) => ({
      name: userMap.get(b.assigneeId!) ?? "Unknown",
      count: b._count._all,
    }));
  });
}

export async function getBugsByProduct(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:bugsByProduct:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const results = await db.bug.groupBy({
      by: ["productId"],
      where: withScope(scope, { status: { notIn: ["RESOLVED"] }, productId: { not: null } }),
      _count: { _all: true },
    });

    const productIds = results.map((r) => r.productId).filter(Boolean) as string[];
    const products = await db.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p.name]));

    return results.map((r) => ({
      name: productMap.get(r.productId!) ?? "Unknown",
      count: r._count._all,
    }));
  });
}

export async function getDailyBugTimeline(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:dailyBugTimeline:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
    thirtyDaysAgo.setHours(0, 0, 0, 0);

    const bugs = await db.bug.findMany({
      where: withScope(scope, { createdAt: { gte: thirtyDaysAgo } }),
      select: { createdAt: true },
    });

    const bugsByDate = new Map<string, number>();
    for (const b of bugs) {
      const bd = new Date(b.createdAt);
      const key = `${bd.getFullYear()}-${bd.getMonth()}-${bd.getDate()}`;
      bugsByDate.set(key, (bugsByDate.get(key) ?? 0) + 1);
    }

    const days: { date: string; count: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      days.push({ date: dateStr, count: bugsByDate.get(key) ?? 0 });
    }

    return days;
  });
}

export async function getSeverityEnvHeatmap(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:severityEnvHeatmap:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    // Aggregate counts per (severity, environment) in the DB instead of pulling
    // every open bug row and counting in memory. The UI reshapes into a fixed
    // 3×2 grid and fills missing combos with 0, so groupBy (which omits empty
    // combos) preserves identical output.
    const grouped = await db.bug.groupBy({
      by: ["severity", "environment"],
      where: withScope(scope, { status: { notIn: ["RESOLVED"] } }),
      _count: { _all: true },
    });

    const severities = ["CRITICAL", "MAJOR", "MINOR"] as const;
    const envs = ["PRODUCTION", "BETA"] as const;

    return severities.map((severity) =>
      envs.map((env) => ({
        severity,
        environment: env,
        count:
          grouped.find(
            (g: { severity: string; environment: string; _count: { _all: number } }) =>
              g.severity === severity && g.environment === env,
          )?._count._all ?? 0,
      }))
    ).flat();
  });
}

export async function getKpiLeaderboard(filters?: DashboardFilters) {
  const { filters: parsed } = await bugScope(filters);
  // Kiểm quyền TRƯỚC cache (cache dùng chung): leaderboard = điểm Quality → cần quality.view; lọc space → phải đọc được space.
  const session = await requireAuth();
  if (!(await can(session.user.id, "quality.view"))) return [];
  if (parsed.spaceId && !(await canAccessSpace(session, parsed.spaceId))) return [];
  const cacheKey = `dashboard:kpi:${parsed.spaceId ?? "all"}:${parsed.productId ?? "all"}`;
  return cached(cacheKey, CACHE_TTL_SECONDS, async () => {
    const now = new Date();
    // Dùng chung getQualityScorecard (nguồn KPI chuẩn) → leaderboard & trang Quality
    // luôn khớp: reopened = TỔNG reopenCount (bản cũ đếm status==="REOPENED" nên lệch số).
    const scorecard = await getQualityScorecard(
      now.getMonth() + 1,
      now.getFullYear(),
      parsed.productId,
      parsed.spaceId,
    );
    return scorecard
      .map((u) => ({ name: u.userName, score: u.qualityPercent, bugs: u.critical + u.major + u.minor }))
      .sort((a, b) => b.score - a.score);
  });
}

export async function getCumulativeBugFlow(filters?: DashboardFilters) {
  const scope = await bugScope(filters);
  return cached(`dashboard:cumulativeBugFlow:${scope.cacheKey}`, CACHE_TTL_SECONDS, async () => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
    thirtyDaysAgo.setHours(0, 0, 0, 0);

    const bugs = await db.bug.findMany({
      where: withScope(scope, { createdAt: { gte: thirtyDaysAgo } }),
      select: { createdAt: true, status: true, resolvedAt: true },
    });

    const days: { date: string; created: number; resolved: number }[] = [];
    let totalCreated = 0;
    let totalResolved = 0;

    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

      totalCreated += bugs.filter((b) => {
        const bd = new Date(b.createdAt);
        return bd >= dayStart && bd < dayEnd;
      }).length;

      totalResolved += bugs.filter((b) => {
        if (!b.resolvedAt) return false;
        const rd = new Date(b.resolvedAt);
        return rd >= dayStart && rd < dayEnd;
      }).length;

      days.push({ date: dateStr, created: totalCreated, resolved: totalResolved });
    }

    return days;
  });
}
