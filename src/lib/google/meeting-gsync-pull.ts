import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { agendaFromDescription } from "@/lib/meetings/meeting-guest-preview";
import { GoogleApiError, listInstancesPage, listSyncPage } from "./calendar-api";
import {
  FULL_RESYNC_MS,
  importable,
  instanceWindow,
  nextPeople,
  osPatchFrom,
  parseEvent,
  parseSnapshot,
  planMerge,
  rsvpChanges,
  rsvpMap,
  UNTITLED,
  type ParsedEvent,
  type SyncSnapshot,
} from "./meeting-gsync-model";
import {
  applyGooglePatch,
  cancelFromGoogle,
  describeFailure,
  isOwnLink,
  loadSyncMeeting,
  meetingCalendar,
  osFieldsOf,
  usersByEmail,
  withLock,
  type SyncLink,
} from "./meeting-gsync-core";
import { markPending, pushMeeting, reconcileOwn, saveFailure } from "./meeting-gsync-push";

// OGS-372 — đọc phần thay đổi trên lịch "OGS Meeting" của 1 người → Meeting (Google → OS). CHỈ lịch OS tạo; không đọc lịch chính / cá nhân.
// Theo guide "Synchronize resources efficiently" của Google Calendar API:
//  - Có syncToken → events.list chỉ trả phần thay đổi; không có (lần đầu, 410, đối soát 24 giờ) → đọc toàn bộ lịch, lấy nextSyncToken ở
//    trang cuối. syncToken chỉ lưu khi đọc hết mọi trang → lỗi giữa chừng thì lần sau đọc lại từ token cũ (mọi bước đều chạy lại an toàn).
//  - 410 Gone → xoá syncToken, đọc lại toàn bộ, đối chiếu bằng bảng ghép → không tạo trùng.
//  - Đọc từng trang 100 event, xử lý xong trang mới đọc trang sau (không nạp hết vào RAM).
// Mỗi event:
//  - Có trong bảng ghép: etag trùng (event mình vừa đẩy) → bỏ qua; status cancelled → Meeting Đã hủy (giữ lịch sử, giữ dòng ghép); còn lại
//    → so 3 bên (reconcileOwn) — Organizer là người ngoài → chỉ nhận từ Google.
//  - Chưa có: có dấu ogsMeetingId (event OS tạo) → chỉ ghép lại, KHÔNG tạo Meeting mới (chặn vòng lặp); cùng iCalUID (+ giờ gốc của buổi)
//    đã ghép ở lịch người OGS khác → gộp vào Meeting đó, người này thành người tham dự; còn lại → tạo Meeting (Chủ trì = chủ lịch).
//  - Event gốc của chuỗi lặp → đọc các buổi trong 90 ngày tới (events.instances), mỗi buổi 1 Meeting, ghép theo id buổi
//    (= recurringEventId + originalStartTime). Buổi biến mất khỏi chuỗi / chuỗi bị hủy → Meeting của buổi đó Đã hủy.

const PAGE_SIZE = 100;
const CALENDAR_GONE = "Lịch OGS Meeting đã bị xoá trên Google — cuộc họp do người ngoài tổ chức không được tạo lại";
const MAX_PAGES = 50;

interface PullContext {
  userId: string;
  token: string;
  calendarId: string;
  ownerEmails: string[];
  now: Date;
}

export type PullResult = "ok" | "skipped" | "error";

