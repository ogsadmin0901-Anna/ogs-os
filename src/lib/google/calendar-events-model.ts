import { addDays, isYmd, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import type { GoogleCalendarEvent } from "@/lib/calendar-w14/calendar-w14-model";
import { isOsPushedEvent } from "./os-push-model";
import { isOsMeetingEvent } from "./meet-event";

// OGS-208 — đọc sự kiện Google Calendar (lịch chính của người xem, CHỈ ĐỌC). THUẦN, test: calendar-events-model.test.ts.
// Đầu vào: JSON trang `events.list` (singleEvents=true). Bỏ sự kiện đã huỷ / thiếu giờ. Sự kiện kéo nhiều ngày hiện ở ngày bắt đầu (W14).
// OGS-350: sự kiện kéo nhiều ngày có thêm `endDay` (ngày cuối, tính cả ngày đó) + `endClock` (giờ kết thúc ở ngày cuối, sự kiện có giờ) —
// Lịch V3 tách ra hiện ở mọi ngày (src/lib/my-work-google-model.ts). Sự kiện 1 ngày không có 2 khoá này.

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Tối đa ký tự tiêu đề giữ lại. */
const TITLE_MAX = 200;
/** Chỉ nhận link mở sự kiện của Google (không để dữ liệu lạ thành link bất kỳ). */
const GOOGLE_LINK = /^https:\/\/(www\.)?google\.com\/calendar\//;

interface RawTime {
  dateTime?: unknown;
  date?: unknown;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function parseInstant(raw: RawTime | undefined): Date | null {
  const value = str(raw?.dateTime);
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** 1 sự kiện thô → sự kiện hiển thị; null = bỏ qua. */
export function parseGoogleEvent(raw: unknown, untitled: string): GoogleCalendarEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const event = raw as { id?: unknown; status?: unknown; summary?: unknown; start?: RawTime; end?: RawTime; htmlLink?: unknown };
  const id = str(event.id);
  if (!id || event.status === "cancelled") return null;
  // OGS-217: sự kiện do OS đẩy sang (việc có hạn / ca Live) — mục OS đã hiện trên Lịch, không hiện thêm bản Google.
  if (isOsPushedEvent(raw)) return null;
  // OGS-371: bản Google của cuộc họp Ogs OS — cuộc họp đã hiện trên Lịch (chip Họp), không hiện thêm bản Google.
  if (isOsMeetingEvent(raw)) return null;
  const title = (str(event.summary)?.trim() ?? untitled).slice(0, TITLE_MAX);
  const link = str(event.htmlLink);
  const safeLink = link && GOOGLE_LINK.test(link) ? link : null;
  const start = parseInstant(event.start);
  if (start) {
    const end = parseInstant(event.end);
    const day = vnYmd(start);
    const endTime = end && vnYmd(end) === day ? hhmm(vnMinuteOfDay(end)) : null;
    // Kết thúc đúng 00:00 → ngày cuối là ngày trước đó (họp 22:00 → 00:00 vẫn là 1 ngày).
    const lastDay = end && end.getTime() > start.getTime() ? vnYmd(new Date(end.getTime() - 1)) : day;
    const span = end && lastDay > day ? { endDay: lastDay, endClock: hhmm(vnMinuteOfDay(end)) } : {};
    return { id, title, day, time: hhmm(vnMinuteOfDay(start)), endTime, link: safeLink, ...span };
  }
  const date = str(event.start?.date);
  if (date && isYmd(date)) {
    // Cả ngày: end.date của Google là ngày SAU ngày cuối.
    const endDate = str(event.end?.date);
    const lastDay = endDate && isYmd(endDate) ? addDays(endDate, -1) : date;
    return { id, title, day: date as Ymd, time: null, endTime: null, link: safeLink, ...(lastDay > date ? { endDay: lastDay } : {}) };
  }
  return null;
}

/** Danh sách `items` của 1 trang events.list → sự kiện hiển thị. */
export function parseGoogleEvents(json: unknown, untitled: string): GoogleCalendarEvent[] {
  const items = json && typeof json === "object" ? (json as { items?: unknown }).items : null;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => parseGoogleEvent(item, untitled) ?? []);
}

/** Token trang kế (events.list) — null = hết. */
export function nextPageToken(json: unknown): string | null {
  return json && typeof json === "object" ? str((json as { nextPageToken?: unknown }).nextPageToken) : null;
}
