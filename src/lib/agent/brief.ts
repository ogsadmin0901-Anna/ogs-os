import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { allowedSpaceWhere, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { taskUrl } from "@/lib/agent/message-format";
import { AI_LABEL_PREFIX, AI_STATE_META, currentAiState } from "@/lib/agent/pipeline";
import { isCurrentSprint, vnToday } from "@/lib/agent/sprint-scope";
import { taskCode } from "@/lib/agent/tasks";
import { botScopeWhere } from "@/lib/agent/asker";
import { VIEWER_ROLE_KEY } from "@/lib/space-permissions";
import { humanUserWhere } from "@/lib/system-users";
import {
  BEHIND_MARGIN_PCT,
  classifyOpenItem,
  countSprintItems,
  daysBetween,
  doneWindowStart,
  lastActivity,
  sprintPace,
  STALE_DAYS,
  summarizeWorkload,
  WAITING_DAYS,
  WAITING_ON_PEOPLE,
  type OpenItemFlag,
  type Person,
} from "@/lib/agent/brief-model";
import { OPEN_STATUS, isClosedStatus } from "@/lib/work-item-status";

// Số liệu cho bản tin quản lý (GET /api/agent/v1/brief — bot "Trợ lý" của anh Thắng, quản lý product): sprint tuần này, việc xong gần đây, quá hạn,
// đứng im, chờ người trả lời, tải việc theo người, việc thiếu người làm / hạn. Chỉ ĐỌC. Chỉ space Scrum bot là thành viên (kể cả bot
// có quyền rộng hơn) — phạm vi do người tạo bot chọn; xem việc qua readableWorkItemWhere như người thật. Trả lời thay người hỏi
// (`?for=`): session là người hỏi + chỉ space cả 2 cùng là thành viên. Luật tính: brief-model.ts.

/** Mỗi danh sách trả tối đa từng này việc (kèm `count` thật). */
const LIST_LIMIT = 30;
/** `overdue=all` (nhắc từng người có việc quá hạn): danh sách quá hạn trả tới từng này việc. */
const OVERDUE_ALL_LIMIT = 200;
/** Trần số dòng mỗi truy vấn; chạm trần → `truncated` (đếm có thể thiếu). */
const SCAN_LIMIT = 500;
const GOAL_MAX_LENGTH = 300;
const VN_OFFSET_MS = 7 * 3_600_000;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  points: true,
  deadline: true,
  updatedAt: true,
  taskNumber: true,
  spaceId: true,
  sprintId: true,
  space: { select: { key: true } },
  workItemType: { select: { name: true } },
  assignee: { select: { name: true, username: true } },
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
} satisfies Prisma.WorkItemSelect;

