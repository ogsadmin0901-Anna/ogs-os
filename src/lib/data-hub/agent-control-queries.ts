import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { readableWorkItemWhere } from "@/lib/authz";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { resolveCodes } from "@/lib/agent/live-board";
import { laneState } from "@/lib/agent/live-model";
import { AI_STATES } from "@/lib/agent/pipeline";
import {
  controlFlagsOf,
  COST_LOG_PAGE_SIZE,
  isControlAction,
  parsePauseReason,
  rateOf,
  USD_VND_RATE_KEY,
  usdToVnd,
  vnDayRange,
  vnMonthOf,
  vnMonthRange,
} from "@/lib/agent/control-model";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { humanUserWhere, SYSTEM_USERNAMES } from "@/lib/system-users";
import { requireSystemCeo, type DataHubViewer } from "@/lib/data-hub/data-hub-access";
import type {
  AgentCostLogView,
  AgentCostView,
  AgentDetailView,
  AgentListRow,
  AgentOverviewView,
  ApprovalView,
  LiveStateKey,
  PersonRef,
  TaskRefView,
  UsdVndRateView,
} from "@/lib/data-hub/data-hub-types";

// Nạp dữ liệu tab Agent Control (OGS-83 · Data Hub 07.3). Server-only; người gọi đã qua requireDataHubView (data-hub-access.ts)
// và mỗi loader tự kiểm lại requireSystemCeo (OGS-257 — chỉ CEO V6.3).
// Bot = AGENT_WHERE (cùng danh sách Users → Agent AI). Run log / trạng thái / nguồn đã đọc lấy từ dữ liệu OS có sẵn (AgentUsageRun,
// AgentStatus, AgentMemorySearchLog) — không sửa bộ chạy. Việc người xem không có quyền: chỉ hiện mã (như /agents/live).

const RUN_LIMIT = 30;
const MEMORY_LIMIT = 20;
const LOG_LIMIT = 50;
const APPROVAL_LIMIT = 30;

/** Bước dây chuyền = việc của bot đang chờ NGƯỜI duyệt / trả lời. */
export const WAITING_STATES: readonly string[] = [
  AI_STATES.NEEDS_CLARIFICATION,
  AI_STATES.SPEC_REVIEW,
  AI_STATES.DEV_BLOCKED,
  AI_STATES.CODE_REVIEW,
  AI_STATES.TESTING,
  AI_STATES.HUMAN_STEP,
  AI_STATES.NEEDS_HUMAN,
];

const PROFILE_COST_SELECT = {
  stopped: true,
  readOnly: true,
  picUserId: true,
  pauseReason: true,
  costCapPerTaskVnd: true,
  costCapMonthlyVnd: true,
  pic: { select: { id: true, name: true, role: true, username: true, accountStatus: true, _count: { select: { agentTokens: true } } } },
} as const;

/** OGS-206 — Agent owner hợp lệ: người thật (không phải bot / tài khoản hệ thống, không có token agent), tài khoản đang hoạt động. */
export function activeOwnerWhere() {
  return { ...humanUserWhere(), accountStatus: "ACTIVE" as const, agentTokens: { none: {} } };
}

type PicFacts = { role: string; username: string; accountStatus: string; _count: { agentTokens: number } } | null | undefined;
/** Cùng luật activeOwnerWhere, trên dữ liệu đã nạp. */
function ownerActive(pic: PicFacts): boolean {
  if (!pic) return false;
  return pic.role !== "SYSTEM" && !SYSTEM_USERNAMES.includes(pic.username) && pic.accountStatus === "ACTIVE" && pic._count.agentTokens === 0;
}

/** Tỷ giá USD→₫ trong cấu hình (null = chưa đặt). */
export async function loadUsdVndRate(): Promise<UsdVndRateView> {
  const row = await db.systemConfig.findUnique({ where: { key: USD_VND_RATE_KEY }, select: { value: true, updatedAt: true } });
  return { value: row && rateOf(row.value) !== null ? row.value : null, updatedAt: row?.updatedAt.toISOString() ?? null };
}

