// OGS-372 — đồng bộ Google Calendar hai chiều cho Meeting: luật THUẦN (test: meeting-gsync-model.test.ts). Chạy thật: meeting-gsync*.ts.
// Sơ đồ + cách quay lui: docs/google-meet/MEETING-SYNC.md.
//  - Trường đồng bộ: tiêu đề, mô tả, giờ bắt đầu / kết thúc, địa điểm, người được mời (email). RSVP đi riêng (Google → OS, theo người).
//  - Bản đã khớp (lastSyncedSnapshot) giữ CẢ dạng OS dựng ra (`os`) lẫn dạng Google trả về (`google`) → so 3 bên không báo nhầm khi Google tự
//    chuẩn hoá chữ: OS đổi = bản OS bây giờ ≠ snapshot.os; Google đổi = event bây giờ ≠ snapshot.google.
//  - Cùng 1 trường đổi ở cả 2 phía (và khác nhau) → Xung đột: giữ bản OS, chờ Chủ trì chọn. Khác trường → tự gộp.
//  - Lỗi 429 / 5xx / mạng → thử lại chờ tăng dần (1, 2, 4, 8, 16 phút), tối đa 5 lần rồi Lỗi. 401 / mất kết nối → Chưa kết nối.

import { isYmd } from "@/lib/calendar-time";
import type { MeetingRsvpValue } from "@/lib/meetings/meeting-model";

export const SYNC_STATES = ["NOT_CONNECTED", "PENDING", "SYNCED", "ERROR", "CONFLICT"] as const;
export type SyncStateValue = (typeof SYNC_STATES)[number];

export const SYNC_FIELDS = ["title", "description", "start", "end", "location", "attendees"] as const;
export type SyncField = (typeof SYNC_FIELDS)[number];

/** Tên lịch phụ OS tạo trên Google của mỗi người (Anna chốt 29/12). */
export const MEETING_CALENDAR_NAME = "OGS Meeting"; // i18n-ignore — tên lịch trên Google
export const MEETING_CALENDAR_TIME_ZONE = "Asia/Ho_Chi_Minh";
/** Khoá extendedProperties.private đánh dấu event do OS tạo (chặn vòng lặp OS → Google → OS). */
export const OGS_MEETING_PRIVATE_PROP = "ogsMeetingId";
/** Khoá shared cũ (OGS-371) — Lịch Ogs OS không hiện trùng bản Google của cuộc họp. Vẫn ghi để người được mời cũng nhận ra. */
export const OGS_MEETING_SHARED_PROP = "ogsMeeting";

export const MAX_RETRIES = 5;
const RETRY_BASE_MS = 60_000;
/** Họp lặp từ Google: chỉ lấy các buổi trong 90 ngày tới. */
export const INSTANCE_WINDOW_DAYS = 90;
/** Event đơn đã kết thúc quá 30 ngày → không tạo Meeting mới (lần đọc toàn bộ đầu tiên). */
export const IMPORT_PAST_DAYS = 30;
/** Đọc lại toàn bộ lịch "OGS Meeting" (đối soát) tối đa 1 lần / 24 giờ / người. */
export const FULL_RESYNC_MS = 24 * 60 * 60 * 1000;

/** event cũ OGS-371 trên lịch chính: chỉ đồng bộ OS → Google, không đọc lịch chính. */
const LEGACY_PREFIX = "primary:";
export const legacyCalendarId = (userId: string): string => `${LEGACY_PREFIX}${userId}`;
export const isLegacyCalendar = (calendarId: string): boolean => calendarId.startsWith(LEGACY_PREFIX);
/** calendarId dùng khi gọi API ("primary" cho event cũ). */
export const apiCalendarId = (calendarId: string): string => (isLegacyCalendar(calendarId) ? "primary" : calendarId);

// ---------- Trường đồng bộ ----------

export interface SyncFields {
  title: string;
  description: string;
  /** ISO (UTC) cho event có giờ · "YYYY-MM-DD" cho event cả ngày. */
  start: string;
  end: string;
  location: string;
  /** Email người được mời (chữ thường, đã sắp, bỏ chủ lịch / Organizer). */
  attendees: string[];
}

