import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { htmlToText } from "@/lib/agent/markdown";
import { toRunConfig } from "@/lib/agent/model-label";
import { taskUrl } from "@/lib/agent/message-format";
import { AI_LABEL_PREFIX, AI_STATE_LIST, AI_STATES, currentAiState, isAiState, parseTaskCode, type AiState } from "@/lib/agent/pipeline";
import {
  CHECKER_QUEUE_STATE,
  columnOf,
  ETA_WINDOW_MS,
  estimateStep,
  isCheckerRole,
  isStuck,
  laneState,
  parseOutcome,
  PIPELINE_COLUMNS,
  plainOf,
  directReplyWait,
  queuePlaceOf,
  RETURN_PREFIXES,
  skippedStages,
  stateSince,
  STATE_PLAIN,
  vnTodayStart,
  type UsageSample,
} from "@/lib/agent/live-model";
import { lastDevComment } from "@/lib/agent/pipeline-chip";
import type {
  AgentOutcomeView,
  BotQueue,
  LiveBoardData,
  LiveLane,
  LiveTask,
  PipelineCard,
  PipelineColumnView,
  QueueItem,
} from "@/lib/agent/live-types";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Nạp dữ liệu màn "Agent đang làm gì" (/agents/live — docs/superpowers/specs/2026-11-17-agent-live-board-design.md). Làn agent: ai
// đăng nhập cũng thấy. Việc (luồng việc, hàng việc, số hôm nay, tiêu đề việc đang làm): CHỈ việc người xem đọc được
// (readableWorkItemWhere — space mình là thành viên; subtask theo việc cha). Luật hiển thị thuần: live-model.ts.

/** Trần số việc đọc mỗi lượt (5 giây / lần) — dây chuyền thật vài chục việc. */
const ITEM_LIMIT = 400;
const RECENT_LIMIT = 10;
const RECENT_SCAN = 80;

const liveToken = { revokedAt: null };
const OPEN_AI_STATES = AI_STATE_LIST.filter((s) => s !== AI_STATES.DONE);

const personSelect = { id: true, name: true, avatarUrl: true } as const;
const aiActivity = { where: { field: "aiState" }, orderBy: { createdAt: "desc" }, take: 1, select: { newValue: true, createdAt: true } } as const;

interface BotRow {
  id: string;
  name: string;
  avatarUrl: string | null;
  roles: string[];
}

/** 1 việc (work item hoặc subtask) đã quy về dạng chung. */
interface FlatItem {
  key: string;
  code: string;
  title: string;
  href: string | null;
  aiState: AiState | null;
  since: Date;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  manager: string | null;
  isSubtask: boolean;
  /** Bước đã chọn "Bỏ qua" (UI/UX / Tester) — thanh bước. */
  skipped: number[];
}

const codeOf = (key: string | null | undefined, n: number | null | undefined) => (key && n != null ? `${key}-${n}` : null);

async function loadBots() {
  return db.user.findMany({
    where: { AND: [AGENT_WHERE, { locked: false, agentTokens: { some: liveToken } }] },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      avatarUrl: true,
      agentRoleProfiles: { orderBy: { reportedAt: "desc" }, select: { agentName: true, role: true, model: true, effort: true, limits: true, reportedAt: true } },
      agentStatuses: { orderBy: { agentName: "asc" } },
    },
  });
}

const workItemSelect = {
  id: true,
  title: true,
  taskNumber: true,
  updatedAt: true,
  space: { select: { id: true, key: true } },
  assignee: { select: personSelect },
  manager: { select: { name: true } },
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
  runUiux: true,
  runTester: true,
  activities: aiActivity,
} satisfies Prisma.WorkItemSelect;

const subtaskSelect = {
  id: true,
  title: true,
  taskNumber: true,
  aiState: true,
  updatedAt: true,
  assignee: { select: personSelect },
  manager: { select: { name: true } },
  workItem: { select: { id: true, space: { select: { id: true, key: true } }, manager: { select: { name: true } } } },
  runUiux: true,
  runTester: true,
  activities: aiActivity,
} satisfies Prisma.SubtaskSelect;

type WorkItemRow = Prisma.WorkItemGetPayload<{ select: typeof workItemSelect }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof subtaskSelect }>;

