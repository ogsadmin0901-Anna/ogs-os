import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Ymd } from "@/lib/calendar-time";
import { parseDateOnly } from "@/lib/date-only";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { readableProjectWhere } from "@/lib/projects/project-access";
import {
  linkPeopleToProjects,
  planWeekOf,
  projectOfItem,
  readableItemProjects,
  type GoalCheckInSource,
  type GoalProjectSource,
  type TeamWeekGoals,
} from "@/lib/team-week/weekly-goal-model";

// Goal tuần của dự án (EXC-1797) — đọc check-in tuần của EXC-1758 (ProjectWeeklyCheckIn / Target / PlanItem), không ghi gì. Mọi hàm
// lấy GỘP cho nhiều người / nhiều dự án (tab Toàn đội tới 300 người — AC6): vài truy vấn cho cả tuần, không theo từng người.
// Quyền: dự án lọc bằng readableProjectWhere (không đọc được → ẩn hẳn), US trong plan lọc bằng readableWorkItemWhere.
// Luật ghép (người ↔ dự án, tuần X−1, bỏ US đã chuyển dự án) ở weekly-goal-model.ts (thuần, có test).

const ymdOf = (date: Date): Ymd => date.toISOString().slice(0, 10);
/** OGS-331: mã người dùng thấy — TASK-####, chưa có → "" (không KEY-n). */
const keyOf = (w: { taskCode: string | null }) => w.taskCode ?? "";
const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
/** Chặn trên số dự án trong 1 tuần (an toàn khi dữ liệu lớn). */
const PROJECTS_MAX = 500;
const EPIC_OF = { select: { projectId: true } } as const;

/** Việc → dự án (Epic gần nhất trên đường cha). 1 truy vấn. */
async function itemProjects(itemIds: readonly string[]): Promise<Map<string, string | null>> {
  if (itemIds.length === 0) return new Map();
  const rows = await db.workItem.findMany({
    where: { id: { in: [...itemIds] } },
    select: {
      id: true,
      projectGroup: EPIC_OF,
      parent: { select: { projectGroup: EPIC_OF, parent: { select: { projectGroup: EPIC_OF } } } },
    },
  });
  return new Map(
    rows.map((r) => [
      r.id,
      projectOfItem({
        selfProjectId: r.projectGroup?.projectId ?? null,
        parentProjectId: r.parent?.projectGroup?.projectId ?? null,
        grandparentProjectId: r.parent?.parent?.projectGroup?.projectId ?? null,
      }),
    ]),
  );
}

interface LinkedProjects {
  projects: { id: string; name: string; spaceId: string }[];
  personProjects: Map<string, string[]>;
}

/**
 * Nối người ↔ dự án cho tuần (G1): PIC + dự án của việc trong tuần. `personItems` = id việc trong tuần của từng người (tập việc tab
 * Toàn đội đã lọc theo quyền xem việc của người xem). Chỉ dự án người xem đọc được.
 */
async function linkProjects(session: AuthzSession, personItems: ReadonlyMap<string, readonly string[]>): Promise<LinkedProjects> {
  const personIds = [...personItems.keys()];
  const itemProject = await itemProjects([...new Set([...personItems.values()].flat())]);
  const itemProjectIds = [...new Set([...itemProject.values()].filter((id): id is string => !!id))];
  if (personIds.length === 0) return { projects: [], personProjects: new Map() };
  const rows = await db.spaceProject.findMany({
    where: {
      AND: [
        await readableProjectWhere(session),
        { OR: [{ ownerId: { in: personIds } }, ...(itemProjectIds.length ? [{ id: { in: itemProjectIds } }] : [])] },
      ],
    },
    select: { id: true, name: true, spaceId: true, ownerId: true },
    take: PROJECTS_MAX,
  });
  const personProjects = linkPeopleToProjects({
    personIds,
    personItems,
    itemProject,
    projects: rows,
    readable: new Set(rows.map((r) => r.id)),
  });
  return { projects: rows.map(({ id, name, spaceId }) => ({ id, name, spaceId })), personProjects };
}

const weekDates = (weekStart: Ymd) => [parseDateOnly(planWeekOf(weekStart)), parseDateOnly(weekStart)].filter((d): d is Date => d !== null);

/**
 * Tab Toàn đội (EXC-1840): dự án của từng việc trong tuần + tên, định hướng (plan tuần trước) của các dự án đó. Chỉ theo việc thật —
 * PIC không có việc thì không nối (G2). `itemIds` = việc trong tuần của mọi người (đã lọc theo quyền xem việc). 2–3 truy vấn cho cả tuần.
 */
