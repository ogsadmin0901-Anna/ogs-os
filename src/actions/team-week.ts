"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { parseInput } from "@/lib/validations/goal";
import { calendarWeekStart, isYmd, vnToday, weekDays, type Ymd } from "@/lib/calendar-time";
import { requireCalendarAccess, viewablePeopleWhere } from "@/lib/time-block-access";
import { humanUserWhere } from "@/lib/system-users";
import { loadWeekTasks } from "@/lib/work-week/tasks";
import { upsertSnapshots, type SnapshotRow } from "@/lib/work-week/snapshot";
import type { TeamWeekMember, TeamWeekTask, TeamWeekView } from "@/lib/team-week/model";
import { requireAuth } from "@/lib/require-auth";
import { loadTeamWeekGoals } from "@/lib/team-week/weekly-goal";
import { goalWorkItemIds } from "@/lib/team-week/weekly-goal-model";
import { unitItemId } from "@/lib/team-week/model";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";

// Calendar → tab "Toàn đội" (src/lib/team-week/model.ts): công việc tuần của MỌI người mình xem được lịch (cùng space /
// Admin: mọi người — như bộ chọn người của Lịch), mỗi người = tập việc của tab Công việc tuần (loadWeekTasks chế độ
// "sprint": chỉ việc thuộc sprint của tuần; đã lọc theo quyền xem việc của người xem). Chỉ xem.
// EXC-1797 / EXC-1840: kèm dự án của từng việc + Goal tuần của dự án (gom theo người / theo dự án) — lấy GỘP 1 lần cho cả tuần
// từ tập việc vừa tải, không theo từng người.

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
/** Tải song song tối đa chừng này người (mỗi người ~8 truy vấn) — tránh cạn pool kết nối. */
const CONCURRENCY = 6;
/** Chặn trên số người (an toàn khi danh bạ lớn). */
const MAX_PEOPLE = 300;

const schema = z.object({
  weekStart: z
    .string()
    .refine(isYmd, "Ngày không hợp lệ")
    .refine((v) => {
      const year = Number(v.slice(0, 4));
      return year >= MIN_YEAR && year <= MAX_YEAR;
    }, `Chỉ hỗ trợ từ năm ${MIN_YEAR} đến ${MAX_YEAR}`),
});

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const slim = (t: TeamWeekTask): TeamWeekTask => ({
  kind: t.kind,
  id: t.id,
  key: t.key,
  title: t.title,
  spaceId: t.spaceId,
  parent: t.parent,
  status: t.status,
  deadline: t.deadline,
  progress: t.progress,
  history: t.history,
  startPercent: t.startPercent,
  weightMinutes: t.weightMinutes,
  atRisk: t.atRisk,
  riskNote: t.riskNote,
  typeName: t.typeName,
});

/**
 * OGS-118: việc agent nhân viên được thấy = việc họ là Người phụ trách / người duyệt (code / plan). Trả tập id việc (subtask → việc cha)
 * trong `itemIds` mà người xem liên quan. Admin không gọi hàm này (thấy hết).
 */
