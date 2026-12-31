import "server-only";
import { Prisma } from "@prisma/client";
import { after } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { addDays, formatBlockRange, vnInstant, vnYmd, type Ymd } from "@/lib/calendar-time";
import { createNotification } from "@/lib/notify";
import type { AuthSession } from "@/lib/require-auth";
import { humanUserWhere } from "@/lib/system-users";
import { canManageUser, canWriteOwn, type CalendarAccess } from "@/lib/time-block-access";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { listAreaSpaces, loadAreaActor } from "@/lib/tasks/create-task-core";
import { allowedAreas, formAreaSpaces } from "@/lib/tasks/task-area-model";
import { canAssignAnyone } from "@/lib/tasks/open-assignee-server";
import { googleConfig } from "@/lib/google/config";
import { badgeState, isLegacyCalendar, needsReconnect } from "@/lib/google/meeting-gsync-model";
import { meetingConflictRows } from "@/lib/google/meeting-gsync-core";
import { pushMeeting, type PushOptions } from "@/lib/google/meeting-gsync-push";
import { workItemHref } from "@/lib/search/global-search-model";
import {
  findMeetingConflicts,
  meetingAccess,
  MEETING_MSG,
  MEETING_OTHER_AREA,
  visibleNotes,
  type BusyBlock,
  type MeetingAccess,
  type MeetingAreaValue,
  type MeetingCalendarItem,
  type MeetingRsvpValue,
  type MeetingStatusValue,
  type MeetingSyncBadge,
} from "./meeting-model";
import { syncEachOnce, type MeetingFrequencyValue } from "./meeting-series-model";
import type {
  MeetingAreaOption,
  MeetingConflictRow,
  MeetingConflictView,
  MeetingDetail,
  MeetingParticipant,
  MeetingPerson,
  MeetingWarning,
} from "./meeting-types";

// OGS-371 — phần máy chủ của Meeting (server-only; chỉ src/actions/meetings.ts gọi, SAU khi đã kiểm đăng nhập + dữ liệu vào).
//  - Không gian tạo được = đúng các Không gian / space của hộp Tạo việc (listAreaSpaces + formAreaSpaces — 1 Không gian = 1 space), thêm
//    "Khác" khi người tạo có "Sửa việc của mình" ở ít nhất 1 space (người chỉ xem không tạo được).
//  - Đồng bộ Google dùng lại time-block-sync (sự kiện Google + Meet trên lịch của Organizer). Google lỗi → cuộc họp vẫn lưu trong Ogs OS,
//    ghi googleSyncError để màn chi tiết hiện "Lỗi đồng bộ" + Thử lại (không báo thành công giả).
//  - Truy vấn trùng lịch: lịch của Organizer + người tham dự trong Ogs OS (bỏ cuộc họp đã hủy, bỏ lời mời đã Từ chối).
//  - OGS-372: đồng bộ hai chiều qua bảng ghép (src/lib/google/meeting-gsync*.ts) — badge 5 trạng thái, Xung đột, Organizer ngoài chỉ xem.

export const CALENDAR_PATH = "/calendar";

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;

