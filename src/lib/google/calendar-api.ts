import "server-only";
import { conferencePending, meetUrlOf } from "./meet-event";

// Google Calendar API v3 trên lịch "primary" của người đã kết nối (fetch, access token từ ./account.ts). OGS-372: thêm hàm theo từng lịch (cuối file).

const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TIMEOUT_MS = 10_000;

export type SendUpdates = "all" | "none";

export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** OGS-372: error.errors[0].reason của Google (vd rateLimitExceeded) — phân loại thử lại. */
    readonly reason: string | null = null,
  ) {
    super(message);
  }
}

/** OGS-372: không gọi được Google (mạng, quá 10 giây) — thử lại sau. */
export class GoogleNetworkError extends Error {}

async function call(token: string, url: string, init: RequestInit): Promise<Record<string, unknown> | null> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    throw new GoogleNetworkError(`Google Calendar không phản hồi: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status === 204) return null;
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: Array<{ reason?: unknown }> } } & Record<string, unknown>;
  if (!res.ok) {
    const reason = json.error?.errors?.[0]?.reason;
    throw new GoogleApiError(res.status, `Google Calendar ${res.status}: ${json.error?.message ?? ""}`.trim(), typeof reason === "string" ? reason : null);
  }
  return json;
}

function eventUrl(eventId: string, query: Record<string, string>): string {
  return `${EVENTS_URL}/${encodeURIComponent(eventId)}?${new URLSearchParams(query)}`;
}

export interface CreatedMeetEvent {
  eventId: string;
  meetUrl: string;
}

/** Tạo sự kiện + phòng Meet. Phòng đang "pending" → đọc lại tối đa 3 lần (Google thường xong < 1s). */
export async function insertMeetEvent(token: string, body: Record<string, unknown>): Promise<CreatedMeetEvent> {
  let event = await call(token, `${EVENTS_URL}?${new URLSearchParams({ conferenceDataVersion: "1", sendUpdates: "all" })}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const eventId = typeof event?.id === "string" ? event.id : null;
  if (!event || !eventId) throw new Error("Google không trả id sự kiện");
  for (let attempt = 0; attempt < 3 && conferencePending(event) && !meetUrlOf(event); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    event = (await call(token, eventUrl(eventId, { conferenceDataVersion: "1" }), { method: "GET" })) ?? event;
  }
  const meetUrl = meetUrlOf(event);
  if (!meetUrl) {
    await deleteEvent(token, eventId, "none").catch((err) => console.error("[google] dọn sự kiện thiếu Meet thất bại", err));
    throw new Error("Google chưa tạo được phòng Meet");
  }
  return { eventId, meetUrl };
}

/**
 * 1 trang sự kiện của lịch chính (OGS-208 — chỉ đọc): sự kiện lặp đã bung (singleEvents), sắp theo giờ bắt đầu, giờ VN.
 * Trả JSON thô — parse ở calendar-events-model.ts.
 */
export async function listEventsPage(
  token: string,
  query: { timeMin: string; timeMax: string; pageToken?: string | null; maxResults: number },
): Promise<Record<string, unknown> | null> {
  const params = new URLSearchParams({
    timeMin: query.timeMin,
    timeMax: query.timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    timeZone: "Asia/Ho_Chi_Minh",
    maxResults: String(query.maxResults),
    // extendedProperties: nhận ra sự kiện OS tự đẩy sang (OGS-217) để không hiện trùng với mục OS.
    fields: "items(id,status,summary,start,end,htmlLink,extendedProperties),nextPageToken",
  });
  if (query.pageToken) params.set("pageToken", query.pageToken);
  return call(token, `${EVENTS_URL}?${params}`, { method: "GET" });
}

/** Sự kiện không còn bên Google (chủ đã xoá trên Google Calendar) / không còn quyền với nó. */
export function isEventGone(err: unknown): boolean {
  return err instanceof GoogleApiError && (err.status === 404 || err.status === 410);
}

