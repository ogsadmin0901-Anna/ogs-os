import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, vnInstant, type Ymd } from "@/lib/calendar-time";
import { isSystemAdmin, userHasOwnedPermission, isOwnedBy, type AuthzSession } from "@/lib/authz";
import { loadCalendarWorkForScope, widestWorkScope } from "@/lib/my-work-scope";
import { humanOrSelfWhere } from "@/lib/system-users";
import { viewablePeopleWhere, type CalendarAccess } from "@/lib/time-block-access";
import { BLOCK_SELECT, shapeBlocks } from "@/lib/time-block-queries";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { taskKeyOf, type CalendarOsEvent, type CalendarW14Data, type CalendarW14Person } from "./calendar-w14-model";

// OGS-208 — dữ liệu OS của trang Lịch V6.3 (W14) trong [from, to] (giờ VN). Server-only, người gọi đã requireAuth + requireCalendarAccess.
//  - Việc / Việc con: CÙNG hàm + quyền xem (OGS-174) với màn Công việc (src/lib/my-work.ts → loadMyWorkByDeadline), phạm vi rộng nhất
//    người xem được (Toàn công ty > Team > Của tôi — my-work-scope.ts). Không tạo bản sao.
//  - Lọc PIC: chỉ người trong phạm vi đó (Của tôi = chính mình; Team = thành viên phòng mình làm Trưởng phòng; Toàn công ty = mọi người).
//  - Sự kiện OS = TimeBlock KHÔNG gắn việc (form W30 / sự kiện tự do cũ); Live = TimeBlock ca live (OGS-64). Khối gắn việc thường không
//    hiện (việc đó đã hiện theo hạn). Chủ lịch trong phạm vi + xem được lịch (luật Calendar cũ), hoặc mình là chủ / được mời.
//    Nội dung ẩn theo quyền xem việc gắn kèm (shapeBlocks → "Bận").
//  - Quyền đổi trạng thái (gợi ý cho Board): như canEditCalendarTask (src/lib/calendar-task-detail.ts) — máy chủ vẫn kiểm khi đổi.

/** Trần sự kiện / ca live trong 1 khoảng. */
const EVENT_CAP = 2000;

const PERSON = { id: true, name: true, avatarUrl: true } as const;

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });
const byName = (a: CalendarW14Person, b: CalendarW14Person) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);

async function findPeople(meId: string, scopePeople: readonly string[] | "all"): Promise<{ people: CalendarW14Person[]; all: CalendarW14Person[] }> {
  const all = await db.user.findMany({ where: { locked: false, ...humanOrSelfWhere(meId) }, select: PERSON });
  all.sort(byName);
  if (scopePeople === "all") return { people: all, all };
  const ids = new Set(scopePeople);
  return { people: all.filter((p) => ids.has(p.id)), all };
}

function eventWhere(access: CalendarAccess, from: Ymd, to: Ymd, scopePeople: readonly string[] | "all"): Prisma.TimeBlockWhereInput {
  const start = vnInstant(from, 0);
  const end = vnInstant(addDays(to, 1), 0);
  const owners: Prisma.TimeBlockWhereInput = {
    ...(scopePeople === "all" ? {} : { userId: { in: [...scopePeople] } }),
    user: viewablePeopleWhere(access),
  };
  return {
    // Khối luôn nằm trọn 1 ngày (calendar-time.ts) → lọc theo giờ bắt đầu.
    startAt: { gte: start, lt: end },
    AND: [
      { OR: [{ workItemId: null, subtaskId: null }, { isLiveShift: true }] },
      { OR: [owners, { userId: access.actorId }, { attendees: { some: { userId: access.actorId } } }] },
    ],
  };
}

