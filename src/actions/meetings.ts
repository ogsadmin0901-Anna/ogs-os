"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { requireCalendarAccess } from "@/lib/time-block-access";
import { parseInput } from "@/lib/validations/goal";
import { googleConfig } from "@/lib/google/config";
import { resolveConflict } from "@/lib/google/meeting-gsync-push";
import {
  meetingConflictChoiceSchema,
  meetingConflictSchema,
  meetingIdSchema,
  meetingInputSchema,
  meetingRangeSchema,
  meetingRsvpSchema,
  meetingScopeSchema,
  type MeetingInputData,
} from "@/lib/validations/meeting";
import { vnYmd } from "@/lib/calendar-time";
import {
  MEETING_SERIES_MSG,
  reminderReset,
  reminderToDb,
  SERIES_ERROR_MSG,
  seriesEditError,
  seriesError,
  seriesOccurrences,
  sessionsInScope,
  timesOnDay,
  type MeetingScope,
} from "@/lib/meetings/meeting-series-model";
import {
  canTransition,
  editError,
  guestDecision,
  MEETING_MSG,
  MEETING_OTHER_AREA,
  MEETING_TIME_MSG,
  meetingTimeError,
  nextAttendees,
  parseGuestEmails,
  type MeetingCalendarItem,
  type MeetingRsvpChoice,
} from "@/lib/meetings/meeting-model";
import {
  CALENDAR_PATH,
  canInviteGuests,
  conflictPeople,
  findMeetingRow,
  googleConnected,
  googleConnectedSet,
  googleReconnectSet,
  listMeetingsFor,
  loadConflicts,
  loadViewableMeeting,
  MEETING_SELECT,
  meetingAreaOptions,
  meetingDetailOf,
  meetingPeople,
  notifyMeeting,
  pushMeetingsInBackground,
  pushMeetingToGoogle,
  rangeText,
  seriesText,
  resolveMeetingAttendees,
  resolveMeetingClient,
  resolveMeetingSpace,
  resolveOrganizer,
  touchesGoogle,
  type MeetingRow,
} from "@/lib/meetings/meeting-server";
import type {
  MeetingConflictChoice,
  MeetingConflictView,
  MeetingDetail,
  MeetingFormSetup,
  MeetingInput,
  MeetingSaveResult,
  MeetingWarning,
} from "@/lib/meetings/meeting-types";
import type { AuthSession } from "@/lib/require-auth";
import type { CalendarAccess } from "@/lib/time-block-access";

// OGS-371 — Meeting (Create Studio V3 · nút Tạo Meeting). Server action = endpoint POST public → mọi hàm tự kiểm đăng nhập, dữ liệu vào
// (zod — src/lib/validations/meeting.ts) và quyền (src/lib/meetings/meeting-model.ts meetingAccess):
//  - 1 cuộc họp = 1 dòng time_block (isMeeting) → 1 Meeting ID cho mọi người tham dự; sửa / hủy cập nhật chính dòng đó (không tạo bản mới).
//  - Tạo: thành viên space (trừ vai chỉ xem) của Không gian đã chọn; người chủ trì mặc định là người tạo. Người tham dự = Chờ trả lời.
//  - Sửa / hủy / hoàn thành / thử lại đồng bộ: người chủ trì. Đổi trả lời (RSVP): chính người tham dự. Xem: người tham dự + thành viên space.
//  - Trùng lịch (chỉ lịch Ogs OS): checkMeetingConflicts — form cảnh báo vàng, không chặn lưu.
//  - Google (time-block-sync): bật đồng bộ cần người chủ trì đã kết nối Google; chưa kết nối → lưu cuộc họp, bỏ phần Google + khách ngoài,
//    trả cảnh báo. Google lỗi → cuộc họp vẫn lưu, trạng thái "Lỗi đồng bộ" + Thử lại.
//  - Meeting không phải việc: không vào 4 thẻ số, Workload, KPI (các số đó chỉ đếm WorkItem).
//  - OGS-372: đồng bộ 2 chiều (src/lib/google/meeting-gsync*.ts) — sau khi lưu đẩy lên lịch "OGS Meeting" của Chủ trì; badge 5 trạng thái;
//    Xung đột → Chủ trì chọn "Giữ bản OS" / "Lấy bản Google"; cuộc họp từ Google do người ngoài tổ chức → chỉ xem (chỉ đổi RSVP của mình).

