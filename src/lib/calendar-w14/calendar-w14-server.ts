import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, vnInstant, type Ymd } from "@/lib/calendar-time";
import { isSystemAdmin, userHasOwnedPermission, isOwnedBy, type AuthzSession } from "@/lib/authz";
import { loadCalendarWorkForScope, myWorkScopes } from "@/lib/my-work-scope";
import { humanOrSelfWhere, SYSTEM_USERNAMES } from "@/lib/system-users";
import { accessibleSpaceIds, viewablePeopleWhere, type CalendarAccess } from "@/lib/time-block-access";
import { BLOCK_SELECT, shapeBlocks } from "@/lib/time-block-queries";
import type { MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import { taskKeyOf, type CalendarOsEvent, type CalendarW14Data, type CalendarW14Person, type CalendarW14PicPerson } from "./calendar-w14-model";

// OGS-208 — dữ liệu OS của trang Lịch V6.3 (W14) trong [from, to] (giờ VN). Server-only, người gọi đã requireAuth + requireCalendarAccess.
//  - Việc / Việc con: CÙNG hàm + quyền xem (OGS-174) với màn Công việc (src/lib/my-work.ts → loadMyWorkByDeadline). OGS-239: phạm vi
//    mặc định "Của tôi" (cùng luật Việc của tôi — Người làm hoặc Người tạo là tôi); Team / Toàn công ty khi người xem chọn và có quyền
//    (my-work-scope.ts — phạm vi không được phép → về "Của tôi"). Không tạo bản sao.
//  - Lọc PIC: người trong phạm vi (Của tôi = chính mình + người làm các việc mình tạo; Team = thành viên phòng mình làm Trưởng phòng;
//    Toàn công ty = mọi người).
//  - Sự kiện OS = TimeBlock KHÔNG gắn việc (form W30 / sự kiện tự do cũ); Live = TimeBlock ca live (OGS-64). Khối gắn việc thường không
//    hiện (việc đó đã hiện theo hạn). Chủ lịch trong phạm vi + xem được lịch (luật Calendar cũ), hoặc mình là chủ / được mời.
//    Nội dung ẩn theo quyền xem việc gắn kèm (shapeBlocks → "Bận").
//  - Quyền đổi trạng thái (gợi ý cho Board): như canEditCalendarTask (src/lib/calendar-task-detail.ts) — máy chủ vẫn kiểm khi đổi.

/** Trần sự kiện / ca live trong 1 khoảng. */
const EVENT_CAP = 2000;

const PERSON = { id: true, name: true, avatarUrl: true } as const;
const PIC_PERSON = { ...PERSON, createdAt: true, role: true } as const;

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });
const byName = (a: CalendarW14Person, b: CalendarW14Person) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);

/**
 * Người của ô PIC (trong phạm vi) + người tham dự (mọi người thật). OGS-229: ô PIC có thêm bot (vai Agent = User.role SYSTEM, không phải
 * tài khoản hệ thống như admin) xếp cuối, kèm ngày tạo tài khoản để cấp màu; `botIds` = mọi bot (kể cả đã khoá) để ẩn mục của bot.
 */
async function findPeople(
  meId: string,
  scopePeople: readonly string[] | "all",
): Promise<{ people: CalendarW14PicPerson[]; all: CalendarW14Person[]; botIds: string[] }> {
  const [humanRows, botRows] = await Promise.all([
    db.user.findMany({ where: { locked: false, ...humanOrSelfWhere(meId) }, select: PIC_PERSON }),
    db.user.findMany({ where: { role: "SYSTEM", username: { notIn: [...SYSTEM_USERNAMES] } }, select: { ...PIC_PERSON, locked: true } }),
  ]);
  const pick = (row: (typeof humanRows)[number], isBot: boolean): CalendarW14PicPerson => ({
    id: row.id,
    name: row.name,
    avatarUrl: row.avatarUrl,
    createdAt: row.createdAt.toISOString(),
    isBot,
  });
  const botIds = botRows.map((b) => b.id);
  const botSet = new Set(botIds);
  const humans = humanRows.filter((r) => !botSet.has(r.id)).map((r) => pick(r, false)).sort(byName);
  const bots = botRows.filter((r) => !r.locked).map((r) => pick(r, true)).sort(byName);
  const all = humans.map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl }));
  const inScope = (p: CalendarW14Person) => scopePeople === "all" || scopePeople.includes(p.id);
  return { people: [...humans.filter(inScope), ...bots.filter(inScope)], all, botIds };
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
  // OGS-371: cuộc họp chỉ hiện với người chủ trì / người được mời / thành viên space của cuộc họp (+ Admin) — như quyền xem chi tiết.
  const spaces = rows.some((r) => r.isMeeting) ? await accessibleSpaceIds(access) : null;
  const seesMeeting = (r: (typeof rows)[number]) =>
    !r.isMeeting ||
    access.isAdmin ||
    r.userId === access.actorId ||
    r.attendees.some((a) => a.user.id === access.actorId) ||
    (r.spaceId !== null && spaces !== null && spaces.has(r.spaceId));
  const shaped = await shapeBlocks(rows.slice(0, EVENT_CAP).filter(seesMeeting), access);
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
    meeting: block.meeting ?? null,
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

/** Người của ô PIC theo phạm vi: "Của tôi" thêm người làm các việc mình tạo (việc giao người khác vẫn lọc được theo PIC). */
function picPeopleOf(scope: MyWorkScope, scopePeople: readonly string[] | "all", tasks: readonly MyWorkEntry[]): readonly string[] | "all" {
  if (scope !== "mine" || scopePeople === "all") return scopePeople;
  const assignees = tasks.flatMap((task) => (task.assignee ? [task.assignee.id] : []));
  return [...new Set([...scopePeople, ...assignees])];
}

/** Dữ liệu OS của trang Lịch (Việc, Việc con, Sự kiện OS, Live) trong [from, to] theo phạm vi `requested` (mặc định Của tôi). */
export async function loadCalendarW14(
  session: AuthzSession,
  access: CalendarAccess,
  from: Ymd,
  to: Ymd,
  requested: MyWorkScope = "mine",
  now: Date = new Date(),
): Promise<CalendarW14Data> {
  const scopes = await myWorkScopes(session);
  const scope = scopes.includes(requested) ? requested : "mine";
  const work = await loadCalendarWorkForScope(session, scope, { start: from, end: to }, now);
  const [{ people, all, botIds }, events, editableKeys] = await Promise.all([
    findPeople(access.actorId, picPeopleOf(scope, work.people, work.entries)),
    findEvents(access, from, to, work.people),
    editableTaskKeys(session, work.entries),
  ]);
  const meRow = all.find((p) => p.id === access.actorId);
  const me: CalendarW14Person = meRow ?? { id: access.actorId, name: access.actorName };
  const mePic: CalendarW14PicPerson = people.find((p) => p.id === me.id) ?? { ...me, createdAt: "", isBot: botIds.includes(me.id) };
  return {
    from,
    to,
    scope,
    scopes,
    me,
    people: people.some((p) => p.id === me.id) ? people : [mePic, ...people],
    botIds,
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
