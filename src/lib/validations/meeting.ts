import { z } from "zod";
import {
  MEETING_AGENDA_MAX,
  MEETING_AREAS,
  MEETING_ATTENDEES_MAX,
  MEETING_GUESTS_MAX,
  MEETING_LOCATION_MAX,
  MEETING_MODES,
  MEETING_MSG,
  MEETING_RSVP_CHOICES,
  MEETING_TITLE_MAX,
  MEETING_WORKING_LINK_MAX,
} from "@/lib/meetings/meeting-model";

// OGS-371 — kiểm dữ liệu gửi lên các server action cuộc họp (src/actions/meetings.ts). Luật nghiệp vụ (giờ, quyền, khách ngoài): meeting-model.ts.

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const MEETING_INPUT_MSG = {
  id: "Mã cuộc họp không hợp lệ",
  title: "Nhập tên cuộc họp",
  titleMax: "Tên cuộc họp tối đa 200 ký tự",
  area: "Không gian không hợp lệ",
  mode: "Hình thức họp không hợp lệ",
  time: "Giờ bắt đầu / kết thúc không hợp lệ",
  locationMax: "Link họp / địa điểm tối đa 500 ký tự",
  agendaMax: "Agenda tối đa 2000 ký tự",
  workingLinkMax: "Working link tối đa 2000 ký tự",
  people: "Danh sách người tham dự không hợp lệ",
  guests: "Danh sách khách mời không hợp lệ",
  rsvp: "Trả lời không hợp lệ",
  range: "Khoảng ngày không hợp lệ",
  conflictChoice: "Lựa chọn không hợp lệ",
} as const;

const idSchema = z.string(MEETING_INPUT_MSG.id).min(1, MEETING_INPUT_MSG.id).max(40, MEETING_INPUT_MSG.id);
const optionalId = idSchema.nullish().transform((v) => v || null);
const instant = z.iso.datetime({ offset: true, error: MEETING_INPUT_MSG.time }).transform((iso) => new Date(iso));
const httpLink = (max: number, maxMsg: string) =>
  z
    .string(maxMsg)
    .trim()
    .max(max, maxMsg)
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), MEETING_MSG.linkInvalid);

export const meetingIdSchema = idSchema;

/** OGS-372: Chủ trì chọn bản khi Xung đột. */
export const meetingConflictChoiceSchema = z.enum(["keepOs", "takeGoogle"], MEETING_INPUT_MSG.conflictChoice);

export const meetingInputSchema = z
  .object({
    title: z.string(MEETING_INPUT_MSG.title).trim().min(1, MEETING_INPUT_MSG.title).max(MEETING_TITLE_MAX, MEETING_INPUT_MSG.titleMax),
    area: z.enum(MEETING_AREAS, MEETING_INPUT_MSG.area),
    customerId: optionalId,
    brandId: optionalId,
    projectId: optionalId,
    organizerId: optionalId,
    attendeeIds: z
      .array(idSchema, MEETING_INPUT_MSG.people)
      .max(MEETING_ATTENDEES_MAX, MEETING_MSG.tooManyAttendees)
      .transform((ids) => [...new Set(ids)]),
    guestEmails: z
      .array(z.string(MEETING_INPUT_MSG.guests).trim().toLowerCase().max(200, MEETING_INPUT_MSG.guests), MEETING_INPUT_MSG.guests)
      .max(MEETING_GUESTS_MAX, MEETING_MSG.tooManyGuests)
      .transform((list) => [...new Set(list.filter(Boolean))]),
    startAt: instant,
    endAt: instant,
    mode: z.enum(MEETING_MODES, MEETING_INPUT_MSG.mode),
    location: z
      .string(MEETING_INPUT_MSG.locationMax)
      .trim()
      .max(MEETING_LOCATION_MAX, MEETING_INPUT_MSG.locationMax)
      .nullish()
      .transform((v) => v || null),
    agenda: z
      .string(MEETING_INPUT_MSG.agendaMax)
      .trim()
      .max(MEETING_AGENDA_MAX, MEETING_INPUT_MSG.agendaMax)
      .nullish()
      .transform((v) => v || null),
    workingLink: httpLink(MEETING_WORKING_LINK_MAX, MEETING_INPUT_MSG.workingLinkMax),
    googleSync: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    // Online: ô "Link họp" phải là link http(s) (Offline: địa điểm là chữ tự do).
    if (data.mode === "ONLINE" && data.location && !/^https?:\/\/\S+$/i.test(data.location)) {
      ctx.addIssue({ code: "custom", message: MEETING_MSG.linkInvalid, path: ["location"] });
    }
  });

export type MeetingInputData = z.infer<typeof meetingInputSchema>;

export const meetingConflictSchema = z.object({
  startAt: instant,
  endAt: instant,
  organizerId: optionalId,
  attendeeIds: z.array(idSchema, MEETING_INPUT_MSG.people).max(MEETING_ATTENDEES_MAX, MEETING_MSG.tooManyAttendees),
  excludeId: optionalId,
});

export const meetingRsvpSchema = z.enum(MEETING_RSVP_CHOICES, MEETING_INPUT_MSG.rsvp);

/** Khoảng ngày của lịch (YYYY-MM-DD, tính cả 2 đầu) — tối đa 62 ngày. */
export const meetingRangeSchema = z
  .object({
    from: z.string(MEETING_INPUT_MSG.range).regex(/^\d{4}-\d{2}-\d{2}$/, MEETING_INPUT_MSG.range),
    to: z.string(MEETING_INPUT_MSG.range).regex(/^\d{4}-\d{2}-\d{2}$/, MEETING_INPUT_MSG.range),
  })
  .refine((r) => r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 <= 62, MEETING_INPUT_MSG.range);