/** Đọc phần thay đổi trên lịch "OGS Meeting" của `userId`. Không ném lỗi. */
export async function pullMeetingCalendar(userId: string, opts: { full?: boolean } = {}): Promise<PullResult> {
  try {
    const target = await meetingCalendar(userId);
    if (!target.ok) return "skipped";
    const sync = await db.googleCalendarSync.findUnique({ where: { userId } });
    if (!sync || sync.calendarId !== target.calendarId) return "skipped";
    const now = new Date();
    const full = opts.full || !sync.syncToken || !sync.lastFullSyncAt || now.getTime() - sync.lastFullSyncAt.getTime() > FULL_RESYNC_MS;
    const ctx: PullContext = { userId, token: target.token, calendarId: target.calendarId, ownerEmails: target.ownerEmails, now };
    let result = await readAll(ctx, full ? null : sync.syncToken);
    if (result === "gone") {
      // syncToken hết hạn → xoá, đọc lại toàn bộ.
      await db.googleCalendarSync.updateMany({ where: { userId }, data: { syncToken: null } });
      result = await readAll(ctx, null);
    }
    if (result === "calendar-gone") {
      // Người dùng đã xoá lịch "OGS Meeting" trên Google → bỏ lịch + bảng ghép trên lịch đó; lần sau tạo lịch mới, Meeting của OS đẩy lại.
      // Họp do người ngoài tổ chức: GIỮ dòng ghép, chuyển badge Lỗi (kèm lý do) — bỏ ghép thì vòng nền coi là "thiếu event", tạo event mới và mời lại
      // chính Organizer ngoài (lời mời trùng). OS không phải nơi tổ chức họp đó nên không tạo lại.
      await db.googleMeetingLink.deleteMany({ where: { calendarId: target.calendarId, externalOrganizer: null } });
      await db.googleMeetingLink.updateMany({
        where: { calendarId: target.calendarId, externalOrganizer: { not: null } },
        data: { syncState: "ERROR", lastError: CALENDAR_GONE, nextRetryAt: null },
      });
      await db.googleCalendarSync.updateMany({ where: { userId, calendarId: target.calendarId }, data: { calendarId: null, syncToken: null, lastFullSyncAt: null } });
      return "error";
    }
    if (typeof result !== "object") return "error";
    await db.googleCalendarSync.updateMany({
      where: { userId, calendarId: target.calendarId },
      data: {
        syncToken: result.nextSyncToken,
        lastIncrementalAt: now,
        ...(result.full ? { lastFullSyncAt: now } : {}),
        lastError: null,
      },
    });
    return "ok";
  } catch (err) {
    console.error("[gcal-meeting] đọc lịch OGS Meeting thất bại", userId, err);
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    await db.googleCalendarSync.updateMany({ where: { userId }, data: { lastError: message } }).catch(() => undefined);
    return "error";
  }
}

async function readAll(ctx: PullContext, syncToken: string | null): Promise<{ nextSyncToken: string | null; full: boolean } | "gone" | "calendar-gone"> {
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    let json: Record<string, unknown> | null;
    try {
      json = await listSyncPage(ctx.token, ctx.calendarId, { syncToken, pageToken, maxResults: PAGE_SIZE });
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 410 && syncToken) return "gone";
      if (err instanceof GoogleApiError && err.status === 404) return "calendar-gone";
      throw err;
    }
    const items = Array.isArray(json?.items) ? json.items : [];
    for (const raw of items) {
      try {
        await handleEvent(ctx, raw);
      } catch (err) {
        console.error("[gcal-meeting] xử lý 1 event Google thất bại", ctx.userId, err);
      }
    }
    pageToken = typeof json?.nextPageToken === "string" ? json.nextPageToken : null;
    if (!pageToken) {
      const next = typeof json?.nextSyncToken === "string" ? json.nextSyncToken : null;
      return { nextSyncToken: next, full: syncToken === null };
    }
  }
  // Quá nhiều trang: giữ syncToken cũ, lần sau đọc tiếp.
  console.warn("[gcal-meeting] lịch OGS Meeting quá nhiều thay đổi — đọc tiếp lần sau", ctx.userId);
  return { nextSyncToken: syncToken, full: false };
}

async function findLink(calendarId: string, eventId: string): Promise<SyncLink | null> {
  return db.googleMeetingLink.findUnique({ where: { calendarId_eventId: { calendarId, eventId } } });
}

async function handleEvent(ctx: PullContext, raw: unknown): Promise<void> {
  const ev = parseEvent(raw, ctx.ownerEmails);
  if (!ev) return;
  if (ev.isRecurringMaster) return expandSeries(ctx, ev);
  const link = await findLink(ctx.calendarId, ev.id);
  if (link) return applyToLinked(ctx, link, ev);
  return importEvent(ctx, ev);
}

// ---------- Event đã ghép ----------