/** costUsd tháng hiện tại (giờ VN) theo bot. */
async function monthCostByBot(ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const { from, to } = vnMonthRange(vnMonthOf(new Date()));
  const rows = await db.agentUsageRun.groupBy({ by: ["userId"], where: { userId: { in: [...ids] }, createdAt: { gte: from, lt: to } }, _sum: { costUsd: true } });
  return new Map(rows.map((r) => [r.userId, Number(r._sum.costUsd ?? 0)]));
}

function costView(
  p: { pauseReason: string | null; costCapPerTaskVnd: number | null; costCapMonthlyVnd: number | null; stopped: boolean; pic: PicFacts } | null | undefined,
  monthUsd: number,
  rate: number | null,
): AgentCostView {
  return {
    capPerTaskVnd: p?.costCapPerTaskVnd ?? null,
    capMonthlyVnd: p?.costCapMonthlyVnd ?? null,
    monthCostUsd: monthUsd,
    monthCostVnd: usdToVnd(monthUsd, rate),
    // Dữ liệu trước OGS-206: đang dừng mà chưa có lý do = người bấm Dừng.
    pauseReason: p?.stopped ? (parsePauseReason(p.pauseReason) ?? "MANUAL") : null,
    ownerActive: ownerActive(p?.pic),
  };
}

/**
 * Số việc (work item + subtask) giao bot đang ở bước chờ người, theo bot — chỉ đếm (không lộ tên việc). Dùng chung với Tab 7 Quản trị bằng
 * AI của /ceo (OGS-344 — nơi gọi tự kiểm quyền CEO Radar).
 */
export async function waitingByBot(ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const [items, subs] = await Promise.all([
    db.workItem.groupBy({
      by: ["assigneeId"],
      where: { assigneeId: { in: [...ids] }, status: OPEN_STATUS, labels: { some: { name: { in: [...WAITING_STATES] } } } },
      _count: { _all: true },
    }),
    db.subtask.groupBy({
      by: ["assigneeId"],
      where: { assigneeId: { in: [...ids] }, status: OPEN_STATUS, aiState: { in: [...WAITING_STATES] } },
      _count: { _all: true },
    }),
  ]);
  for (const r of [...items, ...subs]) if (r.assigneeId) out.set(r.assigneeId, (out.get(r.assigneeId) ?? 0) + r._count._all);
  return out;
}

export async function loadAgentList(): Promise<AgentListRow[]> {
  await requireSystemCeo();
  const bots = await db.user.findMany({
    where: AGENT_WHERE,
    orderBy: [{ locked: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      username: true,
      avatarUrl: true,
      agentControlProfile: { select: { ...PROFILE_COST_SELECT, goal: true, dataAllowed: true, scope: true, schedule: true } },
    },
  });
  const ids = bots.map((b) => b.id);
  const [runs, statuses, monthCost, waiting, rate] = await Promise.all([
    ids.length ? db.agentUsageRun.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { createdAt: true } }) : Promise.resolve([]),
    ids.length ? db.agentStatus.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { updatedAt: true } }) : Promise.resolve([]),
    monthCostByBot(ids),
    waitingByBot(ids),
    loadUsdVndRate().then((r) => rateOf(r.value)),
  ]);
  const lastRun = new Map<string, number>();
  for (const r of runs) if (r._max.createdAt) lastRun.set(r.userId, r._max.createdAt.getTime());
  for (const s of statuses) {
    const t = s._max.updatedAt?.getTime();
    if (t && t > (lastRun.get(s.userId) ?? 0)) lastRun.set(s.userId, t);
  }
  return bots.map((b) => {
    const p = b.agentControlProfile;
    const flags = controlFlagsOf(p);
    const last = lastRun.get(b.id);
    return {
      id: b.id,
      name: b.name,
      username: b.username,
      avatarUrl: b.avatarUrl,
      stopped: flags.stopped,
      readOnly: flags.readOnly,
      pic: p?.pic ? { id: p.pic.id, name: p.pic.name } : null,
      lastRunAt: last ? new Date(last).toISOString() : null,
      goal: p?.goal ?? null,
      dataAllowed: p?.dataAllowed ?? null,
      scope: p?.scope ?? null,
      schedule: p?.schedule ?? null,
      waitingApprovals: waiting.get(b.id) ?? 0,
      cost: costView(p, monthCost.get(b.id) ?? 0, rate),
    };
  });
}