function flatWorkItem(r: WorkItemRow): FlatItem | null {
  const code = codeOf(r.space?.key, r.taskNumber);
  if (!code || !r.space) return null;
  const aiState = currentAiState(r.labels.map((l) => l.name));
  return {
    key: `w:${r.id}`,
    code,
    title: r.title,
    href: taskUrl(null, r.space.id, r.id),
    aiState,
    since: aiState ? stateSince(r.activities, aiState, r.updatedAt) : r.updatedAt,
    assignee: r.assignee,
    manager: r.manager?.name ?? null,
    isSubtask: false,
    skipped: skippedStages(r),
  };
}

function flatSubtask(r: SubtaskRow): FlatItem | null {
  const space = r.workItem.space;
  const code = codeOf(space?.key, r.taskNumber);
  if (!code || !space) return null;
  const aiState = r.aiState && isAiState(r.aiState) ? r.aiState : null;
  return {
    key: `s:${r.id}`,
    code,
    title: r.title,
    href: taskUrl(null, space.id, r.workItem.id),
    aiState,
    since: aiState ? stateSince(r.activities, aiState, r.updatedAt) : r.updatedAt,
    assignee: r.assignee,
    manager: r.manager?.name ?? r.workItem.manager?.name ?? null,
    isSubtask: true,
    skipped: skippedStages(r),
  };
}

const flatAll = (items: WorkItemRow[], subs: SubtaskRow[]): FlatItem[] =>
  [...items.map(flatWorkItem), ...subs.map(flatSubtask)].filter((x): x is FlatItem => x !== null);

/** Việc đang trong dây chuyền (mọi bước trừ Xong) + việc Xong hôm nay — người xem đọc được. */
async function loadPipelineItems(session: AuthzSession, todayStart: Date): Promise<FlatItem[]> {
  const readable = readableWorkItemWhere(session);
  const [items, subs] = await Promise.all([
    db.workItem.findMany({
      where: {
        AND: [
          readable,
          {
            OR: [
              { labels: { some: { name: { in: OPEN_AI_STATES } } } },
              { labels: { some: { name: AI_STATES.DONE } }, updatedAt: { gte: todayStart } },
            ],
          },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: workItemSelect,
    }),
    db.subtask.findMany({
      where: {
        workItem: readable,
        OR: [{ aiState: { in: OPEN_AI_STATES } }, { aiState: AI_STATES.DONE, updatedAt: { gte: todayStart } }],
      },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: subtaskSelect,
    }),
  ]);
  return flatAll(items, subs);
}

/** Việc giao cho các bot, chưa DONE — người xem đọc được. */
async function loadAssignedItems(session: AuthzSession, botIds: string[]): Promise<FlatItem[]> {
  if (botIds.length === 0) return [];
  const readable = readableWorkItemWhere(session);
  const [items, subs] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [readable, { assigneeId: { in: botIds }, status: OPEN_STATUS }] },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: workItemSelect,
    }),
    db.subtask.findMany({
      where: { workItem: readable, assigneeId: { in: botIds }, status: OPEN_STATUS },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: subtaskSelect,
    }),
  ]);
  return flatAll(items, subs);
}

/** Mã việc (cả mã subtask) → việc người xem đọc được. Mã không tra được thì không có trong map. Dùng lại ở Data Hub → Agent Control (OGS-83). */
export async function resolveCodes(session: AuthzSession, codes: readonly string[]): Promise<Map<string, LiveTask>> {
  const parsed = [...new Set(codes)].map(parseTaskCode).filter((p): p is { key: string; number: number } => p !== null);
  const out = new Map<string, LiveTask>();
  if (parsed.length === 0) return out;
  const readable = readableWorkItemWhere(session);
  const refs = parsed.map((p) => ({ taskNumber: p.number, space: { key: p.key } }));
  const [items, subs] = await Promise.all([
    db.workItem.findMany({ where: { AND: [readable, { OR: refs }] }, select: workItemSelect }),
    db.subtask.findMany({
      where: { OR: parsed.map((p) => ({ taskNumber: p.number, workItem: { AND: [readable, { space: { key: p.key } }] } })) },
      select: subtaskSelect,
    }),
  ]);
  for (const f of flatAll(items, subs)) {
    if (!out.has(f.code)) out.set(f.code, { code: f.code, title: f.title, href: f.href, aiState: f.aiState, skipped: f.skipped });
  }
  return out;
}