async function applyToLinked(ctx: PullContext, link: SyncLink, ev: ParsedEvent): Promise<void> {
  if (ev.etag && ev.etag === link.etag) return; // chính event mình vừa đẩy / chưa đổi
  const m = await loadSyncMeeting(link.meetingId);
  if (!m) return;
  if (link.userId !== m.userId) {
    // Bản sao trên lịch người OGS khác (chống trùng) — chỉ nhớ etag; nội dung lấy từ event của Chủ trì.
    await db.googleMeetingLink.updateMany({ where: { id: link.id }, data: { etag: ev.etag, googleUpdatedAt: ev.updated } });
    return;
  }
  if (ev.status === "cancelled") {
    await cancelFromGoogle(m.id);
    await db.googleMeetingLink.updateMany({
      where: { id: link.id },
      data: { etag: ev.etag, googleUpdatedAt: ev.updated, syncState: "SYNCED", lastError: null, retryCount: 0, nextRetryAt: null, conflict: Prisma.DbNull },
    });
    return;
  }
  if (!isOwnLink(link)) return applyReadOnly(link, ev);
  await withLock(
    `gcal:meeting:v1:push:${m.id}`,
    120,
    async () => {
      const fresh = await loadSyncMeeting(m.id);
      const current = fresh?.googleMeetingLinks.find((l) => l.id === link.id);
      if (!fresh || !current || (ev.etag && ev.etag === current.etag)) return;
      try {
        const result = await reconcileOwn(fresh, current, ev, ctx, {});
        // 412 (Google vừa sửa tiếp) → hẹn lượt đẩy đọc lại event mới nhất.
        if (result === "RETRY") await saveFailure(current, { kind: "retry", message: "Google vừa sửa event — sẽ đồng bộ lại" });
      } catch (err) {
        // syncToken vẫn đi tiếp → hẹn thử lại trên dòng ghép (lượt đẩy đọc lại event, không mất thay đổi phía Google).
        console.error("[gcal-meeting] gộp thay đổi Google thất bại", m.id, err);
        await saveFailure(current, describeFailure(err));
      }
    },
    // Lượt đẩy đang chạy cho đúng Meeting này (syncToken vẫn đi tiếp) → hẹn lượt đẩy sau đọc lại event mới nhất, không bỏ sót thay đổi Google.
    () => markPending(m.id).then(() => undefined),
  );
}

/** Organizer là người ngoài: Google là nguồn — lấy mọi trường Google đổi + RSVP; người OGS không sửa được trường nào. */
async function applyReadOnly(link: SyncLink, ev: ParsedEvent): Promise<void> {
  if (!ev.fields) return;
  const m = await loadSyncMeeting(link.meetingId);
  if (!m) return;
  const snapshot = parseSnapshot(link.lastSyncedSnapshot);
  const allDay = ev.allDay;
  const plan = planMerge(snapshot, osFieldsOf(m, allDay), ev.fields);
  const fields = snapshot ? [...plan.toOs, ...plan.conflicts] : [...plan.toGoogle];
  const googleRsvp = rsvpMap(ev.attendees);
  const changes = snapshot ? rsvpChanges(snapshot.rsvp, googleRsvp) : googleRsvp;
  await applyGooglePatch(m, osPatchFrom(fields, ev.fields, agendaFromDescription), { changes, all: googleRsvp });
  const after = (await loadSyncMeeting(m.id)) ?? m;
  const next: SyncSnapshot = { os: osFieldsOf(after, allDay), google: ev.fields, rsvp: googleRsvp, own: false };
  await db.googleMeetingLink.updateMany({
    where: { id: link.id },
    data: {
      etag: ev.etag,
      googleUpdatedAt: ev.updated,
      lastSyncedSnapshot: next as unknown as Prisma.InputJsonValue,
      syncState: "SYNCED",
      lastError: null,
      externalOrganizer: ev.organizerSelf ? link.externalOrganizer : (ev.organizerEmail ?? link.externalOrganizer),
    },
  });
}

// ---------- Event mới ----------