async function findEvents(access: CalendarAccess, from: Ymd, to: Ymd, scopePeople: readonly string[] | "all") {
  const rows = await db.timeBlock.findMany({
    where: eventWhere(access, from, to, scopePeople),
    select: BLOCK_SELECT,
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: EVENT_CAP + 1,
  });
  const capped = rows.length > EVENT_CAP;
  if (capped) console.warn(`[calendar-w14] sự kiện vượt trần ${EVENT_CAP} — chỉ hiện phần đầu`);
  const shaped = await shapeBlocks(rows.slice(0, EVENT_CAP), access);
  const events: CalendarOsEvent[] = shaped.map((block) => ({
    id: block.id,
    title: block.title,
    notes: block.notes,
    startAt: block.startAt,
    endAt: block.endAt,
    owner: { id: block.user.id, name: block.user.name, avatarUrl: block.user.avatarUrl ?? null },
    attendees: block.attendees.map((a) => ({ id: a.id, name: a.name })),
    isLive: block.isLiveShift === true,
    canEdit: block.canEdit,
  }));
  return { events, capped };
}

/** Khoá việc người xem đổi được trạng thái — 2 lần tra quyền / space (của mình · của người khác), không N+1 theo việc. */
async function editableTaskKeys(session: AuthzSession, tasks: readonly MyWorkEntry[]): Promise<string[]> {
  if (tasks.length === 0) return [];
  if (isSystemAdmin(session)) return tasks.map(taskKeyOf);
  const meId = session.user.id;
  const itemIds = tasks.filter((t) => t.kind === "item").map((t) => t.id);
  const subtaskIds = tasks.filter((t) => t.kind === "subtask").map((t) => t.id);
  const OWNER = { spaceId: true, reporterId: true, assigneeId: true, ownerId: true } as const;
  const [items, subtasks] = await Promise.all([
    itemIds.length ? db.workItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, ...OWNER } }) : [],
    subtaskIds.length
      ? db.subtask.findMany({ where: { id: { in: subtaskIds } }, select: { id: true, reporterId: true, assigneeId: true, workItem: { select: OWNER } } })
      : [],
  ]);
  const rows = [
    ...items.map((r) => ({ key: `item:${r.id}`, spaceId: r.spaceId, isOwn: isOwnedBy(meId, r.reporterId, r.assigneeId, r.ownerId) })),
    ...subtasks.map((r) => ({
      key: `subtask:${r.id}`,
      spaceId: r.workItem.spaceId,
      isOwn: isOwnedBy(meId, r.workItem.reporterId, r.workItem.assigneeId, r.workItem.ownerId, r.reporterId, r.assigneeId),
    })),
  ];
  const decisions = new Map<string, Promise<boolean>>();
  const allowed = (spaceId: string, isOwn: boolean) => {
    const key = `${spaceId}:${isOwn}`;
    let found = decisions.get(key);
    if (!found) {
      found = userHasOwnedPermission(meId, spaceId, "issue.edit", isOwn);
      decisions.set(key, found);
    }
    return found;
  };
  const checks = await Promise.all(rows.map(async (row) => (row.spaceId && (await allowed(row.spaceId, row.isOwn)) ? row.key : null)));
  return checks.flatMap((key) => key ?? []);
}

/** Dữ liệu OS của trang Lịch (Việc, Việc con, Sự kiện OS, Live) trong [from, to]. */
export async function loadCalendarW14(session: AuthzSession, access: CalendarAccess, from: Ymd, to: Ymd, now: Date = new Date()): Promise<CalendarW14Data> {
  const scope = await widestWorkScope(session);
  const work = await loadCalendarWorkForScope(session, scope, { start: from, end: to }, now);
  const [{ people, all }, events, editableKeys] = await Promise.all([
    findPeople(access.actorId, work.people),
    findEvents(access, from, to, work.people),
    editableTaskKeys(session, work.entries),
  ]);
  const meRow = all.find((p) => p.id === access.actorId);
  const me: CalendarW14Person = meRow ?? { id: access.actorId, name: access.actorName };
  return {
    from,
    to,
    me,
    people: people.some((p) => p.id === me.id) ? people : [me, ...people],
    attendeeOptions: all,
    tasks: work.entries,
    editableKeys,
    events: events.events,
    // OGS-141: Toàn công ty mà không phải Admin hệ thống → mở việc bằng trang chỉ xem (panel cần quyền của space).
    readOnlyOpen: scope === "company" && !isSystemAdmin(session),
    capped: work.capped || events.capped,
    loadedAt: now.toISOString(),
  };
}