export interface SyncSnapshot {
  os: SyncFields;
  google: SyncFields;
  /** RSVP phía Google lần khớp trước (email → trả lời) — chỉ nhận RSVP Google khi nó đổi. */
  rsvp: Record<string, MeetingRsvpValue>;
  /** Chủ lịch là Organizer của event (sửa / xoá được event). */
  own: boolean;
}

export const sameField = (field: SyncField, a: SyncFields, b: SyncFields): boolean =>
  field === "attendees" ? a.attendees.join(",") === b.attendees.join(",") : a[field] === b[field];

function fieldsOf(raw: unknown): SyncFields | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const s = (key: string) => (typeof r[key] === "string" ? (r[key] as string) : null);
  const title = s("title");
  const description = s("description");
  const start = s("start");
  const end = s("end");
  const location = s("location");
  const attendees = Array.isArray(r.attendees) ? r.attendees.filter((x): x is string => typeof x === "string") : null;
  if (title === null || description === null || start === null || end === null || location === null || attendees === null) return null;
  return { title, description, start, end, location, attendees };
}

/** Đọc snapshot JSON từ DB (hỏng / thiếu → null = chưa từng khớp). */
export function parseSnapshot(raw: unknown): SyncSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const os = fieldsOf(r.os);
  const google = fieldsOf(r.google);
  if (!os || !google) return null;
  const rsvp: Record<string, MeetingRsvpValue> = {};
  if (r.rsvp && typeof r.rsvp === "object") {
    for (const [email, value] of Object.entries(r.rsvp as Record<string, unknown>)) {
      if (value === "PENDING" || value === "ACCEPTED" || value === "TENTATIVE" || value === "DECLINED") rsvp[email] = value;
    }
  }
  return { os, google, rsvp, own: r.own !== false };
}

// ---------- So 3 bên ----------

export interface MergePlan {
  /** Chỉ Google đổi → lấy bản Google vào OS. */
  toOs: SyncField[];
  /** Chỉ OS đổi → đẩy lên Google. */
  toGoogle: SyncField[];
  /** Cả 2 phía đổi cùng trường, khác nhau → Xung đột. */
  conflicts: SyncField[];
}

/**
 * So bản OS bây giờ, event Google bây giờ với lần khớp trước. Chưa từng khớp (snapshot null — event cũ / vừa ghép) → OS là nguồn: đẩy mọi
 * trường khác nhau lên Google.
 */
export function planMerge(snapshot: SyncSnapshot | null, os: SyncFields, google: SyncFields): MergePlan {
  const plan: MergePlan = { toOs: [], toGoogle: [], conflicts: [] };
  for (const field of SYNC_FIELDS) {
    if (sameField(field, os, google) && snapshot) continue;
    if (!snapshot) {
      if (!sameField(field, os, google)) plan.toGoogle.push(field);
      continue;
    }
    const osChanged = !sameField(field, os, snapshot.os);
    const googleChanged = !sameField(field, google, snapshot.google);
    if (osChanged && googleChanged) plan.conflicts.push(field);
    else if (googleChanged) plan.toOs.push(field);
    else if (osChanged) plan.toGoogle.push(field);
  }
  return plan;
}

/** Giờ là 1 cặp: đổi giờ bắt đầu ở 1 phía, giờ kết thúc ở phía kia vẫn là xung đột về giờ. */
export function normalizePlan(plan: MergePlan): MergePlan {
  const timeConflict = plan.conflicts.includes("start") || plan.conflicts.includes("end");
  const timeSplit =
    (plan.toOs.includes("start") || plan.toOs.includes("end")) && (plan.toGoogle.includes("start") || plan.toGoogle.includes("end"));
  if (!timeConflict && !timeSplit) return plan;
  const isTime = (f: SyncField) => f === "start" || f === "end";
  return {
    toOs: plan.toOs.filter((f) => !isTime(f)),
    toGoogle: plan.toGoogle.filter((f) => !isTime(f)),
    conflicts: [...plan.conflicts.filter((f) => !isTime(f)), "start", "end"],
  };
}

/**
 * Cuộc họp có khách ngoài: mô tả trên Google là Agenda ĐÃ CHE số tiền (•••). Google sửa mô tả mà lấy thẳng về OS thì Agenda thật mất số
 * mà không ai biết → coi là Xung đột (giữ bản OS, Chủ trì chọn). `masked` = Agenda hiện tại có số bị che khi gửi Google.
 */