export async function loadTeamWeekGoals(session: AuthzSession, weekStart: Ymd, itemIds: readonly string[]): Promise<TeamWeekGoals> {
  const itemProject = await itemProjects([...new Set(itemIds)]);
  const projectIds = [...new Set([...itemProject.values()].filter((id): id is string => !!id))];
  const rows = projectIds.length
    ? await db.spaceProject.findMany({
        where: { AND: [await readableProjectWhere(session), { id: { in: projectIds } }] },
        select: { id: true, name: true, spaceId: true },
        take: PROJECTS_MAX,
      })
    : [];
  const planDate = parseDateOnly(planWeekOf(weekStart));
  const plans = rows.length && planDate
    ? await db.projectWeeklyCheckIn.findMany({
        where: { projectId: { in: rows.map((p) => p.id) }, weekStart: planDate },
        select: { projectId: true, direction: true },
      })
    : [];
  const direction = new Map(plans.map((p) => [p.projectId, p.direction.trim() || null]));
  return {
    projects: rows.map((p) => ({ ...p, direction: direction.get(p.id) ?? null, hasGoal: direction.has(p.id) })),
    itemProjects: readableItemProjects(itemProject, new Set(rows.map((r) => r.id))),
  };
}

/**
 * Select check-in tuần dùng chung cho Goal tuần (hộp thoại Calendar, BXH tuần, tab Project Status — EXC-1877 AC6: cùng 1 nguồn số).
 * US trong plan lọc bằng readableWorkItemWhere; Learning = ghi chú LEARNING ghi ở bước 3 của check-in (như project-activity.ts).
 */
export const goalCheckInSelect = (session: AuthzSession) =>
  ({
    id: true,
    projectId: true,
    weekStart: true,
    status: true,
    direction: true,
    targets: {
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      select: { targetId: true, targetName: true, unit: true, planned: true, actualBefore: true, actualAfter: true, nextIncrease: true },
    },
    planItems: {
      where: { workItem: readableWorkItemWhere(session) },
      select: {
        workItem: {
          select: {
            id: true,
            title: true,
            taskNumber: true, taskCode: true,
            status: true,
            spaceId: true,
            space: { select: { key: true } },
            assignee: PERSON,
            parent: { select: { projectGroup: EPIC_OF } },
              atRisk: true,
              riskNote: true,
              workItemType: { select: { name: true } },
          },
        },
      },
    },
    notes: { where: { kind: "LEARNING" }, orderBy: { createdAt: "asc" }, take: 1, select: { body: true } },
  }) as const satisfies Prisma.ProjectWeeklyCheckInSelect;

export type GoalCheckInRow = Prisma.ProjectWeeklyCheckInGetPayload<{ select: ReturnType<typeof goalCheckInSelect> }>;

export const goalCheckInYmd = (row: Pick<GoalCheckInRow, "weekStart">): Ymd => ymdOf(row.weekStart);

export function toGoalCheckInSource(c: GoalCheckInRow): GoalCheckInSource {
  return {
    weekStart: ymdOf(c.weekStart),
    direction: c.direction,
    targets: c.targets.map((t) => ({
      targetId: t.targetId,
      name: t.targetName,
      unit: t.unit,
      planned: t.planned,
      actualBefore: t.actualBefore,
      actualAfter: t.actualAfter,
      nextIncrease: t.nextIncrease,
    })),
    planItems: c.planItems.map(({ workItem: w }) => ({
      id: w.id,
      key: keyOf(w),
      title: w.title,
      spaceId: w.spaceId,
      status: w.status,
      projectId: w.parent?.projectGroup?.projectId ?? null,
      assignee: w.assignee,
      atRisk: w.atRisk,
      riskNote: w.riskNote,
      typeName: w.workItemType?.name ?? null,
    })),
  };
}

/** Check-in tuần X−1 và X của các dự án (1 truy vấn). */
export async function loadGoalCheckIns(session: AuthzSession, projectIds: readonly string[], weekStart: Ymd): Promise<GoalCheckInRow[]> {
  if (projectIds.length === 0) return [];
  return db.projectWeeklyCheckIn.findMany({
    where: { projectId: { in: [...projectIds] }, weekStart: { in: weekDates(weekStart) } },
    select: goalCheckInSelect(session),
  });
}

/**
 * Dữ liệu cho hộp thoại "Goal tuần" của 1 người: các dự án + check-in tuần X−1 và X (chỉ tiêu, US đã chọn người xem đọc được).
 * `projectId` (EXC-1877): chỉ giữ dự án đó — bấm định hướng của 1 nhóm dự án ở Toàn đội.
 */
export async function loadPersonGoalProjects(
  session: AuthzSession,
  weekStart: Ymd,
  personId: string,
  itemIds: readonly string[],
  projectId: string | null = null,
): Promise<GoalProjectSource[]> {
  const { projects, personProjects } = await linkProjects(session, new Map([[personId, itemIds]]));
  const mine = new Set(personProjects.get(personId) ?? []);
  const shown = projects.filter((p) => mine.has(p.id) && (projectId === null || p.id === projectId));
  if (shown.length === 0) return [];
  const checkIns = await loadGoalCheckIns(session, shown.map((p) => p.id), weekStart);
  const planWeek = planWeekOf(weekStart);
  const find = (id: string, week: Ymd) => {
    const row = checkIns.find((c) => c.projectId === id && ymdOf(c.weekStart) === week);
    return row ? toGoalCheckInSource(row) : null;
  };
  return shown.map((p) => ({ ...p, plan: find(p.id, planWeek), current: find(p.id, weekStart) }));
}