function toQueueItem(f: FlatItem, devNotes: DevNotes, place?: { reason?: string; tone?: QueueItem["tone"] }): QueueItem {
  return {
    key: f.key,
    code: f.code,
    title: f.title,
    href: f.href,
    aiState: f.aiState,
    plain: f.aiState ? plainOf(f.aiState, devNotes.get(f.key)) : "Chưa bắt đầu",
    ...(place?.reason && { reason: place.reason, tone: place.tone }),
  };
}

/**
 * Hàng việc 1 bot: việc được giao (theo queuePlaceOf) + vai kiểm nhận thêm hàng chung đúng bước của vai (không cần được giao) + việc
 * bản chạy đang báo working mà chưa nằm trong Đang làm.
 */
/** Bình luận gần nhất của các việc giao thẳng chưa có trạng thái AI (key FlatItem → mới nhất trước) — để biết bot đã trả lời chưa. */
async function loadDirectReplies(items: readonly FlatItem[]): Promise<Map<string, { byAssignee: boolean; isBot: boolean; text: string }[]>> {
  const open = items.filter((f) => f.aiState === null && f.assignee);
  const out = new Map<string, { byAssignee: boolean; isBot: boolean; text: string }[]>();
  if (open.length === 0) return out;
  const wIds = open.filter((f) => !f.isSubtask).map((f) => f.key.slice(2));
  const sIds = open.filter((f) => f.isSubtask).map((f) => f.key.slice(2));
  const rows = await db.comment.findMany({
    where: { OR: [{ workItemId: { in: wIds }, subtaskId: null }, { subtaskId: { in: sIds } }] },
    orderBy: { createdAt: "desc" },
    take: 600,
    select: { content: true, authorId: true, workItemId: true, subtaskId: true, author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  });
  const assigneeOf = new Map(open.map((f) => [f.key, f.assignee!.id]));
  for (const r of rows) {
    const key = r.subtaskId ? `s:${r.subtaskId}` : `w:${r.workItemId}`;
    const list = out.get(key) ?? [];
    if (list.length >= 8) continue;
    list.push({ byAssignee: r.authorId === assigneeOf.get(key), isBot: r.author.agentTokens.length > 0, text: htmlToText(r.content) });
    out.set(key, list);
  }
  return out;
}

/** Key FlatItem → bình luận DEV-AI mới nhất có nghĩa (lastDevComment) — chỉ việc đang code; để nhận ra ca gộp hỏng (plainOf). */
type DevNotes = ReadonlyMap<string, string>;
const DEV_NOTE_SCAN = 300;

/** Bình luận DEV-AI mới nhất của các việc đang code (ai:dang-code) — thẻ việc gộp hỏng ghi "Đang giải xung đột khi gộp". */
async function loadDevNotes(items: readonly FlatItem[]): Promise<DevNotes> {
  const coding = [...new Map(items.filter((f) => f.aiState === AI_STATES.CODING).map((f) => [f.key, f])).values()];
  const out = new Map<string, string>();
  if (coding.length === 0) return out;
  const wIds = coding.filter((f) => !f.isSubtask).map((f) => f.key.slice(2));
  const sIds = coding.filter((f) => f.isSubtask).map((f) => f.key.slice(2));
  const rows = await db.comment.findMany({
    where: {
      OR: [{ workItemId: { in: wIds }, subtaskId: null }, { subtaskId: { in: sIds } }],
      content: { contains: "DEV-AI" },
      author: { agentTokens: { some: {} } },
    },
    orderBy: { createdAt: "desc" },
    take: DEV_NOTE_SCAN,
    select: { content: true, createdAt: true, workItemId: true, subtaskId: true },
  });
  const byKey = new Map<string, { text: string; authorIsBot: boolean; createdAt: Date }[]>();
  for (const r of rows) {
    const key = r.subtaskId ? `s:${r.subtaskId}` : `w:${r.workItemId}`;
    byKey.set(key, [...(byKey.get(key) ?? []), { text: htmlToText(r.content), authorIsBot: true, createdAt: r.createdAt }]);
  }
  for (const [key, list] of byKey) {
    const last = lastDevComment(list);
    if (last) out.set(key, last);
  }
  return out;
}

function buildQueue(bot: BotRow, assigned: FlatItem[], pipeline: FlatItem[], working: LiveTask[], replies: Map<string, { byAssignee: boolean; isBot: boolean; text: string }[]> = new Map(), devNotes: DevNotes = new Map()): BotQueue {
  const q: BotQueue = { doing: [], todo: [], waiting: [], needsHuman: 0 };
  const seen = new Set<string>();
  const workingCodes = new Set(working.map((t) => t.code));
  for (const f of assigned) {
    if (f.assignee?.id !== bot.id) continue;
    const place = (f.aiState === null ? directReplyWait(replies.get(f.key) ?? []) : null) ?? queuePlaceOf(f.aiState);
    if (!place) continue;
    seen.add(f.key);
    // Bản chạy đang báo làm việc này → Đang làm, dù nhãn còn ở bước chờ nhận.
    const group = workingCodes.has(f.code) && place.group === "todo" ? "doing" : place.group;
    q[group].push(toQueueItem(f, devNotes, place));
    if (f.aiState === AI_STATES.NEEDS_HUMAN) q.needsHuman += 1;
  }
  const checkerStates = bot.roles.filter(isCheckerRole).map((r) => CHECKER_QUEUE_STATE[r]);
  for (const f of pipeline) {
    if (seen.has(f.key) || !f.aiState || !checkerStates.includes(f.aiState as (typeof checkerStates)[number])) continue;
    seen.add(f.key);
    (workingCodes.has(f.code) ? q.doing : q.todo).push(toQueueItem(f, devNotes));
  }
  for (const t of working) {
    if (q.doing.some((d) => d.code === t.code)) continue;
    // Bản chạy đang báo làm việc này → chuyển sang Đang làm (giữ chip lý do nếu đang ở bước chờ, vd Cần người).
    const moved = [...q.todo, ...q.waiting].find((d) => d.code === t.code);
    q.todo = q.todo.filter((d) => d.code !== t.code);
    q.waiting = q.waiting.filter((d) => d.code !== t.code);
    q.doing.push(
      moved ?? { key: `t:${t.code}`, code: t.code, title: t.title ?? "Việc ở space bạn không xem được", href: t.href, aiState: t.aiState, plain: t.aiState ? STATE_PLAIN[t.aiState] : "Đang làm" },
    );
  }
  return q;
}

function buildColumns(pipeline: FlatItem[], botIds: Set<string>, now: Date, devNotes: DevNotes = new Map()): PipelineColumnView[] {
  const cards = new Map<string, PipelineCard[]>();
  for (const f of pipeline) {
    if (!f.aiState) continue;
    const column = columnOf(f.aiState);
    const card: PipelineCard = {
      key: f.key,
      code: f.code,
      title: f.title,
      href: f.href,
      aiState: f.aiState,
      plain: plainOf(f.aiState, devNotes.get(f.key)),
      assignee: f.assignee ? { name: f.assignee.name, avatarUrl: f.assignee.avatarUrl, isBot: botIds.has(f.assignee.id) } : null,
      manager: f.manager,
      since: f.since.toISOString(),
      stuck: isStuck(f.since, column, now),
      isSubtask: f.isSubtask,
    };
    cards.set(column, [...(cards.get(column) ?? []), card]);
  }
  // Ở lâu nhất lên trên (việc dễ kẹt nhất ai cũng thấy); cột Xong: mới xong lên trên.
  return PIPELINE_COLUMNS.map((c) => ({
    key: c.key,
    title: c.title,
    cards: (cards.get(c.key) ?? []).sort((a, b) => (c.key === "done" ? b.since.localeCompare(a.since) : a.since.localeCompare(b.since))),
  }));
}

async function countReturnsToday(session: AuthzSession, todayStart: Date): Promise<number> {
  const readable = readableWorkItemWhere(session);
  return db.comment.count({
    where: {
      createdAt: { gte: todayStart },
      OR: [
        ...RETURN_PREFIXES.map((p) => ({ content: { contains: p } })),
        // Bước agent tự thêm: "🤖 UIUX-AI · “Tên bước” · TRẢ VỀ · KEY-12".
        { AND: [{ content: { contains: "🤖" } }, { content: { contains: "” · TRẢ VỀ" } }] },
      ],
      AND: [{ OR: [{ workItem: readable }, { subtask: { workItem: readable } }] }],
    },
  });
}

type BotWithStatus = Awaited<ReturnType<typeof loadBots>>[number];

/** Lượt chạy thành công trong 14 ngày của các bước đang chạy — mẫu để ước lượng thời gian bước (estimateStep). */
async function loadUsageSamples(steps: string[], now: Date): Promise<UsageSample[]> {
  if (steps.length === 0) return [];
  return db.agentUsageRun.findMany({
    where: { ok: true, step: { in: steps }, createdAt: { gte: new Date(now.getTime() - ETA_WINDOW_MS) } },
    select: { agentName: true, role: true, step: true, durationMs: true, ok: true, createdAt: true },
  });
}

/** Bước máy đang chạy của các bản chạy đang làm (agent_status.step) — chỉ những bản chạy còn báo (chưa mất kết nối). */
function runningSteps(bots: BotWithStatus[], now: Date): string[] {
  const steps = bots.flatMap((b) => b.agentStatuses.filter((s) => s.step && laneState(s, now) === "working").map((s) => s.step as string));
  return [...new Set(steps)];
}

function buildLanes(bots: BotWithStatus[], tasks: Map<string, LiveTask>, runs: UsageSample[], now: Date): LiveLane[] {
  return bots.flatMap((bot) => {
    const roleOf = (agentName: string) => bot.agentRoleProfiles.find((p) => p.agentName === agentName)?.role ?? bot.agentRoleProfiles[0]?.role ?? null;
    // Bản chạy: các dòng agent_status; chưa báo lần nào thì lấy theo hồ sơ vai; không có gì → 1 làn theo bot.
    const names = bot.agentStatuses.length
      ? bot.agentStatuses.map((s) => s.agentName)
      : [...new Set(bot.agentRoleProfiles.map((p) => p.agentName))];
    const base = { botId: bot.id, botName: bot.name, avatarUrl: bot.avatarUrl, multiInstance: names.length > 1 };
    if (names.length === 0) {
      return [
        { ...base, id: bot.id, agentName: null, role: null, config: null, state: "unknown", label: null, detail: null, since: null, until: null, updatedAt: null, task: null, eta: null } satisfies LiveLane,
      ];
    }
    return names.map((agentName): LiveLane => {
      const row = bot.agentStatuses.find((s) => s.agentName === agentName) ?? null;
      const code = row?.taskCode ?? null;
      const role = roleOf(agentName);
      // Model · mức suy nghĩ · trần lượt của ĐÚNG bản chạy này (hồ sơ vai cùng agentName); chưa báo hồ sơ → null.
      const profile = bot.agentRoleProfiles.find((p) => p.agentName === agentName);
      const state = laneState(row, now);
      // Chỉ ước lượng bước đang chạy (không phải cả việc).
      const eta = state === "working" && row?.step ? estimateStep(runs, { agentName, role, step: row.step }, now) : null;
      return {
        ...base,
        id: `${bot.id}/${agentName}`,
        agentName,
        role,
        config: profile ? toRunConfig(profile) : null,
        state,
        label: row?.label ?? null,
        // Chi tiết có thể chứa lý do lỗi / nội dung việc → chỉ hiện khi người xem đọc được việc đang báo (hoặc lane không gắn việc).
        detail: code && !tasks.has(code) ? null : (row?.detail ?? null),
        since: row?.since.toISOString() ?? null,
        until: row?.until?.toISOString() ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        task: code ? (tasks.get(code) ?? { code, title: null, href: null, aiState: null }) : null,
        eta,
      };
    });
  });
}

/** Thứ tự dòng: có chuyện (lỗi / mất kết nối / chờ máy) → đang làm → tạm nghỉ → rảnh → chưa báo; cùng nhóm theo tên bot, tên bản chạy. */
const LANE_ORDER: Record<LiveLane["state"], number> = { error: 0, offline: 1, waiting: 2, working: 3, paused: 4, idle: 5, unknown: 6 };

function sortLanes(lanes: LiveLane[]): LiveLane[] {
  return [...lanes].sort(
    (a, b) =>
      LANE_ORDER[a.state] - LANE_ORDER[b.state] ||
      a.botName.localeCompare(b.botName, "vi") ||
      (a.agentName ?? "").localeCompare(b.agentName ?? "", "vi", { numeric: true }),
  );
}

export async function loadLiveBoard(session: AuthzSession): Promise<LiveBoardData> {
  const now = new Date();
  const todayStart = vnTodayStart(now);
  const bots = await loadBots();
  const botIds = bots.map((b) => b.id);
  const codes = bots.flatMap((b) => b.agentStatuses.map((s) => s.taskCode).filter((c): c is string => !!c));
  const [pipeline, assigned, tasks, returns, runs] = await Promise.all([
    loadPipelineItems(session, todayStart),
    loadAssignedItems(session, botIds),
    resolveCodes(session, codes),
    countReturnsToday(session, todayStart),
    loadUsageSamples(runningSteps(bots, now), now),
  ]);

  const [replies, devNotes] = await Promise.all([loadDirectReplies(assigned), loadDevNotes([...pipeline, ...assigned])]);
  const lanes = sortLanes(buildLanes(bots, tasks, runs, now));
  const queues: Record<string, BotQueue> = {};
  for (const bot of bots) {
    const working = lanes.filter((l) => l.botId === bot.id && l.state === "working" && l.task).map((l) => l.task as LiveTask);
    const roles = [...new Set(bot.agentRoleProfiles.map((p) => p.role))];
    queues[bot.id] = buildQueue({ id: bot.id, name: bot.name, avatarUrl: bot.avatarUrl, roles }, assigned, pipeline, working, replies, devNotes);
  }
  const columns = buildColumns(pipeline, new Set(botIds), now, devNotes);
  const count = (key: string) => columns.find((c) => c.key === key)?.cards.length ?? 0;
  return {
    now: now.toISOString(),
    lanes,
    queues,
    columns,
    today: {
      done: count("done"),
      returns,
      needsHuman: count("needs-human"),
      waitingApproval: count("approve"),
      working: lanes.filter((l) => l.state === "working").length,
      total: lanes.length,
    },
  };
}

/** 10 kết quả gần nhất của bot (bình luận "🤖 … · HOÀN THÀNH / ĐẠT / TRẢ VỀ / CẦN NGƯỜI / LỖI …") trên việc người xem đọc được. */
export async function loadAgentRecent(session: AuthzSession, botId: string): Promise<AgentOutcomeView[]> {
  const readable = readableWorkItemWhere(session);
  const rows = await db.comment.findMany({
    where: { authorId: botId, content: { contains: "🤖" }, OR: [{ workItem: readable }, { subtask: { workItem: readable } }] },
    orderBy: { createdAt: "desc" },
    take: RECENT_SCAN,
    select: {
      id: true,
      content: true,
      createdAt: true,
      workItem: { select: { id: true, title: true, taskNumber: true, space: { select: { id: true, key: true } } } },
      subtask: { select: { title: true, taskNumber: true, workItem: { select: { id: true, space: { select: { id: true, key: true } } } } } },
    },
  });
  const out: AgentOutcomeView[] = [];
  for (const r of rows) {
    const outcome = parseOutcome(htmlToText(r.content));
    if (!outcome) continue;
    const parent = r.subtask?.workItem ?? r.workItem;
    const space = parent?.space ?? null;
    const code = r.subtask ? codeOf(space?.key, r.subtask.taskNumber) : codeOf(space?.key, r.workItem?.taskNumber);
    out.push({
      id: r.id,
      kind: outcome.kind,
      label: outcome.label,
      code: code ?? outcome.code,
      title: r.subtask?.title ?? r.workItem?.title ?? null,
      href: parent && space ? taskUrl(null, space.id, parent.id) : null,
      at: r.createdAt.toISOString(),
    });
    if (out.length >= RECENT_LIMIT) break;
  }
  return out;
}

/** Bot (user có token agent còn dùng) — chặn đọc bình luận của người thường qua panel. */
export async function isLiveBot(botId: string): Promise<boolean> {
  const n = await db.user.count({ where: { AND: [{ id: botId }, AGENT_WHERE, { agentTokens: { some: liveToken } }] } });
  return n > 0;
}
