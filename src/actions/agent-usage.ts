"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { taskUrl } from "@/lib/agent/message-format";
import { parseTaskCode } from "@/lib/agent/pipeline";
import { dayKeyToDate, parseUsageRange, readStoredPromptParts, usageWindow, vnDayKey, type UsageRange } from "@/lib/agent/usage-model";
import {
  buildStepContext,
  buildUsageDays,
  buildUsageGroups,
  topUsageTasks,
  usageTotals,
  type UsageBotFacts,
  type UsageDay,
  type UsageGroup,
  type UsageRunGroup,
  type UsageStepContext,
  type UsageTaskTotal,
  type UsageTotals,
} from "@/lib/agent/usage-view";

// Tab "Mức dùng" của Users → Agent AI (docs/superpowers/specs/2026-11-12-agent-usage-design.md): token Claude + request của từng bản chạy
// trong kỳ (Hôm nay / 7 ngày / 30 ngày giờ VN). CHỈ ADMIN hệ thống. Chỉ đọc. Ghi: lib/agent/usage.ts + usage-counter.ts.

async function requireUsageAdmin() {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới xem mức dùng của agent");
  return session;
}

const num = (v: { toNumber(): number } | number | null | undefined): number => (v == null ? 0 : typeof v === "number" ? v : v.toNumber());

/** Request trong kỳ theo bot (cộng mọi token) và theo ngày. */
async function requestRows(sinceDay: string, userId?: string) {
  const rows = await db.agentApiDay.findMany({
    where: { day: { gte: dayKeyToDate(sinceDay) }, ...(userId && { token: { userId } }) },
    select: { day: true, requests: true, token: { select: { userId: true } } },
  });
  return rows.map((r) => ({ userId: r.token.userId, day: r.day.toISOString().slice(0, 10), requests: r.requests }));
}

export interface UsageOverview {
  range: UsageRange;
  days: string[];
  groups: UsageGroup[];
  totals: UsageTotals;
}

export async function getUsageOverview(rawRange: string | null): Promise<UsageOverview> {
  await requireUsageAdmin();
  const range = parseUsageRange(rawRange);
  const { days, since } = usageWindow(range);
  const inRange = { createdAt: { gte: since } };
  const [bots, runs, errors, instanceTasks, botTasks, requests] = await Promise.all([
    db.user.findMany({
      where: AGENT_WHERE,
      orderBy: { name: "asc" },
      select: { id: true, name: true, username: true, avatarUrl: true, agentTokens: { select: { lastUsedAt: true } } },
    }),
    db.agentUsageRun.groupBy({
      by: ["userId", "agentName", "role"],
      where: inRange,
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true, costUsd: true },
      _max: { createdAt: true },
    }),
    db.agentUsageRun.groupBy({ by: ["userId", "agentName", "role"], where: { ...inRange, ok: false }, _count: { _all: true } }),
    db.agentUsageRun.groupBy({ by: ["userId", "agentName", "role", "taskCode"], where: { ...inRange, taskCode: { not: null } } }),
    db.agentUsageRun.groupBy({ by: ["userId", "taskCode"], where: { ...inRange, taskCode: { not: null } } }),
    requestRows(days[0]),
  ]);

  const key = (r: { userId: string; agentName: string; role: string }) => `${r.userId}/${r.agentName}/${r.role}`;
  const errorBy = new Map(errors.map((e) => [key(e), e._count._all]));
  const tasksBy = new Map<string, number>();
  for (const t of instanceTasks) tasksBy.set(key(t), (tasksBy.get(key(t)) ?? 0) + 1);
  const runGroups: UsageRunGroup[] = runs.map((r) => ({
    userId: r.userId,
    agentName: r.agentName,
    role: r.role,
    runs: r._count._all,
    errors: errorBy.get(key(r)) ?? 0,
    inputTokens: r._sum.inputTokens ?? 0,
    outputTokens: r._sum.outputTokens ?? 0,
    costUsd: num(r._sum.costUsd),
    lastAt: r._max.createdAt?.toISOString() ?? null,
    tasks: tasksBy.get(key(r)) ?? 0,
  }));

  const facts = new Map<string, UsageBotFacts>();
  for (const bot of bots) {
    const last = bot.agentTokens.reduce<Date | null>((acc, t) => (t.lastUsedAt && (!acc || t.lastUsedAt > acc) ? t.lastUsedAt : acc), null);
    facts.set(bot.id, {
      requests: requests.filter((r) => r.userId === bot.id).reduce((a, r) => a + r.requests, 0),
      tasks: botTasks.filter((t) => t.userId === bot.id).length,
      // Lần dùng token chỉ tính khi trong kỳ (kỳ Hôm nay không hiện "hoạt động" của hôm qua).
      lastUsedAt: last && last >= since ? last.toISOString() : null,
    });
  }
  const groups = buildUsageGroups(
    bots.map((b) => ({ id: b.id, name: b.name, username: b.username, avatarUrl: b.avatarUrl })),
    runGroups,
    facts,
  );
  return { range, days, groups, totals: usageTotals(groups) };
}