async function importEvent(ctx: PullContext, ev: ParsedEvent): Promise<void> {
  if (ev.status === "cancelled") return;
  if (ev.ogsMeetingId) return adoptOsEvent(ctx, ev);
  if (!ev.fields || !ev.startAt || !ev.endAt || !importable(ev, ctx.now)) return;
  if (ev.iCalUID) {
    const twin = await db.googleMeetingLink.findFirst({
      where: { iCalUid: ev.iCalUID, originalStartTime: ev.originalStartTime, calendarId: { not: ctx.calendarId } },
      select: { meetingId: true },
      orderBy: { createdAt: "asc" },
    });
    if (twin) return joinExisting(ctx, twin.meetingId, ev);
  }
  await createFromGoogle(ctx, ev);
}

/** Event mang dấu Meeting của OS (chặn vòng lặp): chỉ ghép lại khi đó là Meeting của chính chủ lịch mà chưa ghép (lần tạo trước lỗi giữa chừng). */
async function adoptOsEvent(ctx: PullContext, ev: ParsedEvent): Promise<void> {
  const m = ev.ogsMeetingId ? await loadSyncMeeting(ev.ogsMeetingId) : null;
  if (!m || m.userId !== ctx.userId || m.googleMeetingLinks.some((l) => l.userId === ctx.userId)) return;
  await db.googleMeetingLink
    .create({
      data: {
        meetingId: m.id,
        userId: ctx.userId,
        calendarId: ctx.calendarId,
        eventId: ev.id,
        iCalUid: ev.iCalUID,
        recurringEventId: ev.recurringEventId,
        originalStartTime: ev.originalStartTime,
        syncState: "PENDING",
      },
    })
    .catch((err: unknown) => {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    });
  // Chưa có bản đã khớp → lượt đẩy coi OS là nguồn.
  await pushMeeting(m.id);
}

