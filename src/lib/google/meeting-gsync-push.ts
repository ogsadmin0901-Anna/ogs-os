import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { agendaFromDescription, agendaMasked } from "@/lib/meetings/meeting-guest-preview";
import {
  deleteCalendarEvent,
  getCalendarEvent,
  GoogleApiError,
  insertCalendarEvent,
  patchCalendarEvent,
} from "./calendar-api";
import {
  afterFailure,
  apiCalendarId,
  conflictInfo,
  eventPatchBody,
  guardMaskedDescription,
  isLegacyCalendar,
  newEventBody,
  normalizePlan,
  notifyOnPush,
  osEventId,
  osPatchFrom,
  parseConflict,
  parseEvent,
  parseSnapshot,
  planMerge,
  rsvpChanges,
  rsvpMap,
  sameField,
  SYNC_FIELDS,
  type ParsedEvent,
  type SyncField,
  type SyncSnapshot,
  type SyncStateValue,
} from "./meeting-gsync-model";
import {
  applyGooglePatch,
  cancelFromGoogle,
  describeFailure,
  isOwnLink,
  loadSyncMeeting,
  meetingCalendar,
  osFieldsOf,
  ownerToken,
  sha256,
  withLock,
  type SyncLink,
  type SyncMeeting,
} from "./meeting-gsync-core";

// OGS-372 — đẩy Meeting OS → Google (và gộp phần Google vừa sửa) cho DÒNG GHÉP CỦA CHỦ TRÌ. Sơ đồ: docs/google-meet/MEETING-SYNC.md.
//  - Họp mới: event trên lịch "OGS Meeting" của Chủ trì, id event cố định theo Meeting + lịch (thử lại → Google báo 409 → dùng lại event đó,
//    không tạo event thứ 2). Người được mời nằm trong chính event → Google gửi đúng 1 lời mời; không tạo event trên lịch người tham dự.
//  - Event cũ OGS-371 trên lịch chính ("primary:<chủ lịch>"): chỉ OS → Google như trước (không đọc lịch chính).
//  - Event trên "OGS Meeting": đọc event → so 3 bên (meeting-gsync-model.ts) → Google-only lấy về OS, OS-only đẩy lên (PATCH If-Match etag —
//    Google vừa sửa thì 412, đọc lại), cùng trường 2 phía → Xung đột (giữ bản OS, chờ Chủ trì chọn).
//  - Google đã hủy event → Meeting Đã hủy, giữ dòng ghép, không tạo lại.
//  - Lỗi: 429 / 5xx / mạng → Chờ đồng bộ + hẹn thử lại (1, 2, 4, 8, 16 phút), quá 5 lần → Lỗi; 401 / mất kết nối → Chưa kết nối.
//  - Mỗi Meeting 1 lượt đẩy tại 1 thời điểm (khoá Redis) — lưu từ form và vòng nền không đẩy chồng.

const LOCK_TTL_SECONDS = 120;
const LOCK_WAIT_MS = 8_000;
const MEET_POLL_TRIES = 3;
const MEET_POLL_MS = 700;

export type PushOutcome = SyncStateValue | "OFF";

export interface PushOptions {
  /** Thử lại (Chủ trì bấm): xoá đếm lỗi, đẩy ngay. */
  force?: boolean;
  /** Chủ trì chọn "Giữ bản OS" khi xung đột: đẩy bản OS cho mọi trường khác nhau. */
  keepOs?: boolean;
}

const lockKey = (meetingId: string) => `gcal:meeting:v1:push:${meetingId}`;

/** Đẩy 1 Meeting lên Google. Không ném lỗi: lỗi ghi vào dòng ghép (badge), trả trạng thái sau cùng. */
export function pushMeeting(meetingId: string, opts: PushOptions = {}): Promise<PushOutcome> {
  // Lượt đọc Google đang gộp đúng Meeting này (vài giây) → chờ rồi đẩy, để bản vừa lưu luôn được đẩy.
  return withLock(lockKey(meetingId), LOCK_TTL_SECONDS, () => pushLocked(meetingId, opts), () => markPending(meetingId), { waitMs: LOCK_WAIT_MS });
}

