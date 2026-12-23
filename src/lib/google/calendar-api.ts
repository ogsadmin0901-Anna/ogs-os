import "server-only";
import { conferencePending, meetUrlOf } from "./meet-event";

// Google Calendar API v3 trên lịch "primary" của người đã kết nối (fetch, access token từ ./account.ts).

const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TIMEOUT_MS = 10_000;

export type SendUpdates = "all" | "none";

export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call(token: string, url: string, init: RequestInit): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 204) return null;
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & Record<string, unknown>;
  if (!res.ok) throw new GoogleApiError(res.status, `Google Calendar ${res.status}: ${json.error?.message ?? ""}`.trim());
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