function timeOrThrow(startAt: Date, endAt: Date, allowOvernight = false): void {
  const error = meetingTimeError(startAt, endAt, { allowOvernight });
  if (error) throw new ActionError(MEETING_TIME_MSG[error]);
}

/** Lỗi DB → câu dễ hiểu (không lộ chi tiết Prisma). */
async function guardWrite<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof ActionError) throw err;
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") throw new ActionError(MEETING_MSG.notFound);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(MEETING_MSG.attendeeNotFound);
    console.error("[meetings] ghi cuộc họp thất bại", err);
    throw new ActionError("Không lưu được cuộc họp, vui lòng thử lại");
  }
}

/** Ghi nhiều buổi (chuỗi lặp tối đa 100 buổi) trong 1 giao dịch — nới thời gian chờ mặc định 5 giây. */
const LONG_TX = { maxWait: 10_000, timeout: 60_000 } as const;

interface ResolvedMeeting {
  spaceId: string | null;
  area: MeetingInputData["area"];
  client: { customerId: string | null; brandId: string | null; projectId: string | null };
  organizerId: string;
  attendeeIds: string[];
  guestEmails: string[];
  googleSync: boolean;
  warnings: MeetingWarning[];
}

const areaOfRow = (row: Pick<MeetingRow, "meetingArea">): string => row.meetingArea ?? MEETING_OTHER_AREA;

/**
 * Kiểm + ghép dữ liệu form (dùng chung tạo / sửa): Không gian → space, khách, người chủ trì, người tham dự, khách ngoài, Google.
 * OGS-413 (Review OGS-371) — khi SỬA (`prev`): quyền theo Chủ trì của cuộc họp, không theo người đang sửa — giữ nguyên Chủ trì / Không gian /
 * khách thì dùng lại giá trị đang có (không kiểm lại quyền xếp lịch hộ, quyền tạo ở Không gian); chỉ phần đổi mới phải kiểm. Cuộc họp cũ
 * đang qua nửa đêm: chỉ báo lỗi khi đổi ngày / giờ.
 */
async function resolveInput(session: AuthSession, access: CalendarAccess, data: MeetingInputData, prev: MeetingRow | null = null): Promise<ResolvedMeeting> {
  const timeKept = !!prev && prev.startAt.getTime() === data.startAt.getTime() && prev.endAt.getTime() === data.endAt.getTime();
  timeOrThrow(data.startAt, data.endAt, timeKept);
  const areaKept = !!prev && areaOfRow(prev) === data.area;
  const spaceId = areaKept ? prev.spaceId : await resolveMeetingSpace(session, access, data.area);
  const clientKept =
    areaKept &&
    prev.customerId === (data.customerId ?? null) &&
    prev.brandId === (data.brandId ?? null) &&
    prev.projectId === (data.projectId ?? null);
  const client =
    data.area === "CLIENTS" && spaceId
      ? clientKept && prev.customerId
        ? { customerId: prev.customerId, brandId: prev.brandId, projectId: prev.projectId }
        : await resolveMeetingClient(session, spaceId, data)
      : { customerId: null, brandId: null, projectId: null };
  const organizerId = await resolveOrganizer(access, data.organizerId, prev?.userId ?? null);
  const attendeeIds = await resolveMeetingAttendees(data.attendeeIds, organizerId);
  const parsed = parseGuestEmails(data.guestEmails.join(","));
  if (parsed.invalid.length > 0) throw new ActionError(MEETING_MSG.guestEmailInvalid.replace("{email}", parsed.invalid[0]));
  const connected = data.googleSync || parsed.emails.length > 0 ? await googleConnected(organizerId) : false;
  const warnings: MeetingWarning[] = [];
  const googleSync = data.googleSync && connected;
  if (data.googleSync && !connected) warnings.push("googleNotConnected");
  // Email khách đã có trên cuộc họp (sửa họp) — giữ được dù người sửa không có quyền mời khách.
  const kept = new Set((prev?.guests ?? []).map((g) => g.email.toLowerCase()));
  const newCount = parsed.emails.filter((e) => !kept.has(e)).length;
  const decision = guestDecision({
    canInvite: newCount > 0 ? await canInviteGuests(session) : false,
    googleConnected: connected,
    googleSync,
    count: parsed.emails.length,
    newCount,
  });
  if (decision === "denied") throw new ActionError(MEETING_MSG.guestDenied);
  // Chưa kết nối Google / tắt đồng bộ → không lưu khách ngoài (Ogs OS không tự gửi lời mời qua email).
  const guestEmails = decision === "ok" ? parsed.emails : [];
  if (decision === "needGoogle") warnings.push("guestsDropped");
  return { spaceId, area: data.area, client, organizerId, attendeeIds, guestEmails, googleSync, warnings };
}