/** Lượt khác đang đồng bộ Meeting này → hẹn vòng nền đẩy lại (thay đổi vừa lưu / thay đổi Google vừa đọc không bị bỏ sót). */
export async function markPending(meetingId: string): Promise<PushOutcome> {
  const m = await db.timeBlock.findUnique({ where: { id: meetingId }, select: { userId: true } });
  if (m) {
    await db.googleMeetingLink.updateMany({
      // Dòng ghép của họp do người ngoài tổ chức không bao giờ được đẩy → không chuyển sang Chờ đồng bộ (sẽ kẹt mãi ở trạng thái đó).
      where: { meetingId, userId: m.userId, externalOrganizer: null, syncState: { in: ["SYNCED", "ERROR"] } },
      data: { syncState: "PENDING", nextRetryAt: new Date() },
    });
  }
  return "PENDING";
}

async function pushLocked(meetingId: string, opts: PushOptions): Promise<PushOutcome> {
  const m = await loadSyncMeeting(meetingId);
  if (!m) return "OFF";
  const status = m.meetingStatus ?? "SCHEDULED";
  const own = m.googleMeetingLinks.filter(isOwnLink);
  if (!m.googleSync || status === "CANCELLED") {
    await removeEvents(m, own, status === "CANCELLED");
    return m.googleSync ? "SYNCED" : "OFF";
  }
  // Đổi Chủ trì → bỏ event trên lịch Chủ trì cũ (người được mời nhận thư hủy), tạo lại trên lịch Chủ trì mới.
  const stale = own.filter((l) => l.userId !== m.userId);
  if (stale.length) await removeEvents(m, stale, false);
  let link = m.googleMeetingLinks.find((l) => l.userId === m.userId) ?? null;
  if (link?.externalOrganizer) return link.syncState; // Organizer là người ngoài → chỉ nhận từ Google.
  if (link && !isOwnLink(link)) {
    // Bản sao của người vừa thành Chủ trì (chống trùng) — không sửa được event đó → bỏ ghép, tạo event của Chủ trì.
    await db.googleMeetingLink.deleteMany({ where: { id: link.id } });
    link = null;
  }
  if (link && isLegacyCalendar(link.calendarId)) return pushLegacy(m, link, opts);
  return pushToMeetingCalendar(m, link, opts);
}

// ---------- Xoá ----------

/** Xoá event Google của các dòng ghép (người được mời nhận thư hủy). Hủy → giữ dòng ghép; tắt đồng bộ / đổi Chủ trì → bỏ dòng ghép. */
async function removeEvents(m: SyncMeeting, links: readonly SyncLink[], keepLinks: boolean): Promise<void> {
  for (const link of links) {
    try {
      const token = await ownerToken(link.userId);
      if (!token) {
        await saveFailure(link, { kind: "auth", message: "Chủ trì chưa kết nối Google" });
        continue;
      }
      await deleteCalendarEvent(token, apiCalendarId(link.calendarId), link.eventId, "all");
      if (keepLinks) {
        await db.googleMeetingLink.updateMany({
          where: { id: link.id },
          data: { syncState: "SYNCED", lastError: null, retryCount: 0, nextRetryAt: null, conflict: Prisma.DbNull },
        });
      } else {
        await db.googleMeetingLink.deleteMany({ where: { id: link.id } });
      }
    } catch (err) {
      console.error("[gcal-meeting] xoá event Google thất bại", m.id, err);
      await saveFailure(link, describeFailure(err));
    }
  }
  if (!keepLinks && links.length && !m.googleSync) {
    await db.timeBlock.updateMany({ where: { id: m.id }, data: { googleEventId: null, googleOwnerId: null, meetUrl: null, googleSyncError: null } });
  }
}

// ---------- Event cũ trên lịch chính ----------

