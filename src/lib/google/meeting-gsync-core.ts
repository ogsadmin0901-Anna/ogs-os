import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { redis } from "@/lib/redis";
import { vnYmd } from "@/lib/calendar-time";
import { humanUserWhere } from "@/lib/system-users";
import { agendaFromDescription, agendaMasked, eventDescription } from "@/lib/meetings/meeting-guest-preview";
import type { MeetingRsvpValue } from "@/lib/meetings/meeting-model";
import { googleAccessToken, GoogleNotConnectedError } from "./account";
import { createCalendar, deleteCalendar, GoogleApiError, GoogleNetworkError } from "./calendar-api";
import { APP_CALENDAR_SCOPE, googleConfig } from "./config";
import {
  failureKind,
  isLegacyCalendar,
  MEETING_CALENDAR_NAME,
  MEETING_CALENDAR_TIME_ZONE,
  needsReconnect,
  nextPeople,
  osSyncFields,
  parseConflict,
  parseSnapshot,
  type FailureKind,
  type OsMeetingView,
  type OsPatch,
  type SyncFields,
} from "./meeting-gsync-model";

// OGS-372 — phần dùng chung của đồng bộ Meeting ↔ Google (server-only): đọc Meeting, lịch "OGS Meeting" của từng người, ghi thay đổi từ
// Google vào Meeting, khoá chống chạy chồng. Luật thuần: meeting-gsync-model.ts. Đẩy: meeting-gsync-push.ts · đọc: meeting-gsync-pull.ts.
// Token chỉ lấy ở server (account.ts), theo đúng chủ lịch.

const PERSON_EMAIL = { select: { contactEmail: true, googleAccount: { select: { email: true } } } } as const;

export const SYNC_MEETING_SELECT = {
  id: true,
  title: true,
  notes: true,
  startAt: true,
  endAt: true,
  userId: true,
  isMeeting: true,
  meetingStatus: true,
  meetingMode: true,
  location: true,
  googleSync: true,
  meetUrl: true,
  user: PERSON_EMAIL,
  attendees: { select: { userId: true, rsvp: true, user: PERSON_EMAIL } },
  guests: { select: { email: true, rsvp: true } },
  googleMeetingLinks: true,
} satisfies Prisma.TimeBlockSelect;

export type SyncMeeting = Prisma.TimeBlockGetPayload<{ select: typeof SYNC_MEETING_SELECT }>;
export type SyncLink = SyncMeeting["googleMeetingLinks"][number];

export async function loadSyncMeeting(id: string): Promise<SyncMeeting | null> {
  const row = await db.timeBlock.findUnique({ where: { id }, select: SYNC_MEETING_SELECT });
  return row?.isMeeting ? row : null;
}

/** Email mời của 1 người OGS: email Google đã kết nối, không thì email liên hệ (như OGS-371). */
export function personEmail(user: { contactEmail: string | null; googleAccount: { email: string } | null }): string | null {
  const email = (user.googleAccount?.email ?? user.contactEmail ?? "").trim().toLowerCase();
  return email || null;
}

/** Dòng ghép mà chủ lịch là Organizer của event (sửa / xoá được): event cũ trên lịch chính, event OS tạo, event Chủ trì tự tạo trên Google. */
export function isOwnLink(link: Pick<SyncLink, "calendarId" | "externalOrganizer" | "lastSyncedSnapshot">): boolean {
  if (isLegacyCalendar(link.calendarId)) return true;
  if (link.externalOrganizer) return false;
  return parseSnapshot(link.lastSyncedSnapshot)?.own ?? true;
}

/** Cuộc họp OS nhìn từ phía Google (mô tả theo luật khách ngoài — meeting-guest-preview.ts). */
export function osView(m: SyncMeeting, allDayHint: boolean): OsMeetingView {
  const organizerEmail = personEmail(m.user);
  const base = googleConfig()?.baseUrl ?? null;
  const qmsUrl = base ? `${base}/calendar?date=${vnYmd(m.startAt)}` : null;
  const emails = [...m.attendees.map((a) => personEmail(a.user)), ...m.guests.map((g) => g.email.toLowerCase())];
  return {
    title: m.title,
    description: eventDescription({ agenda: m.notes, qmsUrl, hasGuests: m.guests.length > 0 }),
    startAt: m.startAt,
    endAt: m.endAt,
    location: m.location,
    attendeeEmails: emails.filter((e): e is string => !!e && e !== organizerEmail),
    allDayHint,
  };
}

export const osFieldsOf = (m: SyncMeeting, allDayHint: boolean): SyncFields => osSyncFields(osView(m, allDayHint));

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