// ==================== Đọc ====================

/** Dữ liệu mở form Tạo / Sửa cuộc họp: Không gian tạo được, người mời được, người chủ trì chọn được, quyền mời khách ngoài. */
export async function getMeetingFormSetup(): Promise<MeetingFormSetup> {
  const session = await requireAuth();
  const access = await requireCalendarAccess();
  const [areas, { people, organizers }, canGuests] = await Promise.all([
    meetingAreaOptions(session, access),
    meetingPeople(access),
    canInviteGuests(session),
  ]);
  const ids = organizers.map((p) => p.id);
  const [connected, reconnect] = await Promise.all([googleConnectedSet(ids), googleReconnectSet(ids)]);
  const me = people.find((p) => p.id === access.actorId) ?? { id: access.actorId, name: access.actorName, avatarUrl: null };
  return {
    me,
    people,
    organizers: organizers.map((p) => ({ ...p, googleConnected: connected.has(p.id), googleReconnect: reconnect.has(p.id) })),
    areas,
    canInviteGuests: canGuests,
    googleConfigured: googleConfig() !== null,
  };
}

/** Chi tiết 1 cuộc họp (Meeting ID = id sự kiện Lịch) — người tham dự, thành viên space, Admin. */
export async function getMeeting(id: string): Promise<MeetingDetail> {
  const meetingId = parseInput(meetingIdSchema, id);
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, meetingId);
  return meetingDetailOf(row, can, access.actorId);
}

/** Cuộc họp của tôi (chủ trì / được mời) trong [from, to] — chip Họp trên lịch Công việc V3. */
export async function listMyMeetings(input: { from: string; to: string }): Promise<MeetingCalendarItem[]> {
  const { from, to } = parseInput(meetingRangeSchema, input);
  const access = await requireCalendarAccess();
  return listMeetingsFor(access.actorId, from, to);
}

/**
 * Báo trùng lịch (chỉ lịch trong Ogs OS) của người chủ trì + người tham dự — chỉ cảnh báo, không chặn lưu.
 * OGS-413 (Review OGS-371): chỉ xét người trong danh sách người của form (conflictPeople) — id lạ / tài khoản hệ thống bị bỏ.
 */
export async function checkMeetingConflicts(input: {
  startAt: string;
  endAt: string;
  organizerId?: string | null;
  attendeeIds: string[];
  excludeId?: string | null;
}): Promise<MeetingConflictView[]> {
  const data = parseInput(meetingConflictSchema, input);
  const access = await requireCalendarAccess();
  if (meetingTimeError(data.startAt, data.endAt, { allowOvernight: true })) return [];
  return loadConflicts({
    startAt: data.startAt,
    endAt: data.endAt,
    people: await conflictPeople(access, data.organizerId, data.attendeeIds),
    excludeId: data.excludeId,
  });
}

// ==================== Ghi ====================