const RECENT_RUN_LIMIT = 10;

/** OGS-206 — 4 thẻ số + Nhật ký chạy gần nhất của tab Điều khiển Agent (mọi bot trong Users → Agent AI). */
export async function loadAgentOverview(session: AuthzSession, rows: readonly AgentListRow[]): Promise<AgentOverviewView> {
  await requireSystemCeo();
  const ids = rows.map((r) => r.id);
  const now = new Date();
  const today = vnDayRange(now);
  const since7d = new Date(now.getTime() - 7 * 86_400_000);
  const [runsToday, errors7d, recent, rate] = await Promise.all([
    ids.length ? db.agentUsageRun.count({ where: { userId: { in: ids }, createdAt: { gte: today.from, lt: today.to } } }) : Promise.resolve(0),
    ids.length ? db.agentUsageRun.count({ where: { userId: { in: ids }, ok: false, createdAt: { gte: since7d } } }) : Promise.resolve(0),
    ids.length
      ? db.agentUsageRun.findMany({
          where: { userId: { in: ids } },
          orderBy: { createdAt: "desc" },
          take: RECENT_RUN_LIMIT,
          select: { id: true, createdAt: true, agentName: true, taskCode: true, ok: true, error: true, user: { select: { name: true } } },
        })
      : Promise.resolve([]),
    loadUsdVndRate(),
  ]);
  const resolved = await resolveCodes(session, [...new Set(recent.flatMap((r) => (r.taskCode ? [r.taskCode] : [])))]);
  return {
    enabled: rows.filter((r) => !r.stopped).length,
    total: rows.length,
    runsToday,
    approvalsWaiting: rows.reduce((n, r) => n + r.waitingApprovals, 0),
    errors7d,
    recentRuns: recent.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      agentName: r.agentName,
      botName: r.user.name,
      ok: r.ok,
      error: r.error,
      task: taskRef(r.taskCode, resolved),
    })),
    rate,
  };
}

/** OGS-206 — Nhật ký chi phí: lượt chạy của bot trong tháng (giờ VN), mới nhất trước, 50 dòng / trang. Lượt thiếu costUsd = 0 + ghi chú. */
export async function loadAgentCostLog(session: AuthzSession, botId: string, month: string, page: number): Promise<AgentCostLogView> {
  await requireSystemCeo();
  const { from, to } = vnMonthRange(month);
  const where = { userId: botId, createdAt: { gte: from, lt: to } };
  const [total, rows, rateView] = await Promise.all([
    db.agentUsageRun.count({ where }),
    db.agentUsageRun.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * COST_LOG_PAGE_SIZE,
      take: COST_LOG_PAGE_SIZE,
      select: { id: true, createdAt: true, taskCode: true, costUsd: true },
    }),
    loadUsdVndRate(),
  ]);
  const rate = rateOf(rateView.value);
  const resolved = await resolveCodes(session, [...new Set(rows.flatMap((r) => (r.taskCode ? [r.taskCode] : [])))]);
  return {
    month,
    page,
    pageSize: COST_LOG_PAGE_SIZE,
    total,
    rate,
    rows: rows.map((r) => {
      const usd = r.costUsd === null ? 0 : Number(r.costUsd);
      return { id: r.id, at: r.createdAt.toISOString(), task: taskRef(r.taskCode, resolved), costUsd: usd, costVnd: usdToVnd(usd, rate), missingCost: r.costUsd === null };
    }),
  };
}