/** Trần số lượt chạy đọc cho panel 1 dòng (30 ngày của 1 bản chạy thường vài nghìn). */
const DETAIL_RUN_LIMIT = 20_000;
const TOP_TASKS = 10;

export interface UsageTaskLink extends UsageTaskTotal {
  title: string | null;
  /** Đường dẫn trang việc; null = không còn / không tra được. */
  href: string | null;
}

export interface UsageDetail {
  days: UsageDay[];
  tasks: UsageTaskLink[];
  /** Ngữ cảnh đầu vào: trung bình ký tự từng phần / lượt theo bước (chỉ lượt bộ chạy gửi số đo). */
  context: UsageStepContext[];
  /** Có quá DETAIL_RUN_LIMIT lượt — số theo ngày / việc chỉ tính phần mới nhất. */
  truncated: boolean;
}

/** Mã task (KEY-12) → tiêu đề + đường dẫn trang việc (ADMIN xem mọi việc). Mã không còn / không tra được thì không có trong map. */
async function resolveTasks(codes: readonly string[]): Promise<Map<string, { title: string; href: string }>> {
  const refs = [...new Set(codes)].flatMap((code) => {
    const p = parseTaskCode(code);
    return p ? [{ taskNumber: p.number, space: { key: p.key } }] : [];
  });
  const rows = refs.length
    ? await db.workItem.findMany({ where: { OR: refs }, select: { id: true, title: true, taskNumber: true, space: { select: { id: true, key: true } } } })
    : [];
  const byCode = new Map<string, { title: string; href: string }>();
  for (const r of rows) {
    if (r.space && r.taskNumber != null) byCode.set(`${r.space.key}-${r.taskNumber}`, { title: r.title, href: taskUrl(null, r.space.id, r.id) });
  }
  return byCode;
}

async function linkTasks(tasks: readonly UsageTaskTotal[]): Promise<UsageTaskLink[]> {
  const byCode = await resolveTasks(tasks.map((t) => t.taskCode));
  return tasks.map((t) => {
    const hit = byCode.get(t.taskCode);
    return { ...t, title: hit?.title ?? null, href: hit?.href ?? null };
  });
}

/**
 * Panel của 1 dòng: theo ngày trong kỳ + 10 việc tốn nhiều token nhất + ngữ cảnh đầu vào theo bước. `agentName` null = cả bot (mọi bản chạy, có request theo ngày);
 * có agentName = 1 bản chạy (request không chia được theo bản chạy → null).
 */