async function pushLegacy(m: SyncMeeting, link: SyncLink, opts: PushOptions): Promise<PushOutcome> {
  try {
    const token = await ownerToken(link.userId);
    if (!token) return saveFailure(link, { kind: "auth", message: "Chủ trì chưa kết nối Google" });
    const snapshot = parseSnapshot(link.lastSyncedSnapshot);
    const fields = osFieldsOf(m, false);
    const changed = SYNC_FIELDS.filter((f) => opts.force || !snapshot || !sameField(f, fields, snapshot.os));
    if (changed.length === 0) return saveSynced(m, link, { snapshot, etag: link.etag, updated: link.googleUpdatedAt });
    const body = eventPatchBody(fields, changed, { meetingId: m.id, current: [] });
    const raw = await patchCalendarEvent(token, "primary", link.eventId, body, { sendUpdates: notifyOnPush(changed) ? "all" : "none" });
    if (!raw) {
      // Event cũ đã bị xoá bên Google → bỏ ghép, tạo event mới trên lịch "OGS Meeting" (như OGS-371 tạo lại).
      await db.googleMeetingLink.deleteMany({ where: { id: link.id } });
      return pushToMeetingCalendar(m, null, opts);
    }
    const ev = parseEvent(raw, []);
    const next: SyncSnapshot = { os: fields, google: ev?.fields ?? fields, rsvp: snapshot?.rsvp ?? {}, own: true };
    return saveSynced(m, link, { snapshot: next, etag: ev?.etag ?? null, updated: ev?.updated ?? null, meetUrl: ev?.meetUrl ?? null });
  } catch (err) {
    console.error("[gcal-meeting] cập nhật event cũ thất bại", m.id, err);
    return saveFailure(link, describeFailure(err));
  }
}

// ---------- Lịch "OGS Meeting" ----------

async function pushToMeetingCalendar(meeting: SyncMeeting, existing: SyncLink | null, opts: PushOptions): Promise<PushOutcome> {
  let m = meeting;
  let link = existing;
  try {
    const target = await meetingCalendar(m.userId);
    if (!target.ok) {
      if (link) await saveFailure(link, { kind: "auth", message: target.reason === "reconnect" ? RECONNECT : NOT_CONNECTED });
      return "NOT_CONNECTED";
    }
    if (!link) link = await createPendingLink(m, target.calendarId);
    if (link.calendarId !== target.calendarId) {
      // Lịch "OGS Meeting" đã đổi (người dùng xoá lịch / đổi tài khoản) → ghép lại trên lịch mới.
      await db.googleMeetingLink.deleteMany({ where: { id: link.id } });
      link = await createPendingLink(m, target.calendarId);
    }
    if (opts.force && link.syncState !== "CONFLICT") {
      await db.googleMeetingLink.updateMany({ where: { id: link.id }, data: { retryCount: 0, nextRetryAt: null } });
      link = { ...link, retryCount: 0 };
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = await getCalendarEvent(target.token, target.calendarId, link.eventId);
      const ev = raw ? parseEvent(raw, target.ownerEmails) : null;
      if (!ev || (ev.status === "cancelled" && link.etag === null)) {
        if (link.etag !== null && !ev) {
          // Event đã từng có rồi bị xoá hẳn bên Google → như Google hủy.
          await cancelFromGoogle(m.id);
          return saveSynced(m, link, { snapshot: parseSnapshot(link.lastSyncedSnapshot), etag: link.etag, updated: link.googleUpdatedAt });
        }
        return await createEvent(m, link, target, ev);
      }
      if (ev.status === "cancelled") {
        await cancelFromGoogle(m.id);
        return saveSynced(m, link, { snapshot: parseSnapshot(link.lastSyncedSnapshot), etag: ev.etag, updated: ev.updated });
      }
      const result = await reconcileOwn(m, link, ev, target, opts);
      if (result !== "RETRY") return result;
      // 412: Google vừa sửa event giữa lúc đọc và ghi → đọc lại, so lại 1 lần.
      const fresh = await loadSyncMeeting(m.id);
      if (!fresh) return "OFF";
      m = fresh;
      const linkId: string = link.id;
      link = fresh.googleMeetingLinks.find((l) => l.id === linkId) ?? link;
    }
    return saveFailure(link, { kind: "retry", message: "Google vừa sửa event — sẽ đồng bộ lại" });
  } catch (err) {
    console.error("[gcal-meeting] đẩy cuộc họp lên Google thất bại", m.id, err);
    if (link) return saveFailure(link, describeFailure(err));
    const failure = describeFailure(err);
    await db.timeBlock.updateMany({ where: { id: m.id }, data: { googleSyncError: failure.message } }).catch(() => undefined);
    return failure.kind === "auth" ? "NOT_CONNECTED" : "ERROR";
  }
}