// ---------- Lịch "OGS Meeting" ----------

export type CalendarTarget =
  | { ok: true; token: string; calendarId: string; ownerEmails: string[] }
  | { ok: false; reason: "not-connected" | "reconnect" };

/** Ghi lại quyền vừa cấp khi kết nối Google (callback): có calendar.app.created chưa; đổi tài khoản Google → lịch cũ không dùng nữa. */
export async function recordCalendarGrant(userId: string, email: string, scope: string): Promise<void> {
  const appScope = scope.split(" ").includes(APP_CALENDAR_SCOPE);
  const existing = await db.googleCalendarSync.findUnique({ where: { userId }, select: { googleEmail: true } });
  const sameAccount = existing?.googleEmail.toLowerCase() === email.toLowerCase();
  await db.googleCalendarSync.upsert({
    where: { userId },
    create: { userId, googleEmail: email, appScope },
    update: sameAccount ? { appScope } : { googleEmail: email, appScope, calendarId: null, syncToken: null, lastFullSyncAt: null, lastError: null },
  });
}

/** Lịch "OGS Meeting" của `userId` (tự tạo lần đầu). Không kết nối / thiếu quyền → lý do, không gọi Google. */
export async function meetingCalendar(userId: string): Promise<CalendarTarget> {
  if (!googleConfig()) return { ok: false, reason: "not-connected" };
  const account = await db.googleAccount.findUnique({ where: { userId }, select: { email: true } });
  if (!account) return { ok: false, reason: "not-connected" };
  let sync = await db.googleCalendarSync.findUnique({ where: { userId } });
  if (!sync || needsReconnect({ accountEmail: account.email, sync })) return { ok: false, reason: "reconnect" };
  let token: string;
  try {
    token = await googleAccessToken(userId);
  } catch (err) {
    if (err instanceof GoogleNotConnectedError) return { ok: false, reason: "not-connected" };
    throw err;
  }
  if (!sync.calendarId) {
    const created = await createCalendar(token, {
      summary: MEETING_CALENDAR_NAME,
      timeZone: MEETING_CALENDAR_TIME_ZONE,
      description: "Cuộc họp đồng bộ với Ogs OS. Tạo event ở đây để thành cuộc họp trên Ogs OS.", // i18n-ignore — mô tả lịch trên Google
    });
    const { count } = await db.googleCalendarSync.updateMany({
      where: { userId, calendarId: null, googleEmail: sync.googleEmail },
      data: { calendarId: created, syncToken: null, lastFullSyncAt: null, lastError: null },
    });
    if (count === 0) {
      // Lượt khác vừa tạo cùng lúc → bỏ lịch thừa.
      await deleteCalendar(token, created).catch((err) => console.error("[gcal-meeting] dọn lịch thừa thất bại", err));
    }
    sync = await db.googleCalendarSync.findUnique({ where: { userId } });
    if (!sync?.calendarId) return { ok: false, reason: "reconnect" };
  }
  return { ok: true, token, calendarId: sync.calendarId, ownerEmails: [account.email.toLowerCase(), sync.calendarId.toLowerCase()] };
}

/** Token của chủ lịch cho event cũ trên lịch chính (chỉ cần quyền calendar.events). null = chưa / đã ngắt kết nối. */
export async function ownerToken(userId: string): Promise<string | null> {
  try {
    return await googleAccessToken(userId);
  } catch (err) {
    if (err instanceof GoogleNotConnectedError) return null;
    throw err;
  }
}

// ---------- Lỗi ----------