const LIGHT_SELECT = { id: true, userId: true, title: true, startAt: true, endAt: true, googleSync: true } as const;
const ymdDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

/**
 * Tạo cuộc họp. Không lặp → 1 dòng, 1 Meeting ID. OGS-413: có lặp → 1 chuỗi + N buổi (mỗi buổi 1 Meeting ID, cùng giờ trong ngày) trong 1
 * giao dịch; vượt 1 năm / 100 buổi → báo lỗi, không tạo gì. Người tham dự = Chờ trả lời, người chủ trì = Tham dự. Nhắc trước + tài liệu
 * chuẩn bị chép vào từng buổi. Google: buổi đầu đồng bộ ngay (lấy cảnh báo), các buổi sau chạy nền — mỗi buổi gọi đồng bộ đúng 1 lần.
 */
export async function createMeeting(input: MeetingInput): Promise<MeetingSaveResult> {
  const data = parseInput(meetingInputSchema, input);
  const session = await requireAuth();
  const access = await requireCalendarAccess();
  const r = await resolveInput(session, access, data);
  const startDay = vnYmd(data.startAt);
  let occurrences = [{ startAt: data.startAt, endAt: data.endAt }];
  if (data.repeat !== "NONE") {
    const error = seriesError(startDay, data.repeat, data.repeatUntil);
    if (error) throw new ActionError(SERIES_ERROR_MSG[error]);
    occurrences = seriesOccurrences(data, data.repeat, data.repeatUntil!);
  }
  const reminderMinutes = reminderToDb(data.reminderMinutes ?? null);
  const rows = await guardWrite(() =>
    db.$transaction(async (tx) => {
      const series =
        data.repeat !== "NONE"
          ? await tx.meetingSeries.create({
              data: { frequency: data.repeat, startDate: ymdDate(startDay), endDate: ymdDate(data.repeatUntil!), createdById: access.actorId },
              select: { id: true },
            })
          : null;
      const out = [];
      for (const occ of occurrences) {
        out.push(
          await tx.timeBlock.create({
            data: {
              isMeeting: true,
              meetingStatus: "SCHEDULED",
              meetingArea: r.area === MEETING_OTHER_AREA ? null : r.area,
              spaceId: r.spaceId,
              ...r.client,
              userId: r.organizerId,
              createdById: access.actorId,
              title: data.title,
              notes: data.agenda,
              startAt: occ.startAt,
              endAt: occ.endAt,
              meetingMode: data.mode,
              location: data.location,
              workingLink: data.workingLink,
              googleSync: r.googleSync,
              seriesId: series?.id ?? null,
              reminderMinutes,
              attendees: { create: r.attendeeIds.map((userId) => ({ userId, rsvp: "PENDING" as const })) },
              guests: { create: r.guestEmails.map((email) => ({ email })) },
              meetingPrepDocs: { create: data.prepDocs.map((d) => ({ title: d.title, url: d.url, createdById: access.actorId })) },
            },
            select: LIGHT_SELECT,
          }),
        );
      }
      return out;
    }, LONG_TX),
  );
  const first = rows[0];
  const warnings = [...r.warnings];
  const googleWarning = first.googleSync ? await pushMeetingToGoogle(first) : null;
  if (googleWarning && !warnings.includes(googleWarning)) warnings.push(googleWarning);
  if (r.googleSync) pushMeetingsInBackground(rows.slice(1).map((row) => row.id));
  const range = rangeText(first) + (rows.length > 1 ? ` · ${seriesText(data.repeat, data.repeatUntil!, rows.length)}` : "");
  notifyMeeting(access.actorId, [
    { userIds: [first.userId], heading: "Cuộc họp mới", message: `${access.actorName} đã xếp cuộc họp “${first.title}” cho bạn chủ trì · ${range}`, startAt: first.startAt },
    { userIds: r.attendeeIds, heading: "Lời mời họp", message: `${access.actorName} đã mời bạn họp “${first.title}” · ${range}`, startAt: first.startAt },
  ]);
  revalidatePath(CALENDAR_PATH);
  return { id: first.id, warnings, count: rows.length };
}