const NOT_CONNECTED = "Chủ trì chưa kết nối Google";
const RECONNECT = "Cần kết nối lại Google để đồng bộ lịch OGS Meeting";

/** Dòng ghép trước khi tạo event (id event đã biết trước) → lỗi giữa chừng vẫn có chỗ ghi trạng thái / thử lại. */
async function createPendingLink(m: SyncMeeting, calendarId: string): Promise<SyncLink> {
  const eventId = osEventId(sha256(`${m.id}|${calendarId}`));
  try {
    return await db.googleMeetingLink.create({ data: { meetingId: m.id, userId: m.userId, calendarId, eventId, syncState: "PENDING" } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const found = await db.googleMeetingLink.findFirst({ where: { OR: [{ meetingId: m.id, userId: m.userId }, { calendarId, eventId }] } });
      if (found) return found;
    }
    throw err;
  }
}

/** Tạo event (hoặc dựng lại event OS đã xoá trước đó cùng id). */
async function createEvent(
  m: SyncMeeting,
  link: SyncLink,
  target: { token: string; calendarId: string; ownerEmails: string[] },
  cancelled: ParsedEvent | null,
): Promise<PushOutcome> {
  const fields = osFieldsOf(m, false);
  let raw: Record<string, unknown> | null;
  if (cancelled) {
    raw = await patchCalendarEvent(target.token, target.calendarId, link.eventId, { ...eventPatchBody(fields, SYNC_FIELDS, { meetingId: m.id, current: [] }), status: "confirmed" }, { sendUpdates: "all" });
  } else {
    try {
      raw = await insertCalendarEvent(
        target.token,
        target.calendarId,
        newEventBody(fields, { meetingId: m.id, eventId: link.eventId, conferenceRequestId: `ogs-${link.eventId.slice(3, 35)}` }),
        "all",
      );
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.status === 409)) throw err;
      // Lần trước đã tạo xong mà chưa kịp ghi → dùng lại event đó.
      raw = await getCalendarEvent(target.token, target.calendarId, link.eventId);
    }
  }
  if (!raw) throw new Error("Google không trả event vừa tạo");
  let ev = parseEvent(raw, target.ownerEmails);
  for (let i = 0; i < MEET_POLL_TRIES && ev && !ev.meetUrl && conferencePending(raw); i++) {
    await new Promise((resolve) => setTimeout(resolve, MEET_POLL_MS));
    raw = (await getCalendarEvent(target.token, target.calendarId, link.eventId)) ?? raw;
    ev = parseEvent(raw, target.ownerEmails);
  }
  if (!ev) throw new Error("Không đọc được event vừa tạo");
  const snapshot: SyncSnapshot = { os: fields, google: ev.fields ?? fields, rsvp: rsvpMap(ev.attendees), own: true };
  return saveSynced(m, link, { snapshot, etag: ev.etag, updated: ev.updated, meetUrl: ev.meetUrl, iCalUid: ev.iCalUID });
}

function conferencePending(raw: Record<string, unknown>): boolean {
  const conf = raw.conferenceData as { createRequest?: { status?: { statusCode?: unknown } } } | undefined;
  return conf?.createRequest?.status?.statusCode === "pending";
}