export function guardMaskedDescription(plan: MergePlan, masked: boolean): MergePlan {
  if (!masked || !plan.toOs.includes("description")) return plan;
  return { ...plan, toOs: plan.toOs.filter((f) => f !== "description"), conflicts: [...plan.conflicts, "description"] };
}

export interface ConflictInfo {
  fields: SyncField[];
  /** Giá trị phía Google của các trường xung đột. */
  google: Partial<SyncFields>;
  etag: string | null;
}

export function conflictInfo(fields: SyncField[], google: SyncFields, etag: string | null): ConflictInfo {
  const values: Partial<SyncFields> = {};
  for (const field of fields) Object.assign(values, { [field]: google[field] });
  return { fields, google: values, etag };
}

export function parseConflict(raw: unknown): ConflictInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { fields?: unknown; google?: unknown; etag?: unknown };
  if (!Array.isArray(r.fields) || !r.google || typeof r.google !== "object") return null;
  const fields = r.fields.filter((f): f is SyncField => (SYNC_FIELDS as readonly string[]).includes(f as string));
  if (fields.length === 0) return null;
  return { fields, google: r.google as Partial<SyncFields>, etag: typeof r.etag === "string" ? r.etag : null };
}

// ---------- Lỗi + thử lại ----------

export type FailureKind = "retry" | "auth" | "fatal";

/** Phân loại lỗi gọi Google: 429 / 5xx / mạng / quá hạn mức → thử lại; 401 → mất kết nối; còn lại (403 quyền, 400…) → Lỗi. */
export function failureKind(err: { status?: number; reason?: string | null; network?: boolean; notConnected?: boolean }): FailureKind {
  if (err.notConnected) return "auth";
  if (err.network) return "retry";
  const status = err.status ?? 0;
  if (status === 401) return "auth";
  if (status === 429 || status >= 500) return "retry";
  if (status === 403 && (err.reason === "rateLimitExceeded" || err.reason === "userRateLimitExceeded" || err.reason === "quotaExceeded")) return "retry";
  if (status === 412) return "retry";
  return "fatal";
}

export interface FailureState {
  syncState: SyncStateValue;
  retryCount: number;
  nextRetryAt: Date | null;
}

/** Trạng thái sau 1 lần lỗi. `retryCount` = số lần đã lỗi liên tiếp trước lần này. */
export function afterFailure(kind: FailureKind, retryCount: number, now: Date): FailureState {
  if (kind === "auth") return { syncState: "NOT_CONNECTED", retryCount, nextRetryAt: null };
  if (kind === "fatal") return { syncState: "ERROR", retryCount: retryCount + 1, nextRetryAt: null };
  const count = retryCount + 1;
  if (count >= MAX_RETRIES) return { syncState: "ERROR", retryCount: count, nextRetryAt: null };
  return { syncState: "PENDING", retryCount: count, nextRetryAt: new Date(now.getTime() + RETRY_BASE_MS * 2 ** (count - 1)) };
}

// ---------- Đọc event Google ----------

export interface GoogleAttendee {
  email: string;
  rsvp: MeetingRsvpValue;
  organizer: boolean;
  self: boolean;
  raw: Record<string, unknown>;
}

export interface ParsedEvent {
  id: string;
  status: "confirmed" | "tentative" | "cancelled";
  etag: string | null;
  updated: Date | null;
  iCalUID: string | null;
  recurringEventId: string | null;
  originalStartTime: string | null;
  /** Event gốc của chuỗi lặp (có recurrence, không phải 1 buổi). */
  isRecurringMaster: boolean;
  ogsMeetingId: string | null;
  organizerEmail: string | null;
  organizerSelf: boolean;
  startAt: Date | null;
  endAt: Date | null;
  allDay: boolean;
  /** null khi event đã hủy / thiếu giờ. */
  fields: SyncFields | null;
  attendees: GoogleAttendee[];
  meetUrl: string | null;
}

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

export function rsvpFromGoogle(status: unknown): MeetingRsvpValue {
  if (status === "accepted") return "ACCEPTED";
  if (status === "tentative") return "TENTATIVE";
  if (status === "declined") return "DECLINED";
  return "PENDING";
}