const ACTIVITY_SELECT = {
  ...ITEM_SELECT,
  comments: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
  subtasks: { select: { updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 1 },
} satisfies Prisma.WorkItemSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

function briefTask(row: ItemRow) {
  return {
    code: taskCode(row),
    title: row.title,
    space: row.space?.key ?? null,
    type: row.workItemType?.name ?? null,
    status: row.status,
    assignee: row.assignee?.name ?? null,
    assigneeUsername: row.assignee?.username ?? null,
    deadline: ymd(row.deadline),
    url: row.spaceId ? taskUrl(process.env.NEXTAUTH_URL, row.spaceId, row.id) : null,
  };
}

/** `items` đã lọc từ `scanned` dòng quét được — chạm SCAN_LIMIT thì báo `truncated`. */
function list<T>(items: readonly T[], scanned: number, limit = LIST_LIMIT) {
  return { count: items.length, truncated: scanned >= SCAN_LIMIT, items: items.slice(0, limit) };
}

/** Space Scrum người gọi là thành viên; có `scopeUserId` (đang trả lời thay người hỏi) thì bot cũng phải là thành viên. */
async function loadScope(session: AuthzSession, spaceKey: string | undefined, scopeUserId: string | undefined) {
  const key = spaceKey?.trim().toUpperCase() || undefined;
  const members: Prisma.SpaceWhereInput[] = [{ members: { some: { userId: session.user.id } } }];
  if (scopeUserId) members.push({ members: { some: { userId: scopeUserId } } });
  const spaces = await db.space.findMany({
    // OGS-146: người gọi thiếu quyền "Xem Dự án & Công việc" → không có space Scrum nào (allowedSpaceWhere bỏ loại bị chặn).
    where: { AND: [{ type: "SCRUM" }, allowedSpaceWhere(session), ...members, ...(key ? [{ key }] : [])] },
    orderBy: { key: "asc" },
    select: { id: true, key: true, name: true },
  });
  if (key && spaces.length === 0) throw new AgentApiError(404, `Không thấy space Scrum "${key}" mà bot là thành viên`);
  return spaces;
}

/** Việc thường của các space (bỏ Epic, bỏ việc còn ở Discovery), người gọi xem được — trả lời thay người hỏi thì bot cũng xem được. */
function itemWhere(session: AuthzSession, spaceIds: string[], scopeUserId: string | undefined): Prisma.WorkItemWhereInput[] {
  return [
    readableWorkItemWhere(session),
    ...(scopeUserId ? [botScopeWhere(scopeUserId)] : []),
    { spaceId: { in: spaceIds } },
    { intake: "ACCEPTED" },
    { NOT: { workItemType: { is: { name: "Epic" } } } },
  ];
}

/** Thành viên nhận việc: người thật, còn hoạt động, không phải vai trò Người xem. */
async function loadMembers(spaceIds: string[]): Promise<Person[]> {
  const rows = await db.spaceMember.findMany({
    where: {
      spaceId: { in: spaceIds },
      OR: [{ spaceRoleId: null }, { spaceRole: { key: { not: VIEWER_ROLE_KEY } } }],
      user: { locked: false, agentTokens: { none: {} }, ...humanUserWhere() },
    },
    select: { user: { select: { name: true, username: true } } },
  });
  const byUsername = new Map(rows.map((r) => [r.user.username, r.user]));
  return [...byUsername.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

async function loadRows(session: AuthzSession, spaceIds: string[], now: Date, today: Date, scopeUserId: string | undefined) {
  const base = itemWhere(session, spaceIds, scopeUserId);
  const open: Prisma.WorkItemWhereInput[] = [...base, { status: OPEN_STATUS }];
  const sprintRows = await db.sprint.findMany({
    where: { spaceId: { in: spaceIds }, status: { not: "COMPLETED" } },
    orderBy: [{ startDate: "asc" }, { name: "asc" }],
    select: { id: true, name: true, goal: true, status: true, startDate: true, endDate: true, spaceId: true },
  });
  const sprints = sprintRows.filter((s) => isCurrentSprint(s, now));
  const since = doneWindowStart(today);
  const [sprintItems, overdue, active, doneActivities, members] = await Promise.all([
    sprints.length === 0
      ? Promise.resolve([])
      : db.workItem.findMany({ where: { AND: [...base, { sprintId: { in: sprints.map((s) => s.id) } }] }, orderBy: { backlogOrder: "asc" }, take: SCAN_LIMIT, select: ITEM_SELECT }),
    db.workItem.findMany({ where: { AND: [...open, { deadline: { lt: today } }] }, orderBy: { deadline: "asc" }, take: SCAN_LIMIT, select: ITEM_SELECT }),
    db.workItem.findMany({
      where: { AND: [...open, { OR: [{ status: "IN_PROGRESS" }, { labels: { some: { name: { in: [...WAITING_ON_PEOPLE] } } } }] }] },
      orderBy: { updatedAt: "asc" },
      take: SCAN_LIMIT,
      select: ACTIVITY_SELECT,
    }),
    db.taskActivity.findMany({
      where: { field: "status", newValue: "DONE", createdAt: { gte: since }, workItem: { AND: [...base, { status: "DONE" }] } },
      orderBy: { createdAt: "desc" },
      take: SCAN_LIMIT,
      select: { workItem: { select: ITEM_SELECT } },
    }),
    loadMembers(spaceIds),
  ]);
  return { sprints, sprintItems, overdue, active, doneActivities, members, since };
}

type Flagged = { row: ItemRow; flag: OpenItemFlag };

function flagActive(rows: readonly Prisma.WorkItemGetPayload<{ select: typeof ACTIVITY_SELECT }>[], now: Date): Flagged[] {
  return rows
    .flatMap((row): Flagged[] => {
      const flag = classifyOpenItem({ status: row.status, aiState: currentAiState(row.labels.map((l) => l.name)), lastActivityAt: lastActivity(row) }, now);
      return flag ? [{ row, flag }] : [];
    })
    .sort((a, b) => b.flag.days - a.flag.days);
}

export async function buildBrief(
  session: AuthzSession,
  opts: { spaceKey?: string; detail?: boolean; scopeUserId?: string; overdueAll?: boolean } = {},
) {
  const now = new Date();
  const today = vnToday(now);
  const spaces = await loadScope(session, opts.spaceKey, opts.scopeUserId);
  const spaceKeys = new Map(spaces.map((s) => [s.id, s.key]));
  const rows = await loadRows(session, spaces.map((s) => s.id), now, today, opts.scopeUserId);

  const openSprintItems = rows.sprintItems.filter((i) => !isClosedStatus(i.status));
  const overdueByUsername = rows.overdue.reduce((acc, r) => (r.assignee ? acc.set(r.assignee.username, (acc.get(r.assignee.username) ?? 0) + 1) : acc), new Map<string, number>());
  const flagged = flagActive(rows.active, now);
  const done = [...new Map(rows.doneActivities.map((a) => [a.workItem.id, a.workItem])).values()];

  return {
    today: ymd(today),
    generatedAt: now.toISOString(),
    rules: { staleDays: STALE_DAYS, waitingDays: WAITING_DAYS, behindMarginPct: BEHIND_MARGIN_PCT },
    spaces: spaces.map((s) => ({ key: s.key, name: s.name })),
    sprints: rows.sprints.map((s) => {
      const counts = countSprintItems(rows.sprintItems.filter((i) => i.sprintId === s.id));
      return {
        space: spaceKeys.get(s.spaceId) ?? null,
        name: s.name,
        goal: s.goal ? s.goal.slice(0, GOAL_MAX_LENGTH) : null,
        status: s.status,
        startDate: ymd(s.startDate),
        endDate: ymd(s.endDate),
        counts,
        ...sprintPace(s, counts, today),
      };
    }),
    // `since` = ngày (giờ VN) bắt đầu tính "xong gần đây".
    doneRecently: { since: ymd(new Date(rows.since.getTime() + VN_OFFSET_MS)), ...list(done.map(briefTask), rows.doneActivities.length) },
    overdue: list(
      rows.overdue.map((r) => ({ ...briefTask(r), daysOverdue: r.deadline ? daysBetween(r.deadline, today) : 0 })),
      rows.overdue.length,
      opts.overdueAll ? OVERDUE_ALL_LIMIT : LIST_LIMIT,
    ),
    stale: list(flagged.filter((f) => f.flag.kind === "stale").map((f) => ({ ...briefTask(f.row), daysIdle: f.flag.days })), rows.active.length),
    waitingOnPeople: list(
      flagged
        .filter((f) => f.flag.kind === "waiting")
        .map((f) => {
          const state = currentAiState(f.row.labels.map((l) => l.name));
          return { ...briefTask(f.row), aiState: state, aiStateTitle: state ? AI_STATE_META[state].title : null, daysWaiting: f.flag.days };
        }),
      rows.active.length,
    ),
    workload: summarizeWorkload(openSprintItems, rows.members, overdueByUsername),
    hygiene: {
      noAssignee: list(openSprintItems.filter((i) => !i.assignee).map(briefTask), rows.sprintItems.length),
      noDeadline: list(openSprintItems.filter((i) => !i.deadline).map(briefTask), rows.sprintItems.length),
    },
    ...(opts.detail && {
      sprintItems: rows.sprintItems.map((i) => ({ ...briefTask(i), sprint: rows.sprints.find((s) => s.id === i.sprintId)?.name ?? null, points: i.points })),
    }),
  };
}