/** Cùng event (iCalUID) đã là Meeting nhờ lịch người OGS khác → gộp: người này thành người tham dự, ghép bản sao của họ. */
async function joinExisting(ctx: PullContext, meetingId: string, ev: ParsedEvent): Promise<void> {
  const m = await loadSyncMeeting(meetingId);
  if (!m || !ev.fields) return;
  const self = ev.attendees.find((a) => a.self || ctx.ownerEmails.includes(a.email));
  const snapshot: SyncSnapshot = { os: ev.fields, google: ev.fields, rsvp: rsvpMap(ev.attendees), own: false };
  try {
    await db.$transaction(async (tx) => {
      await tx.googleMeetingLink.create({
        data: {
          meetingId,
          userId: ctx.userId,
          calendarId: ctx.calendarId,
          eventId: ev.id,
          iCalUid: ev.iCalUID,
          recurringEventId: ev.recurringEventId,
          originalStartTime: ev.originalStartTime,
          etag: ev.etag,
          googleUpdatedAt: ev.updated,
          lastSyncedSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          syncState: "SYNCED",
        },
      });
      if (ctx.userId !== m.userId && !m.attendees.some((a) => a.userId === ctx.userId)) {
        await tx.timeBlockAttendee.create({ data: { blockId: meetingId, userId: ctx.userId, rsvp: self?.rsvp ?? "PENDING" } });
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
}

const isHttp = (value: string) => /^https?:\/\/\S+$/i.test(value);

/** Tạo Meeting từ event Google (Chủ trì = chủ lịch, Không gian "Khác", bật đồng bộ). */
async function createFromGoogle(ctx: PullContext, ev: ParsedEvent): Promise<void> {
  const { fields, startAt, endAt } = ev;
  if (!fields || !startAt || !endAt || endAt.getTime() <= startAt.getTime()) return;
  const googleRsvp = rsvpMap(ev.attendees);
  const external = ev.organizerSelf ? null : ev.organizerEmail;
  const emails = [...fields.attendees, ...(external ? [external] : [])];
  const userByEmail = await usersByEmail(emails);
  const people = nextPeople({
    googleEmails: emails,
    googleRsvp: external ? { ...googleRsvp, [external]: "ACCEPTED" } : googleRsvp,
    userByEmail,
    organizerId: ctx.userId,
    current: [],
    currentGuests: [],
  });
  const location = fields.location.slice(0, 500) || null;
  const snapshot: SyncSnapshot = { os: fields, google: fields, rsvp: googleRsvp, own: ev.organizerSelf };
  let meetingId: string;
  try {
    meetingId = await db.$transaction(async (tx) => {
      const block = await tx.timeBlock.create({
        data: {
          isMeeting: true,
          meetingStatus: "SCHEDULED",
          meetingArea: null,
          spaceId: null,
          userId: ctx.userId,
          createdById: ctx.userId,
          title: (fields.title.trim() || UNTITLED).slice(0, 200),
          notes: agendaFromDescription(fields.description).slice(0, 2000) || null,
          startAt,
          endAt,
          meetingMode: ev.meetUrl || (location && isHttp(location)) || !location ? "ONLINE" : "OFFLINE",
          location,
          meetUrl: ev.meetUrl,
          googleSync: true,
          googleEventId: ev.id,
          googleOwnerId: ctx.userId,
          attendees: { create: people.attendees.slice(0, 50).map((a) => ({ userId: a.userId, rsvp: a.rsvp })) },
          guests: { create: people.guests.slice(0, 20).map((g) => ({ email: g.email, rsvp: g.rsvp })) },
        },
        select: { id: true },
      });
      await tx.googleMeetingLink.create({
        data: {
          meetingId: block.id,
          userId: ctx.userId,
          calendarId: ctx.calendarId,
          eventId: ev.id,
          iCalUid: ev.iCalUID,
          recurringEventId: ev.recurringEventId,
          originalStartTime: ev.originalStartTime,
          etag: ev.etag,
          googleUpdatedAt: ev.updated,
          lastSyncedSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          syncState: "SYNCED",
          externalOrganizer: external,
        },
      });
      return block.id;
    });
  } catch (err) {
    // Lượt khác vừa ghép cùng event → bỏ (không tạo trùng).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
  // Bản OS của Meeting vừa tạo (mô tả có dòng link Ogs OS…) → mốc so cho lần sau.
  const m = await loadSyncMeeting(meetingId);
  if (!m) return;
  const next: SyncSnapshot = { ...snapshot, os: osFieldsOf(m, ev.allDay) };
  await db.googleMeetingLink.updateMany({ where: { meetingId, userId: ctx.userId }, data: { lastSyncedSnapshot: next as unknown as Prisma.InputJsonValue } });
}

// ---------- Chuỗi lặp ----------

async function expandSeries(ctx: PullContext, master: ParsedEvent): Promise<void> {
  if (master.status === "cancelled") {
    const links = await db.googleMeetingLink.findMany({ where: { calendarId: ctx.calendarId, recurringEventId: master.id }, select: { meetingId: true } });
    for (const l of links) await cancelFromGoogle(l.meetingId);
    return;
  }
  const window = instanceWindow(ctx.now);
  const seen = new Set<string>();
  let pageToken: string | null = null;
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    let json: Record<string, unknown> | null;
    try {
      json = await listInstancesPage(ctx.token, ctx.calendarId, master.id, { ...window, pageToken, maxResults: PAGE_SIZE });
    } catch (err) {
      if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) return;
      throw err;
    }
    for (const raw of Array.isArray(json?.items) ? json.items : []) {
      const ev = parseEvent(raw, ctx.ownerEmails);
      if (!ev) continue;
      seen.add(ev.id);
      try {
        const link = await findLink(ctx.calendarId, ev.id);
        if (link) await applyToLinked(ctx, link, ev);
        else await importEvent(ctx, { ...ev, recurringEventId: ev.recurringEventId ?? master.id });
      } catch (err) {
        console.error("[gcal-meeting] xử lý 1 buổi họp lặp thất bại", ctx.userId, err);
      }
    }
    pageToken = typeof json?.nextPageToken === "string" ? json.nextPageToken : null;
    if (!pageToken) {
      complete = true;
      break;
    }
  }
  if (!complete) return;
  // Buổi đã ghép trong khung 90 ngày nhưng không còn trong chuỗi (đổi luật lặp / xoá buổi) → Meeting của buổi đó Đã hủy.
  const links = await db.googleMeetingLink.findMany({
    where: {
      calendarId: ctx.calendarId,
      recurringEventId: master.id,
      meeting: { startAt: { gte: new Date(window.timeMin), lt: new Date(window.timeMax) }, meetingStatus: "SCHEDULED" },
    },
    select: { meetingId: true, eventId: true },
  });
  for (const l of links) if (!seen.has(l.eventId)) await cancelFromGoogle(l.meetingId);
}