const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

/** Giờ địa phương "YYYY-MM-DDTHH:mm[:ss]" trong múi `timeZone` → thời điểm UTC (Google thường đã kèm offset — đây là dự phòng). */
export function zonedToInstant(local: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0));
  const guess = Date.UTC(y, mo - 1, d, h, mi, s || 0);
  let offset = 0;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    offset = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - guess;
  } catch {
    return null;
  }
  const at = new Date(guess - offset);
  return Number.isNaN(at.getTime()) ? null : at;
}

interface RawTime {
  dateTime?: unknown;
  date?: unknown;
  timeZone?: unknown;
}

/** start / end của Google → {thời điểm, chuỗi chuẩn}. Cả ngày: thời điểm = 00:00 giờ VN của ngày đó. */
export function parseEventTime(raw: RawTime | undefined, fallbackZone: string | null): { at: Date; key: string; allDay: boolean } | null {
  const dateTime = str(raw?.dateTime);
  if (dateTime) {
    const zone = str(raw?.timeZone) ?? fallbackZone ?? MEETING_CALENDAR_TIME_ZONE;
    const at = HAS_OFFSET.test(dateTime) ? new Date(dateTime) : zonedToInstant(dateTime, zone);
    if (!at || Number.isNaN(at.getTime())) return null;
    return { at, key: at.toISOString(), allDay: false };
  }
  const date = str(raw?.date);
  if (date && isYmd(date)) return { at: new Date(`${date}T00:00:00+07:00`), key: date, allDay: true };
  return null;
}

/** Email được mời trên Google (bỏ Organizer, chính lịch này, phòng họp / lịch nhóm, email chủ lịch). */
export function attendeeKeys(attendees: readonly GoogleAttendee[], ownerEmails: readonly string[]): string[] {
  const owners = new Set(ownerEmails.map((e) => e.toLowerCase()));
  const out = new Set<string>();
  for (const a of attendees) {
    if (a.organizer || a.self || owners.has(a.email) || isCalendarAddress(a.email)) continue;
    out.add(a.email);
  }
  return [...out].sort();
}

/** Địa chỉ lịch nhóm / phòng họp của Google (không phải người). */
export const isCalendarAddress = (email: string): boolean => /@(group|resource)\.calendar\.google\.com$/i.test(email);

function meetLink(raw: Record<string, unknown>): string | null {
  const ok = (uri: unknown) =>
    typeof uri === "string" && /^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?.*)?$/i.test(uri) && uri.length <= 300 ? uri : null;
  const conf = raw.conferenceData as { entryPoints?: Array<{ entryPointType?: unknown; uri?: unknown }> } | undefined;
  const video = conf?.entryPoints?.find((p) => p.entryPointType === "video");
  return ok(video?.uri) ?? ok(raw.hangoutLink);
}