export const MEETING_SELECT = {
  id: true,
  title: true,
  notes: true,
  startAt: true,
  endAt: true,
  userId: true,
  createdById: true,
  spaceId: true,
  isMeeting: true,
  meetingStatus: true,
  meetingArea: true,
  customerId: true,
  brandId: true,
  projectId: true,
  meetingMode: true,
  location: true,
  workingLink: true,
  googleSync: true,
  googleSyncError: true,
  meetUrl: true,
  googleEventId: true,
  googleOwnerId: true,
  user: {
    select: {
      id: true,
      name: true,
      avatarUrl: true,
      googleAccount: { select: { email: true } },
      googleCalendarSync: { select: { appScope: true, googleEmail: true } },
    },
  },
  createdBy: PERSON,
  space: { select: { id: true, name: true } },
  customer: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  attendees: { select: { userId: true, rsvp: true, respondedAt: true, user: PERSON }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
  guests: { select: { email: true, rsvp: true }, orderBy: [{ createdAt: "asc" }, { email: "asc" }] },
  googleMeetingLinks: { select: { userId: true, calendarId: true, syncState: true, lastError: true, externalOrganizer: true } },
  // OGS-413 — chuỗi lặp, nhắc trước, tài liệu chuẩn bị, biên bản + việc cần làm (Task đã xoá mềm → task = null: soft-delete-model).
  seriesId: true,
  reminderMinutes: true,
  meetingMinutes: true,
  series: { select: { id: true, frequency: true, endDate: true } },
  meetingPrepDocs: { select: { id: true, title: true, url: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  meetingActionItems: {
    select: { id: true, content: true, dueDate: true, taskId: true, assignee: PERSON, task: { select: { id: true, taskCode: true, title: true, spaceId: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.TimeBlockSelect;

export type MeetingRow = Prisma.TimeBlockGetPayload<{ select: typeof MEETING_SELECT }>;

const statusOf = (row: Pick<MeetingRow, "meetingStatus">): MeetingStatusValue => row.meetingStatus ?? "SCHEDULED";
const areaOf = (row: Pick<MeetingRow, "meetingArea">): MeetingAreaValue => row.meetingArea ?? MEETING_OTHER_AREA;

/** Cuộc họp chưa hủy (sự kiện thường cũng tính) — cho truy vấn trùng lịch. */
export const NOT_CANCELLED_MEETING: Prisma.TimeBlockWhereInput = {
  OR: [{ isMeeting: false }, { meetingStatus: null }, { meetingStatus: { in: ["SCHEDULED", "DONE"] } }],
};

// ---------- Đọc + quyền ----------

/** Cuộc họp (không phải → null). */
export async function findMeetingRow(id: string): Promise<MeetingRow | null> {
  const row = await db.timeBlock.findUnique({ where: { id }, select: MEETING_SELECT });
  return row && row.isMeeting ? row : null;
}

async function isSpaceMember(spaceId: string | null, userId: string): Promise<boolean> {
  if (!spaceId) return false;
  return (await db.spaceMember.count({ where: { spaceId, userId } })) > 0;
}

/** Dòng ghép Google của Chủ trì (dòng được đẩy lên Google). */
const organizerLink = (row: Pick<MeetingRow, "userId" | "googleMeetingLinks">) => row.googleMeetingLinks.find((l) => l.userId === row.userId) ?? null;

/** Quyền của người xem trên 1 cuộc họp (bảng quyền mục 8). */
export async function accessOf(access: CalendarAccess, row: MeetingRow): Promise<MeetingAccess> {
  const attendeeIds = row.attendees.map((a) => a.userId);
  const direct = row.userId === access.actorId || attendeeIds.includes(access.actorId);
  return meetingAccess({
    actorId: access.actorId,
    organizerId: row.userId,
    attendeeIds,
    status: statusOf(row),
    isAdmin: access.isAdmin,
    // Người tham dự / Organizer không cần tra space.
    spaceMember: direct ? false : await isSpaceMember(row.spaceId, access.actorId),
    readOnly: !!organizerLink(row)?.externalOrganizer,
  });
}

/** Cuộc họp người xem được xem — không có / không được xem → cùng 1 câu (không lộ cuộc họp tồn tại). */
export async function loadViewableMeeting(access: CalendarAccess, id: string): Promise<{ row: MeetingRow; can: MeetingAccess }> {
  const row = await findMeetingRow(id);
  if (!row) throw new ActionError(MEETING_MSG.notFound);
  const can = await accessOf(access, row);
  if (!can.canView) throw new ActionError(MEETING_MSG.notFound);
  return { row, can };
}

const person = (p: { id: string; name: string; avatarUrl?: string | null }): MeetingPerson => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null });
const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

/** Badge đồng bộ Google của cuộc họp (OGS-372) + Chủ trì có cần kết nối lại không. */
function syncOf(
  row: Pick<MeetingRow, "userId" | "googleSync" | "googleSyncError" | "googleMeetingLinks"> & {
    user: { googleAccount: { email: string } | null; googleCalendarSync: { appScope: boolean; googleEmail: string } | null };
  },
): {
  state: MeetingSyncBadge | null;
  reconnect: boolean;
} {
  const link = organizerLink(row);
  const accountEmail = googleConfig() ? (row.user.googleAccount?.email ?? null) : null;
  const reconnect = needsReconnect({ accountEmail, sync: row.user.googleCalendarSync });
  const state = badgeState({
    googleSync: row.googleSync,
    linkState: link?.syncState ?? null,
    organizerConnected: accountEmail !== null,
    organizerCalendarReady: accountEmail !== null && !reconnect,
    isLegacy: link ? isLegacyCalendar(link.calendarId) : false,
    createError: row.googleSyncError,
  });
  return { state, reconnect };
}

export function toMeetingDetail(row: MeetingRow, can: MeetingAccess, actorId: string, conflict: MeetingConflictRow[] | null = null): MeetingDetail {
  const others: MeetingParticipant[] = row.attendees
    .map((a) => ({ ...person(a.user), rsvp: a.rsvp as MeetingRsvpValue, isOrganizer: false }))
    .sort((a, b) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
  const mine = row.attendees.find((a) => a.userId === actorId);
  return {
    id: row.id,
    title: row.title,
    status: statusOf(row),
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    area: areaOf(row),
    space: row.space,
    customer: row.customer,
    brand: row.brand,
    project: row.project,
    organizer: person(row.user),
    createdBy: person(row.createdBy),
    mode: row.meetingMode ?? "ONLINE",
    location: row.location,
    meetUrl: row.meetUrl,
    agenda: row.notes,
    workingLink: row.workingLink,
    google: (() => {
      const link = organizerLink(row);
      const sync = syncOf(row);
      return {
        sync: row.googleSync,
        synced: sync.state === "SYNCED",
        error: link?.lastError ?? row.googleSyncError,
        state: sync.state,
        reconnect: sync.reconnect,
        externalOrganizer: link?.externalOrganizer ?? null,
        conflict: sync.state === "CONFLICT" ? conflict : null,
      };
    })(),
    participants: [{ ...person(row.user), rsvp: "ACCEPTED", isOrganizer: true }, ...others],
    guests: row.guests.map((g) => ({ email: g.email, rsvp: g.rsvp as MeetingRsvpValue })),
    series: row.series ? { id: row.series.id, frequency: row.series.frequency, endDate: row.series.endDate.toISOString().slice(0, 10) } : null,
    reminderMinutes: row.reminderMinutes,
    // Mục 8: tài liệu / biên bản / việc cần làm chỉ Chủ trì và người tham dự xem (thành viên space, Admin không dự họp → rỗng).
    ...visibleNotes(can, {
      prepDocs: row.meetingPrepDocs.map((d) => ({ id: d.id, title: d.title, url: d.url })),
      minutes: row.meetingMinutes,
      actionItems: row.meetingActionItems.map((a) => ({
        id: a.id,
        content: a.content,
        assignee: person(a.assignee),
        dueDate: a.dueDate ? a.dueDate.toISOString().slice(0, 10) : null,
        task: a.task && a.task.spaceId ? { id: a.task.id, code: a.task.taskCode || a.task.title, href: workItemHref(a.task.spaceId, a.task.id) } : null,
      })),
    }),
    me: {
      isOrganizer: can.isOrganizer,
      canEditNotes: can.canEditNotes,
      canViewNotes: can.canViewNotes,
      rsvp: can.isOrganizer ? "ACCEPTED" : ((mine?.rsvp as MeetingRsvpValue | undefined) ?? null),
      canEdit: can.canEdit,
      canCancel: can.canCancel,
      canComplete: can.canComplete,
      canRsvp: can.canRsvp,
    },
  };
}

/** Chi tiết + khung Xung đột (đọc thêm bản OS ↔ Google khi đang xung đột). */
export async function meetingDetailOf(row: MeetingRow, can: MeetingAccess, actorId: string): Promise<MeetingDetail> {
  const conflict = organizerLink(row)?.syncState === "CONFLICT" ? await meetingConflictRows(row.id) : null;
  return toMeetingDetail(row, can, actorId, conflict);
}

// ---------- Không gian ----------

/** Không gian tạo được cuộc họp: "Khác" (cần "Sửa việc của mình" ở ≥ 1 space) + Không gian của hộp Tạo việc (1 space mỗi Không gian). */
export async function meetingAreaOptions(session: AuthSession, access: CalendarAccess): Promise<MeetingAreaOption[]> {
  const actor = await loadAreaActor(session);
  const areas = await Promise.all(
    allowedAreas(actor).map(async (area): Promise<MeetingAreaOption | null> => {
      const space = formAreaSpaces(area, await listAreaSpaces(session, area, actor))[0];
      return space ? { area, spaceId: space.id, spaceName: space.name } : null;
    }),
  );
  const other: MeetingAreaOption[] = canWriteOwn(access, null) ? [{ area: MEETING_OTHER_AREA, spaceId: null, spaceName: null }] : [];
  return [...other, ...areas.filter((a): a is MeetingAreaOption => a !== null)];
}

/** Space của Không gian đã chọn (máy chủ quyết, không nhận space từ trình duyệt). */
export async function resolveMeetingSpace(session: AuthSession, access: CalendarAccess, area: MeetingAreaValue): Promise<string | null> {
  const options = await meetingAreaOptions(session, access);
  const found = options.find((o) => o.area === area);
  if (!found) throw new ActionError(area === MEETING_OTHER_AREA ? MEETING_MSG.noCalendar : MEETING_MSG.noCreate);
  return found.spaceId;
}

/** Khách / nhãn / dự án của cuộc họp Khách hàng: khách thuộc space + người tạo xem được; nhãn của khách; dự án cùng space đã gắn khách. */
export async function resolveMeetingClient(
  session: AuthSession,
  spaceId: string,
  input: { customerId?: string | null; brandId?: string | null; projectId?: string | null },
): Promise<{ customerId: string; brandId: string | null; projectId: string | null }> {
  if (!input.customerId) throw new ActionError(MEETING_MSG.customerRequired);
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id: input.customerId, spaceId }, customerViewWhere(session.user.workScope)] },
    select: { id: true },
  });
  if (!customer) throw new ActionError(MEETING_MSG.customerNotFound);
  const [brand, project] = await Promise.all([
    input.brandId ? db.customerBrand.findFirst({ where: { id: input.brandId, customerId: customer.id }, select: { id: true } }) : null,
    input.projectId
      ? db.spaceProject.findFirst({
          where: { AND: [await readableProjectWhere(session), { id: input.projectId, spaceId, crmCustomerLinks: { some: { customerId: customer.id } } }] },
          select: { id: true },
        })
      : null,
  ]);
  if (input.brandId && !brand) throw new ActionError(MEETING_MSG.brandNotFound);
  if (input.projectId && !project) throw new ActionError(MEETING_MSG.projectNotFound);
  return { customerId: customer.id, brandId: brand?.id ?? null, projectId: project?.id ?? null };
}

// ---------- Người ----------

/**
 * Người chủ trì: mặc định người tạo; người khác cần quyền "Xếp lịch cho người khác" (như tạo sự kiện cho lịch người khác).
 * OGS-413 (Review OGS-371): khi SỬA, `currentOrganizerId` = Chủ trì hiện tại của cuộc họp — bỏ trống / giữ nguyên Chủ trì đó thì không kiểm
 * lại quyền xếp lịch của người đang sửa (quyền theo Chủ trì của cuộc họp); chỉ đổi sang người khác mới cần quyền.
 */
export async function resolveOrganizer(
  access: CalendarAccess,
  organizerId: string | null | undefined,
  currentOrganizerId: string | null = null,
): Promise<string> {
  const fallback = currentOrganizerId ?? access.actorId;
  if (!organizerId || organizerId === fallback) return fallback;
  if (organizerId === access.actorId) return access.actorId;
  if (!canManageUser(access, organizerId)) throw new ActionError(MEETING_MSG.organizerDenied);
  const user = await db.user.findFirst({ where: { id: organizerId, locked: false, ...humanUserWhere() }, select: { id: true } });
  if (!user) throw new ActionError(MEETING_MSG.attendeeNotFound);
  return user.id;
}

/** Người tham dự: người dùng đang hoạt động (không phải tài khoản hệ thống); bỏ Organizer, bỏ trùng. */
export async function resolveMeetingAttendees(ids: readonly string[], organizerId: string): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== organizerId);
  if (wanted.length === 0) return [];
  const users = await db.user.findMany({ where: { id: { in: wanted }, locked: false, ...humanUserWhere() }, select: { id: true } });
  if (users.length !== wanted.length) throw new ActionError(MEETING_MSG.attendeeNotFound);
  return wanted;
}