/** Cuộc họp người gọi là người chủ trì và còn sửa được. */
async function loadOwnMeeting(id: string): Promise<{ row: MeetingRow; access: CalendarAccess }> {
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, id);
  const error = editError(can, row.meetingStatus ?? "SCHEDULED");
  if (error) throw new ActionError(error);
  return { row, access };
}

/** Các buổi bị đụng theo phạm vi (OGS-413): "Chỉ buổi này" → chính buổi đó; "Cả chuỗi" → buổi đó + các buổi chưa bắt đầu của chuỗi. */
async function scopeIds(row: MeetingRow, scope: MeetingScope): Promise<string[]> {
  if (scope === "one") return [row.id];
  if (!row.seriesId) throw new ActionError(MEETING_SERIES_MSG.notSeries);
  const siblings = await db.timeBlock.findMany({
    where: { seriesId: row.seriesId, isMeeting: true, userId: row.userId },
    select: { id: true, startAt: true, meetingStatus: true },
  });
  return sessionsInScope(
    "series",
    { id: row.id, startAt: row.startAt, status: row.meetingStatus ?? "SCHEDULED" },
    siblings.map((s) => ({ id: s.id, startAt: s.startAt, status: s.meetingStatus ?? "SCHEDULED" })),
    new Date(),
  );
}

/**
 * Sửa cuộc họp: cập nhật CHÍNH cuộc họp đó (AC7). Người tham dự còn lại giữ trả lời, người mới = Chờ trả lời.
 * OGS-413 — `scope`: "Chỉ buổi này" (mặc định) hoặc "Cả chuỗi" (buổi đang mở + các buổi chưa bắt đầu; buổi đã qua giữ nguyên). Cả chuỗi:
 * buổi đang mở nhận mọi thay đổi; các buổi khác nhận tiêu đề, giờ (giữ ngày của từng buổi — kể cả buổi đang mở), người tham dự, hình thức +
 * địa điểm, nhắc trước — ghi đè cả buổi đã sửa riêng trước đó. Không đổi kiểu lặp (muốn đổi: hủy chuỗi rồi tạo mới). Đổi giờ / mốc nhắc →
 * xoá dấu đã nhắc để nhắc lại theo giờ mới.
 */
