import { vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import type { WorkAreaValue } from "@/lib/tasks/task-area-model";

// OGS-371 — Meeting trong Create Studio V3: luật THUẦN dùng chung máy chủ (src/actions/meetings.ts, src/lib/meetings/meeting-server.ts),
// form / chi tiết (src/components/meetings) và test (meeting-model.test.ts).
//  - 1 cuộc họp = 1 dòng time_block (isMeeting) → 1 Meeting ID cho mọi người; không tạo bản ghi riêng cho từng người, không tạo việc.
//  - Trạng thái: Đã lên lịch → Hoàn thành / Đã hủy (chỉ Organizer). Không mở lại cuộc họp đã hủy.
//  - RSVP: mỗi người tham dự 1 trả lời (mặc định Chờ trả lời); Organizer luôn Tham dự. Chính người tham dự đổi khi cuộc họp chưa hủy.
//  - Kết thúc phải sau bắt đầu (giờ GMT+7), tối đa 24 giờ. OGS-413: kết thúc trong cùng ngày (không họp qua nửa đêm).
//  - Trùng lịch: chỉ so với lịch trong Ogs OS (không đọc rảnh / bận của Google), chỉ cảnh báo — vẫn cho lưu.
//  - Khách mời bên ngoài: chỉ CEO / Quản lý, Organizer đã kết nối Google và bật đồng bộ Google (lời mời đi qua Google Calendar).

export const MEETING_STATUSES = ["SCHEDULED", "DONE", "CANCELLED"] as const;
export type MeetingStatusValue = (typeof MEETING_STATUSES)[number];

export const MEETING_MODES = ["ONLINE", "OFFLINE"] as const;
export type MeetingModeValue = (typeof MEETING_MODES)[number];

export const MEETING_RSVPS = ["PENDING", "ACCEPTED", "TENTATIVE", "DECLINED"] as const;
export type MeetingRsvpValue = (typeof MEETING_RSVPS)[number];
/** Trả lời người tham dự tự chọn (không chọn lại "Chờ trả lời"). */
export const MEETING_RSVP_CHOICES = ["ACCEPTED", "TENTATIVE", "DECLINED"] as const;
export type MeetingRsvpChoice = (typeof MEETING_RSVP_CHOICES)[number];

/** Không gian của cuộc họp: 4 Không gian của việc + "Khác" (không thuộc Không gian nào — sự kiện riêng). */
export const MEETING_OTHER_AREA = "OTHERS" as const;
export type MeetingAreaValue = WorkAreaValue | typeof MEETING_OTHER_AREA;
export const MEETING_AREAS = [MEETING_OTHER_AREA, "CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"] as const satisfies readonly MeetingAreaValue[];

export const MEETING_TITLE_MAX = 200;
export const MEETING_AGENDA_MAX = 2000;
export const MEETING_LOCATION_MAX = 500;
export const MEETING_WORKING_LINK_MAX = 2000;
export const MEETING_ATTENDEES_MAX = 50;
export const MEETING_GUESTS_MAX = 20;
export const MEETING_MAX_HOURS = 24;

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const MEETING_MSG = {
  notFound: "Cuộc họp không tồn tại hoặc bạn không có quyền xem",
  onlyOrganizer: "Chỉ người chủ trì được sửa, hủy hoặc đánh dấu hoàn thành cuộc họp",
  cancelled: "Cuộc họp đã hủy — không sửa hay mở lại được",
  done: "Cuộc họp đã hoàn thành — không sửa được",
  notAttendee: "Bạn không có trong danh sách người tham dự của cuộc họp này",
  rsvpCancelled: "Cuộc họp đã hủy — không đổi trả lời được",
  endBeforeStart: "Giờ kết thúc phải sau giờ bắt đầu",
  tooLong: "Cuộc họp dài tối đa 24 giờ",
  overnight: "Cuộc họp phải kết thúc trong ngày — không họp qua nửa đêm",
  invalidTime: "Giờ bắt đầu / kết thúc không hợp lệ",
  noCreate: "Bạn không tạo được cuộc họp ở Không gian này",
  noCalendar: "Bạn chỉ có quyền xem — không tạo được cuộc họp",
  customerRequired: "Chọn khách hàng cho cuộc họp của Không gian Khách hàng",
  customerNotFound: "Không tìm thấy khách hàng — chọn lại",
  brandNotFound: "Nhãn không thuộc khách đã chọn — chọn lại",
  projectNotFound: "Dự án không thuộc khách đã chọn — chọn lại",
  attendeeNotFound: "Có người tham dự không tồn tại hoặc đã bị khoá",
  organizerDenied: "Cần quyền “Xếp lịch cho người khác” để chọn người chủ trì khác",
  guestDenied: "Chỉ CEO hoặc Quản lý mời được khách bên ngoài",
  guestEmailInvalid: "Email khách mời không hợp lệ: {email}",
  tooManyGuests: "Tối đa 20 khách mời bên ngoài",
  tooManyAttendees: "Tối đa 50 người tham dự",
  linkInvalid: "Link phải bắt đầu bằng http:// hoặc https://",
  meetingEditElsewhere: "Đây là cuộc họp — mở chi tiết cuộc họp để sửa hoặc hủy",
  googleNotConnected: "Người chủ trì chưa kết nối Google — kết nối Google để đồng bộ và mời khách bên ngoài",
  googleSyncFailed: "Đồng bộ Google Calendar bị lỗi — cuộc họp vẫn được lưu trong Ogs OS, bấm Thử lại sau",
  // OGS-372 — đồng bộ Google hai chiều.
  readOnly: "Cuộc họp do người ngoài tổ chức trên Google — chỉ xem, bạn chỉ đổi được trả lời của mình",
  googleReconnect: "Cần kết nối lại Google để đồng bộ lịch OGS Meeting",
  noConflict: "Cuộc họp không còn xung đột — tải lại để xem bản mới nhất",
  onlyOrganizerSync: "Chỉ người chủ trì được thử lại đồng bộ hoặc chọn bản khi xung đột",
} as const;

// ---------- Giờ ----------

export type MeetingTimeError = "invalid" | "endBeforeStart" | "tooLong" | "overnight";

/**
 * Lỗi khoảng giờ (null = hợp lệ): kết thúc ≤ bắt đầu → endBeforeStart (AC3); dài hơn 24 giờ → tooLong; OGS-413: kết thúc khác ngày bắt đầu
 * (giờ VN — họp qua nửa đêm) → overnight. `allowOvernight`: sửa cuộc họp cũ đang qua nửa đêm mà KHÔNG đổi ngày / giờ → không báo.
 */
export function meetingTimeError(startAt: Date, endAt: Date, opts: { allowOvernight?: boolean } = {}): MeetingTimeError | null {
  const start = startAt.getTime();
  const end = endAt.getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "invalid";
  if (end <= start) return "endBeforeStart";
  if (end - start > MEETING_MAX_HOURS * 60 * 60 * 1000) return "tooLong";
  if (!opts.allowOvernight && vnYmd(startAt) !== vnYmd(endAt)) return "overnight";
  return null;
}

export const MEETING_TIME_MSG: Readonly<Record<MeetingTimeError, string>> = {
  invalid: MEETING_MSG.invalidTime,
  endBeforeStart: MEETING_MSG.endBeforeStart,
  tooLong: MEETING_MSG.tooLong,
  overnight: MEETING_MSG.overnight,
};

/** "YYYY-MM-DDTHH:mm" (ô datetime-local, hiểu là giờ GMT+7) → thời điểm; sai định dạng → null. */
export function vnLocalToInstant(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const at = new Date(Date.UTC(y, mo - 1, d, h - 7, mi));
  // 31/02 → tràn sang tháng sau: coi là sai.
  const back = new Date(at.getTime() + 7 * 60 * 60 * 1000);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return at;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Thời điểm → "YYYY-MM-DDTHH:mm" giờ GMT+7 (giá trị ô datetime-local). */
export function instantToVnLocal(at: Date): string {
  const minutes = vnMinuteOfDay(at);
  return `${vnYmd(at)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// ---------- Khách mời bên ngoài ----------

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Ô "Khách mời bên ngoài": email cách nhau bởi dấu phẩy / chấm phẩy / xuống dòng / khoảng trắng → chữ thường, bỏ trùng; email sai riêng ra. */
export function parseGuestEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const email = raw.trim().toLowerCase();
    if (!email) continue;
    if (!EMAIL_RE.test(email) || email.length > 200) {
      if (!invalid.includes(raw.trim())) invalid.push(raw.trim());
      continue;
    }
    if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/**
 * Ô Khách mời hiện với CEO / Quản lý; lưu được khi Organizer đã kết nối Google và bật đồng bộ Google.
 * `newCount` = số email khách CHƯA có trên cuộc họp (sửa họp): khách đã có (vd họp đến từ Google) giữ nguyên,
 * chỉ thêm khách mới mới cần quyền mời khách. Bỏ trống = mọi khách đều mới (tạo họp).
 */
export function guestDecision(input: {
  canInvite: boolean;
  googleConnected: boolean;
  googleSync: boolean;
  count: number;
  newCount?: number;
}): "ok" | "denied" | "needGoogle" {
  if (input.count === 0) return "ok";
  if (!input.canInvite && (input.newCount ?? input.count) > 0) return "denied";
  if (!input.googleConnected || !input.googleSync) return "needGoogle";
  return "ok";
}

// ---------- Quyền ----------

export interface MeetingFacts {
  actorId: string;
  organizerId: string;
  attendeeIds: readonly string[];
  status: MeetingStatusValue;
  /** Admin hệ thống. */
  isAdmin: boolean;
  /** Người xem là thành viên space của cuộc họp (cuộc họp không thuộc space → false). */
  spaceMember: boolean;
  /** OGS-372: cuộc họp từ Google do người ngoài tổ chức → mọi trường chỉ xem (chỉ đổi RSVP của mình). */
  readOnly?: boolean;
}

export interface MeetingAccess {
  canView: boolean;
  isOrganizer: boolean;
  isAttendee: boolean;
  /** Sửa nội dung: Organizer, cuộc họp còn Đã lên lịch. */
  canEdit: boolean;
  canCancel: boolean;
  canComplete: boolean;
  /** Đổi RSVP của mình: người tham dự, cuộc họp chưa hủy. */
  canRsvp: boolean;
  /** OGS-413: tài liệu chuẩn bị, biên bản, việc cần làm, Tạo Task — Organizer, cuộc họp chưa hủy (ghi được cả sau khi Hoàn thành). */
  canEditNotes: boolean;
  /** OGS-413 mục 8: xem tài liệu chuẩn bị, biên bản, việc cần làm — chỉ Chủ trì và người tham dự (không gồm thành viên space / Admin không dự họp). */
  canViewNotes: boolean;
  /** OGS-372: Organizer là người ngoài (Google) → không ai sửa / hủy được. */
  readOnly: boolean;
}

/**
 * Bảng quyền mục 8: xem = người tham dự + thành viên space (+ Admin); sửa / hủy / hoàn thành = Organizer; RSVP = chính người tham dự.
 * OGS-372: cuộc họp từ Google mà Organizer là người ngoài → không ai sửa / hủy / đánh dấu hoàn thành (chỉ đổi RSVP của mình).
 */
export function meetingAccess(f: MeetingFacts): MeetingAccess {
  const isOrganizer = f.actorId === f.organizerId;
  const isAttendee = f.attendeeIds.includes(f.actorId);
  const canView = isOrganizer || isAttendee || f.spaceMember || f.isAdmin;
  const scheduled = f.status === "SCHEDULED";
  const readOnly = f.readOnly === true;
  return {
    canView,
    isOrganizer,
    isAttendee,
    canEdit: isOrganizer && scheduled && !readOnly,
    canCancel: isOrganizer && scheduled && !readOnly,
    canComplete: isOrganizer && scheduled && !readOnly,
    canRsvp: isAttendee && !isOrganizer && f.status !== "CANCELLED",
    canEditNotes: isOrganizer && f.status !== "CANCELLED" && !readOnly,
    canViewNotes: isOrganizer || isAttendee,
    readOnly,
  };
}

/** OGS-413 mục 8: phần ghi chép trả cho người xem — không có quyền xem ghi chép → rỗng hết (không lộ nội dung). */
export function visibleNotes<D, A>(
  can: Pick<MeetingAccess, "canViewNotes">,
  notes: { prepDocs: D[]; minutes: string | null; actionItems: A[] },
): { prepDocs: D[]; minutes: string | null; actionItems: A[] } {
  if (!can.canViewNotes) return { prepDocs: [], minutes: null, actionItems: [] };
  return notes;
}

/** Đổi trạng thái được không: chỉ Đã lên lịch → Hoàn thành / Đã hủy. */
export function canTransition(from: MeetingStatusValue, to: MeetingStatusValue): boolean {
  return from === "SCHEDULED" && (to === "DONE" || to === "CANCELLED");
}

/** Lỗi khi Organizer sửa (null = được): đã hủy / đã hoàn thành → chặn; người khác → chỉ Organizer; Organizer ngoài (Google) → chỉ xem. */
export function editError(access: Pick<MeetingAccess, "isOrganizer"> & { readOnly?: boolean }, status: MeetingStatusValue): string | null {
  if (!access.isOrganizer) return MEETING_MSG.onlyOrganizer;
  if (access.readOnly) return MEETING_MSG.readOnly;
  if (status === "CANCELLED") return MEETING_MSG.cancelled;
  if (status === "DONE") return MEETING_MSG.done;
  return null;
}

// ---------- RSVP ----------

export interface RsvpRow {
  userId: string;
  rsvp: MeetingRsvpValue;
}

/**
 * Người tham dự sau khi sửa danh sách: người còn lại giữ trả lời cũ, người mới = Chờ trả lời; Organizer không nằm trong danh sách (luôn
 * Tham dự). Sửa không tạo cuộc họp mới (AC7) — chỉ thay danh sách của chính cuộc họp đó.
 */
export function nextAttendees(prev: readonly RsvpRow[], nextIds: readonly string[], organizerId: string): RsvpRow[] {
  const old = new Map(prev.map((row) => [row.userId, row.rsvp]));
  const seen = new Set<string>();
  const out: RsvpRow[] = [];
  for (const id of nextIds) {
    if (id === organizerId || seen.has(id)) continue;
    seen.add(id);
    out.push({ userId: id, rsvp: old.get(id) ?? "PENDING" });
  }
  return out;
}

/** Đổi RSVP của 1 người: chỉ dòng của người đó đổi (AC4). */
export function applyRsvp(rows: readonly RsvpRow[], userId: string, rsvp: MeetingRsvpChoice): RsvpRow[] {
  return rows.map((row) => (row.userId === userId ? { ...row, rsvp } : row));
}

export function rsvpCounts(rows: readonly { rsvp: MeetingRsvpValue }[]): Record<MeetingRsvpValue, number> {
  const out: Record<MeetingRsvpValue, number> = { PENDING: 0, ACCEPTED: 0, TENTATIVE: 0, DECLINED: 0 };
  for (const row of rows) out[row.rsvp] += 1;
  return out;
}

// ---------- Trùng lịch (chỉ lịch trong Ogs OS) ----------

export interface BusyBlock {
  id: string;
  startAt: Date;
  endAt: Date;
  /** Chủ lịch. */
  userId: string;
  /** Người được mời (đã bỏ người Từ chối). */
  attendeeIds: readonly string[];
}

export interface MeetingConflict {
  userId: string;
  /** Các khoảng bận chồng lên giờ họp (đã sắp theo giờ bắt đầu). */
  busy: { startAt: Date; endAt: Date }[];
}

/**
 * Người (Organizer + người tham dự) có lịch khác chồng giờ với [startAt, endAt): chồng khi bắt đầu kia < kết thúc này VÀ kết thúc kia >
 * bắt đầu này (chạm mép không tính). Bỏ chính cuộc họp đang sửa (`excludeId`). Thứ tự theo danh sách người.
 */
export function findMeetingConflicts(
  candidate: { startAt: Date; endAt: Date; excludeId?: string | null },
  people: readonly string[],
  blocks: readonly BusyBlock[],
): MeetingConflict[] {
  const start = candidate.startAt.getTime();
  const end = candidate.endAt.getTime();
  const out: MeetingConflict[] = [];
  for (const userId of [...new Set(people)]) {
    const busy = blocks
      .filter((b) => b.id !== candidate.excludeId && (b.userId === userId || b.attendeeIds.includes(userId)))
      .filter((b) => b.startAt.getTime() < end && b.endAt.getTime() > start)
      .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
      .map((b) => ({ startAt: b.startAt, endAt: b.endAt }));
    if (busy.length > 0) out.push({ userId, busy });
  }
  return out;
}

// ---------- Hiển thị trên lịch (Công việc V3) ----------

export interface MeetingCalendarItem {
  id: string;
  title: string;
  /** ISO. */
  startAt: string;
  endAt: string;
  status: MeetingStatusValue;
  /** Trả lời của người xem (null = người xem là Organizer / không có trong danh sách). */
  myRsvp: MeetingRsvpValue | null;
  /** OGS-372: badge đồng bộ Google (null = không đồng bộ). */
  sync?: MeetingSyncBadge | null;
}

/** OGS-372: 5 trạng thái đồng bộ Google của Meeting (cùng giá trị với GoogleSyncState trong DB). */
export type MeetingSyncBadge = "NOT_CONNECTED" | "PENDING" | "SYNCED" | "ERROR" | "CONFLICT";

export interface MeetingDayItem {
  key: string;
  id: string;
  title: string;
  day: Ymd;
  /** "HH:mm" giờ VN của ngày bắt đầu. */
  time: string;
  /** "HH:mm" kết thúc (cùng ngày) — qua ngày khác → "24:00". */
  endTime: string;
  status: MeetingStatusValue;
  myRsvp: MeetingRsvpValue | null;
  sync: MeetingSyncBadge | null;
}

const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** 1 cuộc họp → mục của ngày bắt đầu (giờ VN). */
export function meetingDayItem(item: MeetingCalendarItem): MeetingDayItem {
  const start = new Date(item.startAt);
  const end = new Date(item.endAt);
  const day = vnYmd(start);
  return {
    key: `meeting:${item.id}`,
    id: item.id,
    title: item.title,
    day,
    time: hhmm(vnMinuteOfDay(start)),
    endTime: vnYmd(end) === day ? hhmm(vnMinuteOfDay(end)) : "24:00",
    status: item.status,
    myRsvp: item.myRsvp,
    sync: item.sync ?? null,
  };
}

/** Cuộc họp theo ngày trong [start, end] (Ymd, tính cả 2 đầu), mỗi ngày sắp theo giờ — không trùng khi ghép nhiều tháng. */
export function meetingsByDay(items: readonly MeetingCalendarItem[], range: { start: Ymd; end: Ymd }): Map<Ymd, MeetingDayItem[]> {
  const out = new Map<Ymd, MeetingDayItem[]>();
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const day = meetingDayItem(item);
    if (day.day < range.start || day.day > range.end) continue;
    const list = out.get(day.day) ?? [];
    list.push(day);
    out.set(day.day, list);
  }
  for (const list of out.values()) list.sort((a, b) => (a.time === b.time ? a.title.localeCompare(b.title, "vi") : a.time < b.time ? -1 : 1));
  return out;
}

/** Cuộc họp đã hủy → gạch ngang trên lịch. */
export const meetingStruck = (status: MeetingStatusValue): boolean => status === "CANCELLED";