/** Ô Khách mời bên ngoài: CEO / Quản lý (vai V6.3), không cho agent / MCP. */
export const canInviteGuests = (session: AuthSession): Promise<boolean> => canAssignAnyone(session);

/** Organizer đã kết nối Google (máy chủ bật Google + có tài khoản Google). */
export async function googleConnected(userId: string): Promise<boolean> {
  if (!googleConfig()) return false;
  return (await db.googleAccount.count({ where: { userId } })) > 0;
}

export async function googleConnectedSet(userIds: readonly string[]): Promise<Set<string>> {
  if (!googleConfig() || userIds.length === 0) return new Set();
  const rows = await db.googleAccount.findMany({ where: { userId: { in: [...userIds] } }, select: { userId: true } });
  return new Set(rows.map((r) => r.userId));
}

/** OGS-372: người đã kết nối Google nhưng cần kết nối lại để có lịch "OGS Meeting" (thiếu quyền calendar.app.created / đổi tài khoản). */
export async function googleReconnectSet(userIds: readonly string[]): Promise<Set<string>> {
  if (!googleConfig() || userIds.length === 0) return new Set();
  const rows = await db.googleAccount.findMany({
    where: { userId: { in: [...userIds] } },
    select: { userId: true, email: true, user: { select: { googleCalendarSync: { select: { appScope: true, googleEmail: true } } } } },
  });
  return new Set(rows.filter((r) => needsReconnect({ accountEmail: r.email, sync: r.user.googleCalendarSync })).map((r) => r.userId));
}