export async function updateMeeting(id: string, input: MeetingInput, scope: MeetingScope = "one"): Promise<MeetingSaveResult> {
  const meetingId = parseInput(meetingIdSchema, id);
  const parsed = parseInput(meetingInputSchema, input);
  const sc = parseInput(meetingScopeSchema, scope);
  const session = await requireAuth();
  const { row: prev, access } = await loadOwnMeeting(meetingId);
  // Cả chuỗi: giữ ngày của buổi đang mở, chỉ lấy giờ.
  const data = sc === "series" ? { ...parsed, ...timesOnDay(parsed, vnYmd(prev.startAt)) } : parsed;
  const r = await resolveInput(session, access, data, prev);
  // Cả chuỗi không đổi Chủ trì (chỉ buổi đang mở đổi người → chuỗi bị tách, vì các buổi nhận ra nhau theo Chủ trì).
  const organizerError = seriesEditError(sc, prev.userId, r.organizerId);
  if (organizerError) throw new ActionError(organizerError);
  const reminderMinutes = data.reminderMinutes === undefined ? prev.reminderMinutes : reminderToDb(data.reminderMinutes);
  const ids = await scopeIds(prev, sc);
  const others = ids.filter((x) => x !== meetingId);
  const siblings = others.length
    ? await db.timeBlock.findMany({
        where: { id: { in: others }, isMeeting: true, meetingStatus: "SCHEDULED" },
        select: { id: true, startAt: true, endAt: true, userId: true, reminderMinutes: true, attendees: { select: { userId: true, rsvp: true, respondedAt: true } } },
      })
    : [];
  const prevRsvp = new Map(prev.attendees.map((a) => [a.userId, a]));
  const attendees = nextAttendees(prev.attendees, r.attendeeIds, r.organizerId);
  const prevGuests = new Map(prev.guests.map((g) => [g.email, g.rsvp]));
  const row = await guardWrite(() =>
    db.$transaction(async (tx) => {
      // Chỉ sửa khi cuộc họp vẫn Đã lên lịch (2 người cùng thao tác: hủy trước → không ghi đè).
      const { count } = await tx.timeBlock.updateMany({
        where: { id: meetingId, isMeeting: true, meetingStatus: "SCHEDULED" },
        data: {
          meetingArea: r.area === MEETING_OTHER_AREA ? null : r.area,
          spaceId: r.spaceId,
          ...r.client,
          userId: r.organizerId,
          title: data.title,
          notes: data.agenda,
          startAt: data.startAt,
          endAt: data.endAt,
          meetingMode: data.mode,
          location: data.location,
          workingLink: data.workingLink,
          googleSync: r.googleSync,
          reminderMinutes,
        },
      });
      if (count === 0) throw new ActionError(MEETING_MSG.cancelled);
      await tx.timeBlockAttendee.deleteMany({ where: { blockId: meetingId } });
      await tx.timeBlockAttendee.createMany({
        data: attendees.map((a) => ({ blockId: meetingId, userId: a.userId, rsvp: a.rsvp, respondedAt: prevRsvp.get(a.userId)?.respondedAt ?? null })),
      });
      await tx.timeBlockGuest.deleteMany({ where: { blockId: meetingId } });
      await tx.timeBlockGuest.createMany({ data: r.guestEmails.map((email) => ({ blockId: meetingId, email, rsvp: prevGuests.get(email) ?? "PENDING" })) });
      const resetIds: string[] = [];
      if (reminderReset(prev, { startAt: data.startAt, reminderMinutes })) resetIds.push(meetingId);
      // Cả chuỗi: các buổi chưa bắt đầu nhận tiêu đề, giờ (ngày của từng buổi), người tham dự, hình thức + địa điểm, nhắc trước.
      for (const s of siblings) {
        const times = timesOnDay(data, vnYmd(s.startAt));
        const { count: n } = await tx.timeBlock.updateMany({
          where: { id: s.id, isMeeting: true, meetingStatus: "SCHEDULED" },
          data: { title: data.title, ...times, meetingMode: data.mode, location: data.location, reminderMinutes },
        });
        if (n === 0) continue;
        const old = new Map(s.attendees.map((a) => [a.userId, a]));
        await tx.timeBlockAttendee.deleteMany({ where: { blockId: s.id } });
        await tx.timeBlockAttendee.createMany({
          data: nextAttendees(s.attendees, r.attendeeIds, s.userId).map((a) => ({
            blockId: s.id,
            userId: a.userId,
            rsvp: a.rsvp,
            respondedAt: old.get(a.userId)?.respondedAt ?? null,
          })),
        });
        if (reminderReset(s, { startAt: times.startAt, reminderMinutes })) resetIds.push(s.id);
      }
      if (resetIds.length) await tx.meetingReminder.deleteMany({ where: { meetingId: { in: resetIds } } });
      return tx.timeBlock.findUniqueOrThrow({ where: { id: meetingId }, select: MEETING_SELECT });
    }, LONG_TX),
  );
  const warnings = [...r.warnings];
  const googleWarning = touchesGoogle(row) || touchesGoogle(prev) ? await pushMeetingToGoogle(row) : null;
  if (googleWarning && !warnings.includes(googleWarning)) warnings.push(googleWarning);
  if (siblings.length) pushMeetingsInBackground(siblings.map((s) => s.id), { onlyTouchingGoogle: true });
  // Thông báo: người mới được mời · người còn lại khi đổi giờ.
  const before = new Set(prev.attendees.map((a) => a.userId));
  const added = r.attendeeIds.filter((uid) => !before.has(uid));
  const kept = r.attendeeIds.filter((uid) => before.has(uid));
  const oldRange = rangeText(prev);
  const newRange = rangeText(row);
  const whole = siblings.length ? ` (cả chuỗi, ${siblings.length + 1} buổi)` : "";
  notifyMeeting(access.actorId, [
    { userIds: added, heading: "Lời mời họp", message: `${access.actorName} đã mời bạn họp “${row.title}” · ${newRange}${whole}`, startAt: row.startAt },
    ...(oldRange !== newRange
      ? [{ userIds: kept, heading: "Cuộc họp đổi giờ", message: `${access.actorName} đã dời cuộc họp “${row.title}” sang ${newRange}${whole}`, startAt: row.startAt }]
      : []),
  ]);
  revalidatePath(CALENDAR_PATH);
  return { id: row.id, warnings, count: 1 + siblings.length };
}