export function describeFailure(err: unknown): { kind: FailureKind; message: string } {
  if (err instanceof GoogleNotConnectedError) return { kind: "auth", message: "Chủ trì chưa kết nối Google hoặc Google đã thu hồi quyền" };
  if (err instanceof GoogleApiError) return { kind: failureKind({ status: err.status, reason: err.reason }), message: err.message.slice(0, 300) };
  if (err instanceof GoogleNetworkError) return { kind: "retry", message: err.message.slice(0, 300) };
  // Lỗi DB / lạ → thử lại (thường là tạm thời).
  return { kind: "retry", message: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
}

// ---------- Google → OS ----------

/** Email → người OGS đang hoạt động (ưu tiên email Google đã kết nối, rồi email liên hệ). */
export async function usersByEmail(emails: readonly string[]): Promise<Map<string, string>> {
  const list = [...new Set(emails.map((e) => e.toLowerCase()))];
  if (list.length === 0) return new Map();
  const rows = await db.user.findMany({
    where: {
      locked: false,
      ...humanUserWhere(),
      OR: [{ googleAccount: { is: { email: { in: list, mode: "insensitive" } } } }, { contactEmail: { in: list, mode: "insensitive" } }],
    },
    select: { id: true, contactEmail: true, googleAccount: { select: { email: true } } },
  });
  const out = new Map<string, string>();
  for (const row of rows) {
    const contact = row.contactEmail?.toLowerCase();
    if (contact && !out.has(contact)) out.set(contact, row.id);
  }
  for (const row of rows) {
    const google = row.googleAccount?.email.toLowerCase();
    if (google) out.set(google, row.id);
  }
  return out;
}

/**
 * Ghi thay đổi phía Google vào Meeting: trường (tiêu đề, Agenda, giờ, địa điểm, người được mời) + RSVP theo người. Chỉ khi Meeting còn
 * Đã lên lịch (đã hủy / hoàn thành → giữ nguyên). Giờ kết thúc ≤ bắt đầu → bỏ phần giờ.
 */
export async function applyGooglePatch(
  m: SyncMeeting,
  patch: OsPatch,
  rsvp: { changes: Record<string, MeetingRsvpValue>; all: Record<string, MeetingRsvpValue> },
): Promise<boolean> {
  if ((m.meetingStatus ?? "SCHEDULED") !== "SCHEDULED") return false;
  const data: Prisma.TimeBlockUpdateManyMutationInput = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.notes !== undefined) data.notes = patch.notes;
  if (patch.location !== undefined) data.location = patch.location;
  const startAt = patch.startAt ?? m.startAt;
  const endAt = patch.endAt ?? m.endAt;
  if ((patch.startAt || patch.endAt) && endAt.getTime() > startAt.getTime()) {
    data.startAt = startAt;
    data.endAt = endAt;
  }
  const people = patch.attendees
    ? nextPeople({
        googleEmails: patch.attendees,
        googleRsvp: rsvp.all,
        userByEmail: await usersByEmail(patch.attendees),
        organizerId: m.userId,
        current: m.attendees.map((a) => ({ userId: a.userId, rsvp: a.rsvp, email: personEmail(a.user) })),
        currentGuests: m.guests.map((g) => ({ email: g.email, rsvp: g.rsvp })),
      })
    : null;
  const rsvpEmails = Object.keys(rsvp.changes);
  const rsvpUsers = rsvpEmails.length ? await usersByEmail(rsvpEmails) : new Map<string, string>();
  if (Object.keys(data).length === 0 && !people && rsvpEmails.length === 0) return false;
  await db.$transaction(async (tx) => {
    if (Object.keys(data).length > 0) {
      await tx.timeBlock.updateMany({ where: { id: m.id, isMeeting: true, meetingStatus: "SCHEDULED" }, data });
    }
    if (people) {
      const keep = people.attendees.map((a) => a.userId);
      await tx.timeBlockAttendee.deleteMany({ where: { blockId: m.id, userId: { notIn: keep } } });
      const existing = new Set(m.attendees.map((a) => a.userId));
      const added = people.attendees.filter((a) => !existing.has(a.userId));
      if (added.length) await tx.timeBlockAttendee.createMany({ data: added.map((a) => ({ blockId: m.id, userId: a.userId, rsvp: a.rsvp })), skipDuplicates: true });
      const guestEmails = people.guests.map((g) => g.email);
      await tx.timeBlockGuest.deleteMany({ where: { blockId: m.id, email: { notIn: guestEmails } } });
      const oldGuests = new Set(m.guests.map((g) => g.email));
      const newGuests = people.guests.filter((g) => !oldGuests.has(g.email)).slice(0, 20);
      if (newGuests.length) await tx.timeBlockGuest.createMany({ data: newGuests.map((g) => ({ blockId: m.id, email: g.email, rsvp: g.rsvp })), skipDuplicates: true });
    }
    for (const [email, value] of Object.entries(rsvp.changes)) {
      const userId = rsvpUsers.get(email);
      if (userId && userId !== m.userId) {
        await tx.timeBlockAttendee.updateMany({ where: { blockId: m.id, userId }, data: { rsvp: value, respondedAt: new Date() } });
      } else {
        await tx.timeBlockGuest.updateMany({ where: { blockId: m.id, email }, data: { rsvp: value } });
      }
    }
  });
  return true;
}

/** Google hủy event → Meeting chuyển Đã hủy (giữ lịch sử, giữ dòng ghép, không tạo lại). */
export async function cancelFromGoogle(meetingId: string): Promise<void> {
  await db.timeBlock.updateMany({ where: { id: meetingId, isMeeting: true, meetingStatus: "SCHEDULED" }, data: { meetingStatus: "CANCELLED" } });
}

// ---------- Khoá + chạy nền ----------