/** 1 event thô của events.list / events.get → dữ liệu đồng bộ. `ownerEmails` = email Google của chủ lịch + id lịch. null = không đọc được. */
export function parseEvent(raw: unknown, ownerEmails: readonly string[]): ParsedEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const id = str(e.id);
  if (!id) return null;
  const status = e.status === "cancelled" ? "cancelled" : e.status === "tentative" ? "tentative" : "confirmed";
  const props = e.extendedProperties as { private?: Record<string, unknown>; shared?: Record<string, unknown> } | undefined;
  const organizer = e.organizer as { email?: unknown; self?: unknown } | undefined;
  const original = e.originalStartTime as RawTime | undefined;
  const attendees: GoogleAttendee[] = (Array.isArray(e.attendees) ? e.attendees : []).flatMap((a): GoogleAttendee[] => {
    if (!a || typeof a !== "object") return [];
    const r = a as Record<string, unknown>;
    const email = str(r.email)?.trim().toLowerCase();
    if (!email || r.resource === true) return [];
    return [{ email, rsvp: rsvpFromGoogle(r.responseStatus), organizer: r.organizer === true, self: r.self === true, raw: r }];
  });
  const startRaw = e.start as RawTime | undefined;
  const start = parseEventTime(startRaw, null);
  const end = parseEventTime(e.end as RawTime | undefined, str(startRaw?.timeZone));
  const updated = str(e.updated) ? new Date(e.updated as string) : null;
  const fields: SyncFields | null =
    start && end && status !== "cancelled"
      ? {
          title: typeof e.summary === "string" ? e.summary : "",
          description: typeof e.description === "string" ? e.description : "",
          start: start.key,
          end: end.key,
          location: typeof e.location === "string" ? e.location.trim() : "",
          attendees: attendeeKeys(attendees, ownerEmails),
        }
      : null;
  return {
    id,
    status,
    etag: str(e.etag),
    updated: updated && !Number.isNaN(updated.getTime()) ? updated : null,
    iCalUID: str(e.iCalUID),
    recurringEventId: str(e.recurringEventId),
    originalStartTime: str(original?.dateTime) ?? str(original?.date),
    isRecurringMaster: Array.isArray(e.recurrence) && e.recurrence.length > 0 && !str(e.recurringEventId),
    ogsMeetingId: str(props?.private?.[OGS_MEETING_PRIVATE_PROP]) ?? str(props?.shared?.[OGS_MEETING_SHARED_PROP]),
    organizerEmail: str(organizer?.email)?.toLowerCase() ?? null,
    organizerSelf: organizer?.self === true || (!!organizer?.email && ownerEmails.some((o) => o.toLowerCase() === String(organizer.email).toLowerCase())),
    startAt: start?.at ?? null,
    endAt: end?.at ?? null,
    allDay: !!start?.allDay,
    fields,
    attendees,
    meetUrl: meetLink(e),
  };
}

/** RSVP phía Google theo email (bỏ Organizer). */
export function rsvpMap(attendees: readonly GoogleAttendee[]): Record<string, MeetingRsvpValue> {
  const out: Record<string, MeetingRsvpValue> = {};
  for (const a of attendees) if (!a.organizer) out[a.email] = a.rsvp;
  return out;
}

/** RSVP cần ghi vào OS: chỉ email có trả lời Google KHÁC lần khớp trước (người đó vừa đổi trên Google). */
export function rsvpChanges(prev: Record<string, MeetingRsvpValue>, next: Record<string, MeetingRsvpValue>): Record<string, MeetingRsvpValue> {
  const out: Record<string, MeetingRsvpValue> = {};
  for (const [email, rsvp] of Object.entries(next)) if (prev[email] !== rsvp) out[email] = rsvp;
  return out;
}

// ---------- OS → Google ----------

export interface OsMeetingView {
  title: string;
  description: string;
  startAt: Date;
  endAt: Date;
  location: string | null;
  attendeeEmails: string[];
  /** Lần khớp trước là event cả ngày → giữ cả ngày nếu giờ OS vẫn đúng 00:00 → 00:00 giờ VN. */
  allDayHint: boolean;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const isVnMidnight = (at: Date) => (at.getTime() + VN_OFFSET_MS) % 86_400_000 === 0;
const vnDate = (at: Date) => new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** Cuộc họp OS → trường đồng bộ (dạng phía Google). */
export function osSyncFields(m: OsMeetingView): SyncFields {
  const allDay = m.allDayHint && isVnMidnight(m.startAt) && isVnMidnight(m.endAt);
  return {
    title: m.title,
    description: m.description,
    start: allDay ? vnDate(m.startAt) : m.startAt.toISOString(),
    end: allDay ? vnDate(m.endAt) : m.endAt.toISOString(),
    location: m.location?.trim() ?? "",
    attendees: [...new Set(m.attendeeEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))].sort(),
  };
}

const timeBody = (key: string) => (isYmd(key) ? { date: key } : { dateTime: key, timeZone: MEETING_CALENDAR_TIME_ZONE });

/**
 * Body PATCH / INSERT chỉ gồm các trường cần đẩy. Người được mời: giữ nguyên dòng Google đã có (trả lời, tên) theo email, thêm email mới.
 * Luôn kèm dấu Meeting ID (private + shared).
 */