/**
 * Đổi trạng thái: Đã lên lịch → Hoàn thành / Đã hủy (người chủ trì). Hủy → xoá sự kiện Google (người được mời nhận thư hủy).
 * OGS-413: hủy "Cả chuỗi" = buổi đang mở + các buổi chưa bắt đầu (buổi đã qua giữ nguyên, kể cả biên bản).
 */
async function setStatus(id: string, to: "DONE" | "CANCELLED", scope: MeetingScope = "one"): Promise<MeetingSaveResult> {
  const meetingId = parseInput(meetingIdSchema, id);
  const { row: prev, access } = await loadOwnMeeting(meetingId);
  if (!canTransition(prev.meetingStatus ?? "SCHEDULED", to)) throw new ActionError(MEETING_MSG.cancelled);
  const ids = to === "CANCELLED" ? await scopeIds(prev, scope) : [meetingId];
  const others = ids.filter((x) => x !== meetingId);
  const changedOthers = await guardWrite(() =>
    db.$transaction(async (tx) => {
      const { count } = await tx.timeBlock.updateMany({ where: { id: meetingId, isMeeting: true, meetingStatus: "SCHEDULED" }, data: { meetingStatus: to } });
      if (count === 0) throw new ActionError(MEETING_MSG.cancelled);
      if (others.length === 0) return [];
      const still = await tx.timeBlock.findMany({ where: { id: { in: others }, isMeeting: true, meetingStatus: "SCHEDULED" }, select: { id: true } });
      await tx.timeBlock.updateMany({ where: { id: { in: still.map((s) => s.id) }, meetingStatus: "SCHEDULED" }, data: { meetingStatus: to } });
      return still.map((s) => s.id);
    }),
  );
  const row = await findMeetingRow(meetingId);
  if (!row) throw new ActionError(MEETING_MSG.notFound);
  const warnings: MeetingWarning[] = [];
  const googleWarning = to === "CANCELLED" && touchesGoogle(prev) ? await pushMeetingToGoogle(row) : null;
  if (googleWarning && !warnings.includes(googleWarning)) warnings.push(googleWarning);
  if (to === "CANCELLED" && changedOthers.length) pushMeetingsInBackground(changedOthers, { onlyTouchingGoogle: true });
  if (to === "CANCELLED") {
    const whole = changedOthers.length ? ` — cả chuỗi, ${changedOthers.length + 1} buổi từ buổi này` : "";
    notifyMeeting(access.actorId, [
      {
        userIds: row.attendees.map((a) => a.userId),
        heading: "Cuộc họp bị hủy",
        message: `${access.actorName} đã hủy cuộc họp “${row.title}” (${rangeText(row)})${whole}`,
        startAt: row.startAt,
      },
    ]);
  }
  revalidatePath(CALENDAR_PATH);
  return { id: row.id, warnings, count: 1 + changedOthers.length };
}

/** Hủy cuộc họp (người chủ trì). Cuộc họp vẫn còn trên Lịch (gạch ngang), không mở lại được. OGS-413: `scope` "one" | "series". */
export async function cancelMeeting(id: string, scope: MeetingScope = "one"): Promise<MeetingSaveResult> {
  return setStatus(id, "CANCELLED", parseInput(meetingScopeSchema, scope));
}