/** Người dùng của form: người mời được + người chủ trì chọn được. */
export async function meetingPeople(access: CalendarAccess): Promise<{ people: MeetingPerson[]; organizers: MeetingPerson[] }> {
  const rows = await db.user.findMany({
    where: { OR: [{ locked: false, ...humanUserWhere() }, { id: access.actorId }] },
    select: { id: true, name: true, avatarUrl: true },
  });
  const people = rows.map(person).sort((a, b) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
  const organizers = people.filter((p) => canManageUser(access, p.id));
  return { people, organizers };
}

// ---------- Trùng lịch ----------

/**
 * OGS-413 (Review OGS-371): người được kiểm trùng lịch CHỈ lấy trong danh sách người của form (meetingPeople): người dùng đang hoạt động,
 * không phải tài khoản hệ thống. Chủ trì gửi lên phải là người mình xếp lịch hộ được (không thì dùng chính người gọi). Id lạ bị bỏ — không
 * dò được lịch bận của người ngoài danh sách.
 */
export async function conflictPeople(access: CalendarAccess, organizerId: string | null | undefined, attendeeIds: readonly string[]): Promise<string[]> {
  const organizer = organizerId && canManageUser(access, organizerId) ? organizerId : access.actorId;
  const wanted = [...new Set(attendeeIds)].filter((id) => id !== organizer);
  const users = wanted.length
    ? await db.user.findMany({ where: { id: { in: wanted }, locked: false, ...humanUserWhere() }, select: { id: true } })
    : [];
  const ok = new Set(users.map((u) => u.id));
  return [organizer, ...wanted.filter((id) => ok.has(id))];
}

const CONFLICT_CAP = 300;

/** Lịch trong Ogs OS của Organizer + người tham dự chồng giờ [startAt, endAt) — chỉ giờ, không lộ tên sự kiện. */
export async function loadConflicts(input: { startAt: Date; endAt: Date; people: readonly string[]; excludeId?: string | null }): Promise<MeetingConflictView[]> {
  const people = [...new Set(input.people)];
  if (people.length === 0) return [];
  const rows = await db.timeBlock.findMany({
    where: {
      startAt: { lt: input.endAt },
      endAt: { gt: input.startAt },
      ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
      AND: [NOT_CANCELLED_MEETING, { OR: [{ userId: { in: people } }, { attendees: { some: { userId: { in: people }, rsvp: { not: "DECLINED" } } } }] }],
    },
    select: { id: true, startAt: true, endAt: true, userId: true, attendees: { select: { userId: true, rsvp: true } } },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: CONFLICT_CAP,
  });
  const blocks: BusyBlock[] = rows.map((r) => ({
    id: r.id,
    startAt: r.startAt,
    endAt: r.endAt,
    userId: r.userId,
    attendeeIds: r.attendees.filter((a) => a.rsvp !== "DECLINED").map((a) => a.userId),
  }));
  const conflicts = findMeetingConflicts({ startAt: input.startAt, endAt: input.endAt, excludeId: input.excludeId }, people, blocks);
  if (conflicts.length === 0) return [];
  const users = await db.user.findMany({ where: { id: { in: conflicts.map((c) => c.userId) } }, select: { id: true, name: true, avatarUrl: true } });
  const byId = new Map(users.map((u) => [u.id, person(u)]));
  return conflicts.flatMap((c) => {
    const p = byId.get(c.userId);
    return p ? [{ person: p, busy: c.busy.map((b) => ({ startAt: b.startAt.toISOString(), endAt: b.endAt.toISOString() })) }] : [];
  });
}

// ---------- Google ----------

/** Cuộc họp có event Google cần đụng tới (đang bật đồng bộ, hoặc còn dòng ghép để xoá / cập nhật). */
export const touchesGoogle = (row: Pick<MeetingRow, "googleSync" | "googleMeetingLinks">): boolean => row.googleSync || row.googleMeetingLinks.length > 0;

/**
 * OGS-372: đưa event Google về đúng cuộc họp SAU khi đã ghi Ogs OS (src/lib/google/meeting-gsync-push.ts): tạo trên lịch "OGS Meeting" của
 * Chủ trì / sửa (gộp phần Google vừa sửa, xung đột thì giữ bản OS) / hủy → xoá event. Không ném lỗi; trả cảnh báo cho form (null = ổn).
 */
export async function pushMeetingToGoogle(row: Pick<MeetingRow, "id" | "userId">, opts: PushOptions = {}): Promise<MeetingWarning | null> {
  const state = await pushMeeting(row.id, opts);
  if (state === "ERROR") return "googleSyncFailed";
  if (state === "PENDING") return "googleSyncRetrying";
  if (state === "NOT_CONNECTED") {
    const reconnect = await googleReconnectSet([row.userId]);
    return reconnect.has(row.userId) ? "googleReconnect" : "googleNotConnected";
  }
  return null;
}

/**
 * OGS-413: đồng bộ Google các buổi còn lại của chuỗi (tạo / sửa / hủy cả chuỗi) — chạy nền sau khi trả kết quả, tuần tự, mỗi buổi gọi hàm
 * đồng bộ từng cuộc họp của OGS-372 đúng 1 lần (không có đồng bộ "cả chuỗi" riêng). `onlyTouchingGoogle`: bỏ buổi không có event Google.
 */
export function pushMeetingsInBackground(ids: readonly string[], opts: { onlyTouchingGoogle?: boolean } = {}): void {
  if (ids.length === 0) return;
  after(async () => {
    try {
      let target = [...ids];
      if (opts.onlyTouchingGoogle) {
        const rows = await db.timeBlock.findMany({
          where: { id: { in: target } },
          select: { id: true, googleSync: true, googleMeetingLinks: { select: { userId: true } } },
        });
        target = rows.filter((row) => row.googleSync || row.googleMeetingLinks.length > 0).map((row) => row.id);
      }
      const results = await syncEachOnce(target, (id) => pushMeeting(id));
      for (const [id, result] of results) if (result instanceof Error) console.error("[meetings] đồng bộ Google buổi họp lỗi", id, result);
    } catch (err) {
      console.error("[meetings] đồng bộ Google các buổi họp thất bại", err);
    }
  });
}

// ---------- Thông báo ----------

export interface MeetingNotice {
  userIds: readonly string[];
  heading: string;
  message: string;
  startAt: Date;
}

/** Gửi thông báo (chạy nền, bỏ người làm thao tác). */
export function notifyMeeting(actorId: string, notices: readonly MeetingNotice[]): void {
  const targets = notices.flatMap((n) => [...new Set(n.userIds)].filter((id) => id !== actorId).map((userId) => ({ n, userId })));
  if (targets.length === 0) return;
  after(async () => {
    try {
      await Promise.all(
        targets.map(({ n, userId }) =>
          createNotification({
            userId,
            type: "calendar_block",
            title: n.heading,
            message: n.message.slice(0, 500),
            link: `${CALENDAR_PATH}?date=${vnYmd(n.startAt)}`,
          }),
        ),
      );
    } catch (err) {
      console.error("[meetings] gửi thông báo thất bại", err);
    }
  });
}

export const rangeText = (row: { startAt: Date; endAt: Date }) => formatBlockRange(row.startAt, row.endAt);

// i18n-ignore — câu trong thông báo (tiếng Việt như các thông báo cuộc họp khác)
const REPEAT_TEXT: Readonly<Record<MeetingFrequencyValue, string>> = { DAILY: "hằng ngày", WEEKLY: "hằng tuần", MONTHLY: "hằng tháng" };

/** OGS-413: "lặp hằng tuần tới 31/01/2027 · 5 buổi" (thông báo tạo chuỗi). */
export function seriesText(frequency: MeetingFrequencyValue | "NONE", until: string, count: number): string {
  if (frequency === "NONE") return "";
  return `lặp ${REPEAT_TEXT[frequency]} tới ${until.slice(8, 10)}/${until.slice(5, 7)}/${until.slice(0, 4)} · ${count} buổi`;
}

// ---------- Lịch ----------

const LIST_CAP = 500;

/** Cuộc họp của người xem (Organizer / người tham dự) bắt đầu trong các ngày [from, to] giờ VN — chip Họp trên lịch Công việc V3. */
export async function listMeetingsFor(actorId: string, from: Ymd, to: Ymd): Promise<MeetingCalendarItem[]> {
  const rows = await db.timeBlock.findMany({
    where: {
      isMeeting: true,
      startAt: { gte: vnInstant(from, 0), lt: vnInstant(addDays(to, 1), 0) },
      OR: [{ userId: actorId }, { attendees: { some: { userId: actorId } } }],
    },
    select: {
      id: true,
      title: true,
      startAt: true,
      endAt: true,
      userId: true,
      meetingStatus: true,
      googleSync: true,
      googleSyncError: true,
      attendees: { where: { userId: actorId }, select: { rsvp: true } },
      googleMeetingLinks: { select: { userId: true, calendarId: true, syncState: true, lastError: true, externalOrganizer: true } },
      user: { select: { googleAccount: { select: { email: true } }, googleCalendarSync: { select: { appScope: true, googleEmail: true } } } },
    },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: LIST_CAP,
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    startAt: r.startAt.toISOString(),
    endAt: r.endAt.toISOString(),
    status: r.meetingStatus ?? "SCHEDULED",
    myRsvp: r.userId === actorId ? null : ((r.attendees[0]?.rsvp as MeetingRsvpValue | undefined) ?? null),
    sync: syncOf(r).state,
  }));
}