export async function getUsageDetail(input: { userId: string; agentName: string | null; range: string | null }): Promise<UsageDetail> {
  await requireUsageAdmin();
  if (typeof input?.userId !== "string" || !input.userId) throw new ActionError("Thiếu agent");
  const agentName = typeof input.agentName === "string" && input.agentName ? input.agentName.slice(0, 60) : null;
  const { days, since } = usageWindow(parseUsageRange(input.range));
  const [runs, requests] = await Promise.all([
    db.agentUsageRun.findMany({
      where: { userId: input.userId, createdAt: { gte: since }, ...(agentName && { agentName }) },
      orderBy: { createdAt: "desc" },
      take: DETAIL_RUN_LIMIT + 1,
      select: { createdAt: true, taskCode: true, inputTokens: true, outputTokens: true, costUsd: true, ok: true, step: true, promptParts: true },
    }),
    agentName ? Promise.resolve(null) : requestRows(days[0], input.userId),
  ]);
  const lite = runs.slice(0, DETAIL_RUN_LIMIT).map((r) => ({
    day: vnDayKey(r.createdAt),
    taskCode: r.taskCode,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    costUsd: num(r.costUsd),
    ok: r.ok,
  }));
  const requestsByDay = requests ? new Map<string, number>() : null;
  for (const r of requests ?? []) requestsByDay?.set(r.day, (requestsByDay.get(r.day) ?? 0) + r.requests);
  return {
    days: buildUsageDays(days, lite, requestsByDay),
    tasks: await linkTasks(topUsageTasks(lite, TOP_TASKS)),
    context: buildStepContext(runs.slice(0, DETAIL_RUN_LIMIT).map((r) => ({ step: r.step, promptParts: readStoredPromptParts(r.promptParts) }))),
    truncated: runs.length > DETAIL_RUN_LIMIT,
  };
}

/** Số request lỗi tối đa liệt kê khi bấm "x lỗi". */
const FAILURE_LIMIT = 50;

export interface UsageFailure {
  id: string;
  at: string;
  botName: string;
  agentName: string;
  taskCode: string | null;
  /** Đường dẫn trang việc; null = không gắn việc / không tra được. */
  taskHref: string | null;
  step: string;
  /** null = bộ chạy bản cũ không gửi lý do. */
  error: string | null;
}

export interface UsageFailureList {
  items: UsageFailure[];
  /** Tổng số request lỗi trong kỳ (có thể > items.length). */
  total: number;
}

/**
 * Request lỗi (ok = false) trong kỳ, mới nhất trước, tối đa 50. `userId` null = mọi agent; `agentName` null = mọi bản chạy của bot.
 * Cùng quyền với trang (ADMIN hệ thống), chỉ đọc.
 */
export async function getUsageFailures(input: { userId: string | null; agentName: string | null; range: string | null }): Promise<UsageFailureList> {
  await requireUsageAdmin();
  const userId = typeof input?.userId === "string" && input.userId ? input.userId.slice(0, 30) : null;
  const agentName = userId && typeof input.agentName === "string" && input.agentName ? input.agentName.slice(0, 60) : null;
  const { since } = usageWindow(parseUsageRange(input?.range ?? null));
  const where = { ok: false, createdAt: { gte: since }, ...(userId && { userId }), ...(agentName && { agentName }) };
  const [rows, total] = await Promise.all([
    db.agentUsageRun.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: FAILURE_LIMIT,
      select: { id: true, createdAt: true, agentName: true, taskCode: true, step: true, error: true, user: { select: { name: true } } },
    }),
    db.agentUsageRun.count({ where }),
  ]);
  const tasks = await resolveTasks(rows.flatMap((r) => (r.taskCode ? [r.taskCode] : [])));
  return {
    total,
    items: rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      botName: r.user.name,
      agentName: r.agentName,
      taskCode: r.taskCode,
      taskHref: r.taskCode ? (tasks.get(r.taskCode)?.href ?? null) : null,
      step: r.step,
      error: r.error,
    })),
  };
}

/** Cột "Token 7 ngày" ở tab Cài đặt: token (vào + ra) 7 ngày qua theo bot. */
export async function getWeekTokensByBot(): Promise<Record<string, number>> {
  await requireUsageAdmin();
  const { since } = usageWindow("7d");
  const rows = await db.agentUsageRun.groupBy({
    by: ["userId"],
    where: { createdAt: { gte: since } },
    _sum: { inputTokens: true, outputTokens: true },
  });
  return Object.fromEntries(rows.map((r) => [r.userId, (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0)]));
}