async function relatedAgentItemIds(viewerId: string, itemIds: readonly string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await db.workItem.findMany({
    where: { id: { in: [...new Set(itemIds)] }, OR: [{ managerId: viewerId }, { reviewerId: viewerId }, { planReviewedById: viewerId }] },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/**
 * Dòng của tài khoản agent (OGS-118 — bộ chuyển "Agent AI" của Toàn đội). Admin: mọi agent có việc trong tuần. Nhân viên: chỉ việc
 * agent mình phụ trách / duyệt; không liên quan việc agent nào → không tải (tránh truy vấn thừa).
 */
async function loadAgentMembers(
  access: Awaited<ReturnType<typeof requireCalendarAccess>>,
  weekStart: Ymd,
  today: Ymd,
  now: Date,
  snapshots: Map<string, SnapshotRow>,
): Promise<TeamWeekMember[]> {
  const agentIds = [...(await getAgentAssigneeIds())];
  if (agentIds.length === 0) return [];
  if (!access.isAdmin) {
    const related = await db.workItem.count({
      where: {
        assigneeId: { in: agentIds },
        OR: [{ managerId: access.actorId }, { reviewerId: access.actorId }, { planReviewedById: access.actorId }],
      },
    });
    if (related === 0) return [];
  }
  const agents = await db.user.findMany({
    where: { AND: [viewablePeopleWhere(access), { id: { in: agentIds } }] },
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
    take: MAX_PEOPLE,
  });
  const members = await mapLimit(agents, CONCURRENCY, async (person): Promise<TeamWeekMember> => {
    try {
      const week = await loadWeekTasks(access, person.id, weekStart, today, now);
      let tasks = week.tasks.map(slim);
      if (!access.isAdmin) {
        const related = await relatedAgentItemIds(access.actorId, tasks.map(unitItemId));
        tasks = tasks.filter((t) => related.has(unitItemId(t)));
      }
      for (const row of week.snapshots) snapshots.set(row.itemKey, row);
      return { person, tasks };
    } catch (err) {
      console.error(`[team-week] tải tuần của agent ${person.id} thất bại`, err);
      return { person, tasks: null };
    }
  });
  // Nhân viên: agent không còn việc liên quan nào trong tuần thì bỏ dòng.
  return access.isAdmin ? members : members.filter((m) => m.tasks === null || m.tasks.length > 0);
}

export async function getTeamWeek(input: { weekStart: Ymd }): Promise<TeamWeekView> {
  const parsed = parseInput(schema, input);
  const access = await requireCalendarAccess();
  const now = new Date();
  const today = vnToday(now);
  const weekStart = calendarWeekStart(parsed.weekStart);

  // Tài khoản hệ thống (admin) không phải nhân viên → không có cột trong Toàn đội.
  const people = await db.user.findMany({
    where: { AND: [viewablePeopleWhere(access), humanUserWhere()] },
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
    take: MAX_PEOPLE,
  });
  const snapshots = new Map<string, SnapshotRow>();
  const members = await mapLimit(people, CONCURRENCY, async (person): Promise<TeamWeekMember> => {
    try {
      const week = await loadWeekTasks(access, person.id, weekStart, today, now);
      for (const row of week.snapshots) snapshots.set(row.itemKey, row);
      return { person, tasks: week.tasks.map(slim) };
    } catch (err) {
      console.error(`[team-week] tải tuần của ${person.id} thất bại`, err);
      return { person, tasks: null };
    }
  });

  // OGS-118: dòng của agent (chỉ hiện khi chọn "Agent AI" / "Tất cả"). Lỗi thì tab vẫn hiện người thật.
  const agents = await loadAgentMembers(access, weekStart, today, now, snapshots).catch((err: unknown) => {
    console.error("[team-week] tải việc của agent thất bại", err);
    return [] as TeamWeekMember[];
  });

  // Tuần đang chạy → chụp điểm hôm nay như khi mở Công việc tuần (burndown các ngày sau có số).
  if (weekStart === calendarWeekStart(today) && snapshots.size > 0) {
    await upsertSnapshots([...snapshots.values()], today).catch((err: unknown) => console.error("[team-week] chụp tiến độ thất bại", err));
  }

  // Goal tuần lỗi thì tab vẫn hiện (danh sách không gom nhóm), không chặn cả tab.
  const itemIds = [...members, ...agents].flatMap((m) => goalWorkItemIds(m.tasks ?? []));
  const goals = await requireAuth()
    .then((session) => loadTeamWeekGoals(session, weekStart, itemIds))
    .catch((err: unknown) => {
      console.error("[team-week] tải Goal tuần thất bại", err);
      return null;
    });

  return { weekStart, days: weekDays(weekStart), today, members, agents, goals };
}