/** Người chọn làm Agent owner (người thật, tài khoản đang hoạt động — OGS-206). */
export async function loadPicOptions(): Promise<PersonRef[]> {
  await requireSystemCeo();
  return await db.user.findMany({ where: activeOwnerWhere(), orderBy: { name: "asc" }, select: { id: true, name: true } });
}

function taskRef(code: string | null, readable: Map<string, { title: string | null; href: string | null }>): TaskRefView | null {
  if (!code) return null;
  const hit = readable.get(code);
  return { code, title: hit?.title ?? null, href: hit?.href ?? null };
}

export async function loadAgentDetail(session: AuthzSession, viewer: DataHubViewer, botId: string): Promise<AgentDetailView | null> {
  await requireSystemCeo();
  const bot = await db.user.findFirst({
    where: { AND: [{ id: botId }, AGENT_WHERE] },
    select: {
      id: true,
      name: true,
      username: true,
      avatarUrl: true,
      locked: true,
      agentControlProfile: {
        select: {
          goal: true,
          scope: true,
          dataAllowed: true,
          approvalNeeded: true,
          schedule: true,
          stopCondition: true,
          updatedAt: true,
          updatedBy: { select: { name: true } },
          ...PROFILE_COST_SELECT,
        },
      },
    },
  });
  if (!bot) return null;
  const readable = readableWorkItemWhere(session);
  const [monthCost, rate] = await Promise.all([monthCostByBot([bot.id]), loadUsdVndRate().then((r) => rateOf(r.value))]);
  const [runs, statuses, searches, logs, items, subs, pendingQuestions] = await Promise.all([
    db.agentUsageRun.findMany({
      where: { userId: bot.id },
      orderBy: { createdAt: "desc" },
      take: RUN_LIMIT,
      select: { id: true, createdAt: true, agentName: true, role: true, taskCode: true, step: true, ok: true, error: true, durationMs: true },
    }),
    db.agentStatus.findMany({
      where: { userId: bot.id },
      orderBy: { agentName: "asc" },
      select: { agentName: true, state: true, label: true, taskCode: true, updatedAt: true },
    }),
    db.agentMemorySearchLog.findMany({
      where: { userId: bot.id },
      orderBy: { createdAt: "desc" },
      take: MEMORY_LIMIT,
      select: { id: true, createdAt: true, query: true, taskKey: true, resultIds: true, usedIds: true },
    }),
    db.agentControlLog.findMany({
      where: { botUserId: bot.id },
      orderBy: { createdAt: "desc" },
      take: LOG_LIMIT,
      select: { id: true, createdAt: true, action: true, reason: true, detail: true, actor: { select: { name: true } } },
    }),
    // Trạng thái duyệt: việc giao bot đang ở bước chờ người.
    db.workItem.findMany({
      where: { AND: [readable, { assigneeId: bot.id, status: OPEN_STATUS, labels: { some: { name: { in: [...WAITING_STATES] } } } }] },
      orderBy: { updatedAt: "desc" },
      take: APPROVAL_LIMIT,
      select: { updatedAt: true, taskNumber: true, space: { select: { key: true } }, labels: { where: { name: { in: [...WAITING_STATES] } }, select: { name: true } } },
    }),
    db.subtask.findMany({
      where: { workItem: readable, assigneeId: bot.id, status: OPEN_STATUS, aiState: { in: [...WAITING_STATES] } },
      orderBy: { updatedAt: "desc" },
      take: APPROVAL_LIMIT,
      select: { updatedAt: true, taskNumber: true, aiState: true, workItem: { select: { space: { select: { key: true } } } } },
    }),
    // Câu hỏi bot đặt (nút trả lời) chưa ai trả lời, trên việc người xem đọc được.
    db.agentQuestion.count({
      where: { answeredAt: null, comment: { authorId: bot.id, OR: [{ workItem: readable }, { subtask: { workItem: readable } }] } },
    }),
  ]);

  const approvalsRaw: { code: string; state: string; updatedAt: Date }[] = [];
  for (const i of items) {
    if (i.taskNumber === null || !i.space) continue;
    approvalsRaw.push({ code: `${i.space.key}-${i.taskNumber}`, state: i.labels[0]?.name ?? "", updatedAt: i.updatedAt });
  }
  for (const s of subs) {
    if (s.taskNumber === null || !s.workItem.space || !s.aiState) continue;
    approvalsRaw.push({ code: `${s.workItem.space.key}-${s.taskNumber}`, state: s.aiState, updatedAt: s.updatedAt });
  }
  approvalsRaw.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  const codes = new Set<string>();
  for (const r of runs) if (r.taskCode) codes.add(r.taskCode);
  for (const s of statuses) if (s.taskCode) codes.add(s.taskCode);
  for (const m of searches) if (m.taskKey) codes.add(m.taskKey);
  for (const a of approvalsRaw) codes.add(a.code);
  const resolved = await resolveCodes(session, [...codes]);

  // Nguồn đã đọc: mã việc của lượt chạy + lần tìm bộ nhớ, mới nhất trước, không trùng.
  const sourceCodes: string[] = [];
  const seen = new Set<string>();
  const ordered = [
    ...runs.map((r) => ({ code: r.taskCode, at: r.createdAt.getTime() })),
    ...searches.map((m) => ({ code: m.taskKey, at: m.createdAt.getTime() })),
  ].sort((a, b) => b.at - a.at);
  for (const o of ordered) {
    if (!o.code || seen.has(o.code)) continue;
    seen.add(o.code);
    sourceCodes.push(o.code);
  }

  const flags = controlFlagsOf(bot.agentControlProfile);
  const p = bot.agentControlProfile;
  const now = new Date();
  return {
    bot: { id: bot.id, name: bot.name, username: bot.username, avatarUrl: bot.avatarUrl, locked: bot.locked },
    stopped: flags.stopped,
    readOnly: flags.readOnly,
    profile: p
      ? {
          goal: p.goal,
          scope: p.scope,
          dataAllowed: p.dataAllowed,
          approvalNeeded: p.approvalNeeded,
          picUserId: p.picUserId,
          schedule: p.schedule,
          stopCondition: p.stopCondition,
          updatedAt: p.updatedAt.toISOString(),
          updatedBy: p.updatedBy?.name ?? null,
        }
      : null,
    runs: runs.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      agentName: r.agentName,
      role: r.role,
      task: taskRef(r.taskCode, resolved),
      step: r.step,
      ok: r.ok,
      error: r.error,
      durationMs: r.durationMs,
    })),
    live: statuses.map((s) => ({
      agentName: s.agentName,
      state: laneState(s, now) as LiveStateKey,
      label: s.label,
      task: taskRef(s.taskCode, resolved),
      updatedAt: s.updatedAt.toISOString(),
    })),
    sourceTasks: sourceCodes.map((c) => taskRef(c, resolved)!),
    memorySearches: searches.map((m) => ({
      id: m.id,
      at: m.createdAt.toISOString(),
      // Từ khoá tìm có thể chứa nội dung việc ở space khác → chỉ người sửa được Agent Control (CEO / Admin) thấy.
      query: viewer.canManageAgents ? m.query : null,
      task: taskRef(m.taskKey, resolved),
      results: m.resultIds.length,
      used: m.usedIds.length,
    })),
    approvals: approvalsRaw.slice(0, APPROVAL_LIMIT).map(
      (a): ApprovalView => ({ task: taskRef(a.code, resolved)!, state: a.state, updatedAt: a.updatedAt.toISOString() }),
    ),
    pendingQuestions,
    logs: logs.flatMap((l) =>
      isControlAction(l.action)
        ? [{ id: l.id, at: l.createdAt.toISOString(), action: l.action, actor: l.actor?.name ?? null, reason: l.reason, detail: l.detail }]
        : [],
    ),
    cost: costView(p, monthCost.get(bot.id) ?? 0, rate),
    ownerName: p?.pic?.name ?? null,
  };
}