/** Sửa sự kiện. false = sự kiện đã bị xoá bên Google (404 / 410) → QMS nên bỏ liên kết. */
export async function patchEvent(token: string, eventId: string, body: Record<string, unknown>, sendUpdates: SendUpdates): Promise<boolean> {
  try {
    await call(token, eventUrl(eventId, { sendUpdates }), { method: "PATCH", body: JSON.stringify(body) });
    return true;
  } catch (err) {
    if (isEventGone(err)) return false;
    throw err;
  }
}

/** OGS-217 — tạo sự kiện thường (không Meet, không mời ai, không gửi mail). Trả id sự kiện Google. */
export async function insertEvent(token: string, body: Record<string, unknown>): Promise<string> {
  const event = await call(token, `${EVENTS_URL}?${new URLSearchParams({ sendUpdates: "none" })}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const eventId = typeof event?.id === "string" ? event.id : null;
  if (!eventId) throw new Error("Google không trả id sự kiện");
  return eventId;
}

/**
 * OGS-217 — ghi đè TOÀN BỘ sự kiện (PUT): đổi qua lại cả ngày ↔ có giờ không bị lẫn date / dateTime như PATCH; sửa tay bên Google bị
 * ghi đè. false = sự kiện đã bị xoá bên Google (404 / 410) → bỏ liên kết.
 */
export async function replaceEvent(token: string, eventId: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    await call(token, eventUrl(eventId, { sendUpdates: "none" }), { method: "PUT", body: JSON.stringify(body) });
    return true;
  } catch (err) {
    if (isEventGone(err)) return false;
    throw err;
  }
}

/** Xoá sự kiện; đã bị xoá phía Google (404 / 410) coi như xong. */
export async function deleteEvent(token: string, eventId: string, sendUpdates: SendUpdates): Promise<void> {
  try {
    await call(token, eventUrl(eventId, { sendUpdates }), { method: "DELETE" });
  } catch (err) {
    if (isEventGone(err)) return;
    throw err;
  }
}

// ==================== OGS-372: theo từng lịch (lịch phụ "OGS Meeting" / lịch chính của event cũ) ====================
// https://developers.google.com/calendar/api/v3/reference — calendars.insert, events.list / instances / get / insert / patch / delete.

const CALENDARS_URL = "https://www.googleapis.com/calendar/v3/calendars";
const calendarEventsUrl = (calendarId: string) => `${CALENDARS_URL}/${encodeURIComponent(calendarId)}/events`;

/** Tạo lịch phụ (quyền calendar.app.created). Trả id lịch. */
export async function createCalendar(token: string, body: { summary: string; timeZone: string; description?: string }): Promise<string> {
  const json = await call(token, CALENDARS_URL, { method: "POST", body: JSON.stringify(body) });
  const id = typeof json?.id === "string" ? json.id : null;
  if (!id) throw new Error("Google không trả id lịch");
  return id;
}

/** Xoá lịch phụ (dọn lịch thừa khi 2 lượt cùng tạo). */
export async function deleteCalendar(token: string, calendarId: string): Promise<void> {
  try {
    await call(token, `${CALENDARS_URL}/${encodeURIComponent(calendarId)}`, { method: "DELETE" });
  } catch (err) {
    if (isEventGone(err)) return;
    throw err;
  }
}

/**
 * 1 trang events.list để đồng bộ (guide "Synchronize resources efficiently"):
 *  - Lần đầu / sau 410: KHÔNG syncToken → đọc toàn bộ, trang cuối có nextSyncToken.
 *  - Các lần sau: syncToken → chỉ phần thay đổi (event đã xoá luôn có, status "cancelled").
 *  - Không gửi kèm syncToken các tham số Google cấm (timeMin, timeMax, q, updatedMin, orderBy, iCalUID, privateExtendedProperty,
 *    sharedExtendedProperty); các tham số còn lại GIỐNG HỆT lần đầu: singleEvents=false, showDeleted=true (chỉ maxResults / pageToken đổi).
 *  - syncToken hết hạn → Google trả 410 (GoogleApiError status 410) → người gọi xoá syncToken, đọc lại toàn bộ.
 */
export async function listSyncPage(
  token: string,
  calendarId: string,
  query: { syncToken: string | null; pageToken: string | null; maxResults: number },
): Promise<Record<string, unknown> | null> {
  const params = new URLSearchParams({ singleEvents: "false", showDeleted: "true", maxResults: String(query.maxResults) });
  if (query.syncToken) params.set("syncToken", query.syncToken);
  if (query.pageToken) params.set("pageToken", query.pageToken);
  return call(token, `${calendarEventsUrl(calendarId)}?${params}`, { method: "GET" });
}

/** 1 trang buổi của chuỗi lặp (events.instances) trong [timeMin, timeMax), kể cả buổi đã hủy. */
export async function listInstancesPage(
  token: string,
  calendarId: string,
  eventId: string,
  query: { timeMin: string; timeMax: string; pageToken: string | null; maxResults: number },
): Promise<Record<string, unknown> | null> {
  const params = new URLSearchParams({ timeMin: query.timeMin, timeMax: query.timeMax, showDeleted: "true", maxResults: String(query.maxResults) });
  if (query.pageToken) params.set("pageToken", query.pageToken);
  return call(token, `${calendarEventsUrl(calendarId)}/${encodeURIComponent(eventId)}/instances?${params}`, { method: "GET" });
}

/** Đọc 1 event. null = không còn (404 / 410). */
export async function getCalendarEvent(token: string, calendarId: string, eventId: string): Promise<Record<string, unknown> | null> {
  try {
    return await call(token, `${calendarEventsUrl(calendarId)}/${encodeURIComponent(eventId)}?conferenceDataVersion=1`, { method: "GET" });
  } catch (err) {
    if (isEventGone(err)) return null;
    throw err;
  }
}

/** Tạo event (id do OS đặt — trùng id thì Google trả 409). Trả event Google trả về. */
export async function insertCalendarEvent(
  token: string,
  calendarId: string,
  body: Record<string, unknown>,
  sendUpdates: SendUpdates,
): Promise<Record<string, unknown>> {
  const params = new URLSearchParams({ conferenceDataVersion: "1", sendUpdates });
  const json = await call(token, `${calendarEventsUrl(calendarId)}?${params}`, { method: "POST", body: JSON.stringify(body) });
  if (!json || typeof json.id !== "string") throw new Error("Google không trả id sự kiện");
  return json;
}

/**
 * Sửa event (PATCH chỉ các trường gửi lên). `ifMatch` = etag đã đọc → Google trả 412 nếu event vừa bị sửa ở phía Google (không ghi đè mù).
 * null = event không còn (404 / 410).
 */
export async function patchCalendarEvent(
  token: string,
  calendarId: string,
  eventId: string,
  body: Record<string, unknown>,
  opts: { sendUpdates: SendUpdates; ifMatch?: string | null },
): Promise<Record<string, unknown> | null> {
  const params = new URLSearchParams({ sendUpdates: opts.sendUpdates, conferenceDataVersion: "1" });
  try {
    return await call(token, `${calendarEventsUrl(calendarId)}/${encodeURIComponent(eventId)}?${params}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: opts.ifMatch ? { "If-Match": opts.ifMatch } : undefined,
    });
  } catch (err) {
    if (isEventGone(err)) return null;
    throw err;
  }
}

/** Xoá event trên 1 lịch; đã bị xoá phía Google coi như xong. */
export async function deleteCalendarEvent(token: string, calendarId: string, eventId: string, sendUpdates: SendUpdates): Promise<void> {
  try {
    await call(token, `${calendarEventsUrl(calendarId)}/${encodeURIComponent(eventId)}?${new URLSearchParams({ sendUpdates })}`, { method: "DELETE" });
  } catch (err) {
    if (isEventGone(err)) return;
    throw err;
  }
}
