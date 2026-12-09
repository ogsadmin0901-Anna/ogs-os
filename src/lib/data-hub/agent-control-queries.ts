import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { readableWorkItemWhere } from "@/lib/authz";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { resolveCodes } from "@/lib/agent/live-board";
import { laneState } from "@/lib/agent/live-model";
import { AI_STATES } from "@/lib/agent/pipeline";
import { controlFlagsOf, isControlAction } from "@/lib/agent/control-model";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { humanUserWhere } from "@/lib/system-users";
import type { DataHubViewer } from "@/lib/data-hub/data-hub-access";
import type {
  AgentDetailView,
  AgentListRow,
  ApprovalView,
  LiveStateKey,
  PersonRef,
  TaskRefView,
} from "@/lib/data-hub/data-hub-types";

// Nạp dữ liệu tab Agent Control (OGS-83 · Data Hub 07.3). Server-only; người gọi đã qua requireDataHubView (data-hub-access.ts).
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

export async function loadAgentList(): Promise<AgentListRow[]> {
  const bots = await db.user.findMany({
    where: AGENT_WHERE,
    orderBy: [{ locked: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      username: true,
      avatarUrl: true,
      agentControlProfile: { select: { stopped: true, readOnly: true, pic: { select: { id: true, name: true } } } },
    },
  });
  const ids = bots.map((b) => b.id);
  const [runs, statuses] = ids.length
    ? await Promise.all([
        db.agentUsageRun.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { createdAt: true } }),
        db.agentStatus.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { updatedAt: true } }),
      ])
    : [[], []];
  const lastRun = new Map<string, number>();
  for (const r of runs) if (r._max.createdAt) lastRun.set(r.userId, r._max.createdAt.getTime());
  for (const s of statuses) {
    const t = s._max.updatedAt?.getTime();
    if (t && t > (lastRun.get(s.userId) ?? 0)) lastRun.set(s.userId, t);
  }
  return bots.map((b) => {
    const flags = controlFlagsOf(b.agentControlProfile);
    const last = lastRun.get(b.id);
    return {
      id: b.id,
      name: b.name,
      username: b.username,
      avatarUrl: b.avatarUrl,
      stopped: flags.stopped,
      readOnly: flags.readOnly,
      pic: b.agentControlProfile?.pic ?? null,
      lastRunAt: last ? new Date(last).toISOString() : null,
    };
  });
}

/** Người chọn làm PIC (người thật, chưa khoá). */
export async function loadPicOptions(): Promise<PersonRef[]> {
  return db.user.findMany({ where: { ...humanUserWhere(), locked: false }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

function taskRef(code: string | null, readable: Map<string, { title: string | null; href: string | null }>): TaskRefView | null {
  if (!code) return null;
  const hit = readable.get(code);
  return { code, title: hit?.title ?? null, href: hit?.href ?? null };
}

export async function loadAgentDetail(session: AuthzSession, viewer: DataHubViewer, botId: string): Promise<AgentDetailView | null> {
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
          picUserId: true,
          schedule: true,
          stopCondition: true,
          stopped: true,
          readOnly: true,
          updatedAt: true,
          updatedBy: { select: { name: true } },
        },
      },
    },
  });
  if (!bot) return null;
  const readable = readableWorkItemWhere(session);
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
  };
}