/**
 * So 3 bên và gộp cho dòng ghép của Chủ trì (event còn sống). "RETRY" = Google trả 412 (vừa bị sửa) → người gọi đọc lại.
 * Dùng chung cho lượt đẩy từ OS và lượt đọc phần thay đổi (meeting-gsync-pull.ts).
 */
export async function reconcileOwn(
  m: SyncMeeting,
  link: SyncLink,
  ev: ParsedEvent,
  target: { token: string; calendarId: string; ownerEmails: string[] },
  opts: PushOptions,
): Promise<PushOutcome | "RETRY"> {
  const gFields = ev.fields;
  if (!gFields) return link.syncState;
  const snapshot = parseSnapshot(link.lastSyncedSnapshot);
  const allDay = ev.allDay || (snapshot ? /^\d{4}-\d{2}-\d{2}$/.test(snapshot.google.start) : false);
  const osNow = osFieldsOf(m, allDay);
  const masked = agendaMasked({ agenda: m.notes, hasGuests: m.guests.length > 0 });
  const plan = guardMaskedDescription(normalizePlan(planMerge(snapshot, osNow, gFields)), masked);
  if (opts.keepOs) {
    plan.toGoogle.push(...plan.conflicts);
    plan.conflicts = [];
  }
  const googleRsvp = rsvpMap(ev.attendees);
  // Chưa từng khớp (event vừa ghép) → chỉ lấy mốc RSVP, không đè trả lời đang có trên OS bằng "Chờ trả lời" của Google.
  const rsvpNew = snapshot ? rsvpChanges(snapshot.rsvp, googleRsvp) : {};
  if (plan.toOs.length || Object.keys(rsvpNew).length) {
    await applyGooglePatch(m, osPatchFrom(plan.toOs, gFields, agendaFromDescription), { changes: rsvpNew, all: googleRsvp });
  }
  if (plan.conflicts.length) {
    // Giữ bản OS, ghi giá trị Google để Chủ trì chọn. Không đẩy gì cho tới khi Chủ trì chọn.
    const info = conflictInfo(plan.conflicts, gFields, ev.etag);
    const rsvpBase = snapshot ? { ...snapshot, rsvp: googleRsvp } : null;
    await db.googleMeetingLink.updateMany({
      where: { id: link.id },
      data: {
        syncState: "CONFLICT",
        conflict: info as unknown as Prisma.InputJsonValue,
        ...(rsvpBase ? { lastSyncedSnapshot: rsvpBase as unknown as Prisma.InputJsonValue } : {}),
        lastError: null,
        nextRetryAt: null,
      },
    });
    return "CONFLICT";
  }
  // OS sau khi đã lấy phần Google.
  const after = plan.toOs.length ? await loadSyncMeeting(m.id) : m;
  if (!after) return "OFF";
  const osFields = osFieldsOf(after, allDay);
  const push: SyncField[] = plan.toGoogle.filter((f) => !sameField(f, osFields, gFields));
  let result = ev;
  if (push.length) {
    let raw: Record<string, unknown> | null;
    try {
      raw = await patchCalendarEvent(
        target.token,
        target.calendarId,
        ev.id,
        eventPatchBody(osFields, push, { meetingId: m.id, current: ev.attendees }),
        { sendUpdates: notifyOnPush(push) ? "all" : "none", ifMatch: ev.etag },
      );
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 412) return "RETRY";
      throw err;
    }
    if (!raw) {
      await cancelFromGoogle(m.id);
      return saveSynced(after, link, { snapshot, etag: link.etag, updated: link.googleUpdatedAt });
    }
    result = parseEvent(raw, target.ownerEmails) ?? ev;
  }
  const next: SyncSnapshot = { os: osFields, google: result.fields ?? gFields, rsvp: rsvpMap(result.attendees.length ? result.attendees : ev.attendees), own: true };
  return saveSynced(after, link, { snapshot: next, etag: result.etag, updated: result.updated, meetUrl: result.meetUrl ?? ev.meetUrl, iCalUid: ev.iCalUID });
}

// ---------- Ghi trạng thái ----------