/** Đánh dấu cuộc họp Hoàn thành (người chủ trì). */
export async function completeMeeting(id: string): Promise<MeetingSaveResult> {
  return setStatus(id, "DONE");
}

/** Đổi trả lời của CHÍNH người gọi (Tham dự / Có thể / Từ chối) — chỉ dòng của người đó đổi (AC4). */
export async function setMeetingRsvp(id: string, rsvp: MeetingRsvpChoice): Promise<MeetingDetail> {
  const meetingId = parseInput(meetingIdSchema, id);
  const choice = parseInput(meetingRsvpSchema, rsvp);
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, meetingId);
  if (!can.isAttendee || can.isOrganizer) throw new ActionError(MEETING_MSG.notAttendee);
  if (!can.canRsvp) throw new ActionError(MEETING_MSG.rsvpCancelled);
  const { count } = await guardWrite(() =>
    db.timeBlockAttendee.updateMany({
      where: { blockId: meetingId, userId: access.actorId, block: { meetingStatus: { not: "CANCELLED" } } },
      data: { rsvp: choice, respondedAt: new Date() },
    }),
  );
  if (count === 0) throw new ActionError(MEETING_MSG.rsvpCancelled);
  if (choice === "DECLINED" && row.userId !== access.actorId) {
    notifyMeeting(access.actorId, [
      { userIds: [row.userId], heading: "Từ chối họp", message: `${access.actorName} sẽ không tham dự cuộc họp “${row.title}” · ${rangeText(row)}`, startAt: row.startAt },
    ]);
  }
  revalidatePath(CALENDAR_PATH);
  const { row: next, can: nextCan } = await loadViewableMeeting(access, meetingId);
  return meetingDetailOf(next, nextCan, access.actorId);
}

/** Thử lại đồng bộ Google Calendar (người chủ trì) — cuộc họp đang Lỗi / Chờ đồng bộ. Thử lại không tạo event thứ 2 (id event cố định). */
export async function retryMeetingGoogleSync(id: string): Promise<MeetingDetail> {
  const meetingId = parseInput(meetingIdSchema, id);
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, meetingId);
  if (!can.isOrganizer) throw new ActionError(MEETING_MSG.onlyOrganizerSync);
  if (row.googleSync && !(await googleConnected(row.userId))) throw new ActionError(MEETING_MSG.googleNotConnected);
  if (row.googleSync && (await googleReconnectSet([row.userId])).has(row.userId) && !row.googleMeetingLinks.some((l) => l.calendarId.startsWith("primary:"))) {
    throw new ActionError(MEETING_MSG.googleReconnect);
  }
  await pushMeetingToGoogle(row, { force: true });
  revalidatePath(CALENDAR_PATH);
  const { row: next, can: nextCan } = await loadViewableMeeting(access, meetingId);
  return meetingDetailOf(next, nextCan, access.actorId);
}

/** OGS-372: Chủ trì chọn bản khi Xung đột — "Giữ bản OS" đẩy bản OS lên Google; "Lấy bản Google" ghi bản Google vào cuộc họp. */
export async function resolveMeetingConflict(id: string, choice: MeetingConflictChoice): Promise<MeetingDetail> {
  const meetingId = parseInput(meetingIdSchema, id);
  const picked = parseInput(meetingConflictChoiceSchema, choice);
  const access = await requireCalendarAccess();
  const { row, can } = await loadViewableMeeting(access, meetingId);
  if (!can.isOrganizer) throw new ActionError(MEETING_MSG.onlyOrganizerSync);
  if (!row.googleMeetingLinks.some((l) => l.userId === row.userId && l.syncState === "CONFLICT")) throw new ActionError(MEETING_MSG.noConflict);
  await resolveConflict(meetingId, picked);
  revalidatePath(CALENDAR_PATH);
  const { row: next, can: nextCan } = await loadViewableMeeting(access, meetingId);
  return meetingDetailOf(next, nextCan, access.actorId);
}
