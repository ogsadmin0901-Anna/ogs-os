// Sự kiện QMS ↔ sự kiện Google Calendar có Google Meet (THUẦN — test: meet-event.test.ts).
// API: https://developers.google.com/calendar/api/v3/reference/events (conferenceDataVersion=1 để tạo Meet).

export const GOOGLE_TIME_ZONE = "Asia/Ho_Chi_Minh";

/** Nội dung QMS đồng bộ sang Google — so trước / sau để biết có cần cập nhật. */
export interface MeetEventInput {
  title: string;
  notes: string | null;
  startAt: Date;
  endAt: Date;
  /** Email Google mời vào sự kiện (đã bỏ người tổ chức) — được vào Meet thẳng, không phải "Xin tham gia". */
  attendeeEmails: string[];
  /** Link mở sự kiện trên QMS (ghi cuối mô tả). */
  qmsUrl: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email hợp lệ, chữ thường, không trùng, bỏ email người tổ chức (Google tự là chủ). */
export function attendeeEmailList(emails: Array<string | null | undefined>, organizerEmail: string | null): string[] {
  const organizer = organizerEmail?.trim().toLowerCase();
  const seen = new Set<string>();
  for (const raw of emails) {
    const email = raw?.trim().toLowerCase();
    if (email && EMAIL_RE.test(email) && email !== organizer) seen.add(email);
  }
  return [...seen].sort();
}

function description(input: MeetEventInput): string {
  const parts = [input.notes?.trim(), input.qmsUrl ? `Mở trên Ogs OS: ${input.qmsUrl}` : null].filter(Boolean);
  return parts.join("\n\n");
}

/** Body tạo / sửa sự kiện. `conferenceRequestId` có = xin Google tạo phòng Meet mới (id phải duy nhất mỗi lần tạo). */
export function buildEventBody(input: MeetEventInput, conferenceRequestId?: string): Record<string, unknown> {
  return {
    summary: input.title,
    description: description(input),
    start: { dateTime: input.startAt.toISOString(), timeZone: GOOGLE_TIME_ZONE },
    end: { dateTime: input.endAt.toISOString(), timeZone: GOOGLE_TIME_ZONE },
    attendees: input.attendeeEmails.map((email) => ({ email })),
    // Người được mời không tự sửa / mời thêm trên Google — QMS là nguồn sự thật.
    guestsCanModify: false,
    guestsCanInviteOthers: false,
    ...(conferenceRequestId
      ? { conferenceData: { createRequest: { requestId: conferenceRequestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
      : {}),
  };
}

interface GoogleEventLike {
  hangoutLink?: unknown;
  conferenceData?: {
    createRequest?: { status?: { statusCode?: unknown } };
    entryPoints?: Array<{ entryPointType?: unknown; uri?: unknown }>;
  };
}

/** Chỉ nhận link https://meet.google.com/… (không tin URL lạ trả về để hiện nút "Tham gia"). */
function meetOnly(uri: unknown): string | null {
  return typeof uri === "string" && /^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?.*)?$/i.test(uri) && uri.length <= 300 ? uri : null;
}

export function meetUrlOf(event: GoogleEventLike): string | null {
  const video = event.conferenceData?.entryPoints?.find((point) => point.entryPointType === "video");
  return meetOnly(video?.uri) ?? meetOnly(event.hangoutLink);
}

/** Google đôi khi tạo phòng Meet bất đồng bộ ("pending") → đọc lại sự kiện để lấy link. */
export function conferencePending(event: GoogleEventLike): boolean {
  return event.conferenceData?.createRequest?.status?.statusCode === "pending";
}

/**
 * Thay đổi cần đẩy sang Google: `changed` = có gì khác; `notify` = gửi email cập nhật cho người được mời (chỉ khi dời giờ /
 * đổi người — sửa tiêu đề / mô tả thì cập nhật im lặng, khỏi spam mail).
 */
export function meetEventChange(prev: MeetEventInput, next: MeetEventInput): { changed: boolean; notify: boolean } {
  const timeChanged = prev.startAt.getTime() !== next.startAt.getTime() || prev.endAt.getTime() !== next.endAt.getTime();
  const peopleChanged = prev.attendeeEmails.join(",") !== next.attendeeEmails.join(",");
  const textChanged = prev.title !== next.title || description(prev) !== description(next);
  return { changed: timeChanged || peopleChanged || textChanged, notify: timeChanged || peopleChanged };
}