async function saveSynced(
  m: Pick<SyncMeeting, "id" | "userId" | "meetUrl">,
  link: SyncLink,
  data: { snapshot: SyncSnapshot | null; etag: string | null; updated: Date | null; meetUrl?: string | null; iCalUid?: string | null },
): Promise<PushOutcome> {
  await db.googleMeetingLink.updateMany({
    where: { id: link.id },
    data: {
      syncState: "SYNCED",
      etag: data.etag,
      googleUpdatedAt: data.updated,
      lastSyncedSnapshot: data.snapshot ? (data.snapshot as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      conflict: Prisma.DbNull,
      lastError: null,
      retryCount: 0,
      nextRetryAt: null,
      ...(data.iCalUid ? { iCalUid: data.iCalUid } : {}),
    },
  });
  if (link.userId === m.userId) {
    await db.timeBlock.updateMany({
      where: { id: m.id },
      data: { googleEventId: link.eventId, googleOwnerId: link.userId, googleSyncError: null, ...(data.meetUrl ? { meetUrl: data.meetUrl } : {}) },
    });
  }
  return "SYNCED";
}

/** Ghi 1 lần lỗi vào dòng ghép (Chờ đồng bộ + hẹn thử lại / Lỗi / Chưa kết nối). */
export async function saveFailure(link: SyncLink, failure: { kind: "retry" | "auth" | "fatal"; message: string }): Promise<PushOutcome> {
  const next = afterFailure(failure.kind, link.retryCount, new Date());
  await db.googleMeetingLink
    .updateMany({
      where: { id: link.id },
      data: { syncState: next.syncState, retryCount: next.retryCount, nextRetryAt: next.nextRetryAt, lastError: failure.message.slice(0, 300) },
    })
    .catch((err) => console.error("[gcal-meeting] ghi lỗi đồng bộ thất bại", err));
  return next.syncState;
}

// ---------- Xung đột ----------

export type ConflictChoice = "keepOs" | "takeGoogle";

/**
 * Chủ trì chọn bản khi Xung đột. "Giữ bản OS" → đẩy bản OS lên Google. "Lấy bản Google" → ghi giá trị Google (đã lưu lúc phát hiện) vào
 * Meeting rồi đồng bộ lại (Google sửa thêm trong lúc chờ → so lại, có thể xung đột lại).
 */
export async function resolveConflict(meetingId: string, choice: ConflictChoice): Promise<PushOutcome> {
  if (choice === "keepOs") return pushMeeting(meetingId, { keepOs: true, force: true });
  const taken = await withLock(lockKey(meetingId), LOCK_TTL_SECONDS, async () => {
    const m = await loadSyncMeeting(meetingId);
    const link = m?.googleMeetingLinks.find((l) => l.userId === m.userId);
    if (!m || !link) return false;
    const conflict = parseConflict(link.conflict);
    const snapshot = parseSnapshot(link.lastSyncedSnapshot);
    if (!conflict) return true;
    await applyGooglePatch(m, osPatchFrom(conflict.fields, conflict.google, agendaFromDescription), { changes: {}, all: snapshot?.rsvp ?? {} });
    const after = await loadSyncMeeting(meetingId);
    if (!after) return false;
    if (snapshot) {
      const allDay = /^\d{4}-\d{2}-\d{2}$/.test(snapshot.google.start);
      const osNow = osFieldsOf(after, allDay);
      for (const field of conflict.fields) {
        Object.assign(snapshot.os, { [field]: osNow[field] });
        const value = conflict.google[field];
        if (value !== undefined) Object.assign(snapshot.google, { [field]: value });
      }
    }
    await db.googleMeetingLink.updateMany({
      where: { id: link.id },
      data: {
        syncState: "PENDING",
        conflict: Prisma.DbNull,
        ...(snapshot ? { lastSyncedSnapshot: snapshot as unknown as Prisma.InputJsonValue } : {}),
      },
    });
    return true;
  }, () => false);
  if (!taken) return "PENDING";
  return pushMeeting(meetingId, { force: true });
}