export function eventPatchBody(
  fields: SyncFields,
  only: readonly SyncField[],
  ctx: { meetingId: string; current: readonly GoogleAttendee[] },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    extendedProperties: {
      private: { [OGS_MEETING_PRIVATE_PROP]: ctx.meetingId },
      shared: { [OGS_MEETING_SHARED_PROP]: ctx.meetingId },
    },
  };
  for (const field of only) {
    if (field === "title") body.summary = fields.title;
    else if (field === "description") body.description = fields.description;
    else if (field === "start") body.start = timeBody(fields.start);
    else if (field === "end") body.end = timeBody(fields.end);
    else if (field === "location") body.location = fields.location;
    else if (field === "attendees") {
      const byEmail = new Map(ctx.current.map((a) => [a.email, a.raw]));
      // Giữ cả dòng Organizer / chính lịch (Google tự thêm) để không làm rơi trả lời của họ.
      const keep = ctx.current.filter((a) => a.organizer || a.self).map((a) => a.raw);
      body.attendees = [...keep, ...fields.attendees.map((email) => byEmail.get(email) ?? { email })];
    }
  }
  // Đổi 1 đầu giờ → gửi cả 2 (Google kiểm kết thúc sau bắt đầu trên cùng 1 body).
  if (body.start && !body.end) body.end = timeBody(fields.end);
  if (body.end && !body.start) body.start = timeBody(fields.start);
  return body;
}

/** Gửi email cập nhật cho người được mời khi đổi giờ / người (sửa chữ thì cập nhật im lặng — như OGS-371). */
export const notifyOnPush = (fields: readonly SyncField[]): boolean =>
  fields.some((f) => f === "start" || f === "end" || f === "attendees");