const REDIS_TIMEOUT_MS = 1_000;
const LOCK_POLL_MS = 400;
const localLocks = new Set<string>();

async function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), REDIS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise.catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Chạy `fn` khi giữ được khoá (Redis SET NX, mất Redis → khoá trong tiến trình). Đang có lượt khác giữ → chờ tối đa `waitMs` (mặc định
 * không chờ) rồi `busy()`.
 */
export async function withLock<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
  busy: () => T | Promise<T>,
  opts: { waitMs?: number } = {},
): Promise<T> {
  const deadline = Date.now() + (opts.waitMs ?? 0);
  const value = randomUUID();
  let got: "OK" | null | "down" = null;
  for (;;) {
    got = localLocks.has(key) ? null : await withTimeout<"OK" | null | "down">(redis.set(key, value, "EX", ttlSeconds, "NX"), "down");
    if (got !== null || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
  }
  if (got !== null && localLocks.has(key)) {
    // Lượt khác trong tiến trình đang giữ (lúc mất Redis) → trả lại khoá Redis vừa lấy.
    if (got === "OK") await withTimeout(redis.del(key), 0);
    got = null;
  }
  if (got === null) return busy();
  localLocks.add(key);
  try {
    return await fn();
  } finally {
    localLocks.delete(key);
    if (got === "OK") {
      await withTimeout(
        redis.get(key).then((current) => (current === value ? redis.del(key) : 0)),
        0,
      );
    }
  }
}

/** true = được chạy lúc này (chưa chạy trong `seconds` giây qua) — mất Redis → mốc trong tiến trình. */
const lastClaims = new Map<string, number>();
export async function claimEvery(key: string, seconds: number): Promise<boolean> {
  const viaRedis = await withTimeout<"OK" | null | "down">(redis.set(key, "1", "EX", seconds, "NX"), "down");
  if (viaRedis !== "down") return viaRedis === "OK";
  const now = Date.now();
  const last = lastClaims.get(key);
  if (last !== undefined && now - last < seconds * 1000) return false;
  lastClaims.set(key, now);
  return true;
}

/** Chạy sau khi trả kết quả cho người dùng (ngoài request — vòng nền / script — thì chạy ngay, không chờ). */
export function runLater(job: () => Promise<void>): void {
  const task = () => job().catch((err: unknown) => console.error("[gcal-meeting] chạy nền thất bại", err));
  try {
    after(task);
  } catch {
    void task();
  }
}

// ---------- Xem xung đột ----------

/** 1 dòng của khung Xung đột: "time" = giờ bắt đầu|kết thúc (ISO hoặc YYYY-MM-DD cả ngày); description = Agenda (bỏ dòng link Ogs OS). */
export interface ConflictRow {
  field: "title" | "description" | "time" | "location" | "attendees";
  os: string;
  google: string;
  masked?: boolean;
}

/** Khung Xung đột của Meeting: bản OS hiện tại ↔ bản Google lúc phát hiện, theo từng trường. null = không xung đột. */
export async function meetingConflictRows(meetingId: string): Promise<ConflictRow[] | null> {
  const m = await loadSyncMeeting(meetingId);
  const link = m?.googleMeetingLinks.find((l) => l.userId === m.userId);
  if (!m || !link || link.syncState !== "CONFLICT") return null;
  const conflict = parseConflict(link.conflict);
  if (!conflict) return null;
  const snapshot = parseSnapshot(link.lastSyncedSnapshot);
  const os = osFieldsOf(m, snapshot ? /^\d{4}-\d{2}-\d{2}$/.test(snapshot.google.start) : false);
  const g = conflict.google;
  const rows: ConflictRow[] = [];
  for (const field of conflict.fields) {
    if (field === "title") rows.push({ field, os: os.title, google: g.title ?? "" });
    else if (field === "description") {
      // Bản OS = Agenda thật (không phải bản đã che số gửi khách ngoài).
      const masked = agendaMasked({ agenda: m.notes, hasGuests: m.guests.length > 0 });
      rows.push({ field, os: masked ? (m.notes?.trim() ?? "") : agendaFromDescription(os.description), google: agendaFromDescription(g.description ?? ""), masked });
    }
    else if (field === "location") rows.push({ field, os: os.location, google: g.location ?? "" });
    else if (field === "attendees") rows.push({ field, os: os.attendees.join(", "), google: (g.attendees ?? []).join(", ") });
    else if (!rows.some((r) => r.field === "time")) {
      rows.push({ field: "time", os: `${os.start}|${os.end}`, google: `${g.start ?? os.start}|${g.end ?? os.end}` });
    }
  }
  return rows;
}