/** Event mới OS tạo: toàn bộ trường + Meet + chặn người được mời tự sửa trên Google. */
export function newEventBody(fields: SyncFields, ctx: { meetingId: string; eventId: string; conferenceRequestId: string | null }): Record<string, unknown> {
  return {
    id: ctx.eventId,
    ...eventPatchBody(fields, SYNC_FIELDS, { meetingId: ctx.meetingId, current: [] }),
    guestsCanModify: false,
    guestsCanInviteOthers: false,
    ...(ctx.conferenceRequestId
      ? { conferenceData: { createRequest: { requestId: ctx.conferenceRequestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
      : {}),
  };
}

/** id event OS tự đặt (Google cho phép chữ a–v + số, 5–1024 ký tự) — cố định theo Meeting + lịch → thử lại không tạo event thứ 2. */
export function osEventId(hashHex: string): string {
  return `ogs${hashHex.toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 40)}`;
}

// ---------- Google → OS ----------

export interface OsPatch {
  title?: string;
  notes?: string | null;
  startAt?: Date;
  endAt?: Date;
  location?: string | null;
  /** Email người được mời mới (máy chủ đổi ra người OGS / khách ngoài). */
  attendees?: string[];
}

const TITLE_MAX = 200;
const NOTES_MAX = 2000;
const LOCATION_MAX = 500;
/** Tiêu đề trống trên Google. */
export const UNTITLED = "(Không có tiêu đề)"; // i18n-ignore — dữ liệu lưu vào cuộc họp

export function osPatchFrom(fields: readonly SyncField[], google: Partial<SyncFields>, agendaOf: (description: string) => string): OsPatch {
  const patch: OsPatch = {};
  for (const field of fields) {
    if (field === "title" && google.title !== undefined) patch.title = (google.title.trim() || UNTITLED).slice(0, TITLE_MAX);
    else if (field === "description" && google.description !== undefined) patch.notes = agendaOf(google.description).slice(0, NOTES_MAX) || null;
    else if (field === "start" && google.start !== undefined) patch.startAt = keyToInstant(google.start) ?? undefined;
    else if (field === "end" && google.end !== undefined) patch.endAt = keyToInstant(google.end) ?? undefined;
    else if (field === "location" && google.location !== undefined) patch.location = google.location.trim().slice(0, LOCATION_MAX) || null;
    else if (field === "attendees" && google.attendees !== undefined) patch.attendees = [...google.attendees];
  }
  if (patch.startAt === undefined) delete patch.startAt;
  if (patch.endAt === undefined) delete patch.endAt;
  return patch;
}

/** Chuỗi chuẩn của giờ → thời điểm (cả ngày → 00:00 giờ VN). */
export function keyToInstant(key: string): Date | null {
  const at = isYmd(key) ? new Date(`${key}T00:00:00+07:00`) : new Date(key);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * Người được mời sau khi Google đổi danh sách: email Google → người OGS (giữ trả lời cũ, người mới lấy trả lời Google) / khách ngoài. Người
 * OGS không có email (chưa bao giờ lên Google) giữ nguyên.
 */
export function nextPeople(input: {
  googleEmails: readonly string[];
  googleRsvp: Record<string, MeetingRsvpValue>;
  userByEmail: ReadonlyMap<string, string>;
  organizerId: string;
  current: readonly { userId: string; rsvp: MeetingRsvpValue; email: string | null }[];
  currentGuests: readonly { email: string; rsvp: MeetingRsvpValue }[];
}): { attendees: { userId: string; rsvp: MeetingRsvpValue }[]; guests: { email: string; rsvp: MeetingRsvpValue }[] } {
  const wanted = new Set(input.googleEmails);
  const byUser = new Map(input.current.map((a) => [a.userId, a]));
  const attendees: { userId: string; rsvp: MeetingRsvpValue }[] = [];
  const seen = new Set<string>();
  for (const a of input.current) {
    if (a.email && !wanted.has(a.email)) continue;
    seen.add(a.userId);
    attendees.push({ userId: a.userId, rsvp: a.rsvp });
  }
  const guestRsvp = new Map(input.currentGuests.map((g) => [g.email, g.rsvp]));
  const guests: { email: string; rsvp: MeetingRsvpValue }[] = [];
  for (const email of input.googleEmails) {
    const userId = input.userByEmail.get(email);
    if (userId) {
      if (userId === input.organizerId || seen.has(userId)) continue;
      seen.add(userId);
      attendees.push({ userId, rsvp: byUser.get(userId)?.rsvp ?? input.googleRsvp[email] ?? "PENDING" });
    } else if (!isCalendarAddress(email)) {
      guests.push({ email, rsvp: guestRsvp.get(email) ?? input.googleRsvp[email] ?? "PENDING" });
    }
  }
  return { attendees, guests };
}

/** Event đơn có nên thành Meeting mới (không quá cũ). Buổi của chuỗi lặp: chỉ buổi trong 90 ngày tới. */
export function importable(event: Pick<ParsedEvent, "endAt" | "startAt" | "recurringEventId">, now: Date): boolean {
  if (!event.startAt || !event.endAt) return false;
  if (event.recurringEventId) {
    return event.endAt.getTime() >= now.getTime() && event.startAt.getTime() <= now.getTime() + INSTANCE_WINDOW_DAYS * 86_400_000;
  }
  return event.endAt.getTime() >= now.getTime() - IMPORT_PAST_DAYS * 86_400_000;
}

/** Khung đọc buổi của chuỗi lặp: từ bây giờ tới 90 ngày tới. */
export function instanceWindow(now: Date): { timeMin: string; timeMax: string } {
  return { timeMin: now.toISOString(), timeMax: new Date(now.getTime() + INSTANCE_WINDOW_DAYS * 86_400_000).toISOString() };
}

/** Người này cần kết nối lại Google để có lịch "OGS Meeting" (đã kết nối nhưng thiếu quyền calendar.app.created / đổi tài khoản). */
export function needsReconnect(input: { accountEmail: string | null; sync: { appScope: boolean; googleEmail: string } | null }): boolean {
  if (!input.accountEmail) return false;
  return !input.sync || !input.sync.appScope || input.sync.googleEmail.toLowerCase() !== input.accountEmail.toLowerCase();
}

/** Badge của Meeting: dòng ghép của Chủ trì; chưa có dòng → theo kết nối của Chủ trì / lỗi lần tạo gần nhất. */
export function badgeState(input: {
  googleSync: boolean;
  linkState: SyncStateValue | null;
  organizerConnected: boolean;
  organizerCalendarReady: boolean;
  isLegacy: boolean;
  createError: string | null;
}): SyncStateValue | null {
  if (!input.googleSync && !input.linkState) return null;
  if (!input.organizerConnected) return "NOT_CONNECTED";
  if (input.linkState) {
    if (!input.isLegacy && !input.organizerCalendarReady && input.linkState !== "CONFLICT") return "NOT_CONNECTED";
    return input.linkState;
  }
  if (!input.googleSync) return null;
  if (!input.organizerCalendarReady) return "NOT_CONNECTED";
  return input.createError ? "ERROR" : "PENDING";
}
