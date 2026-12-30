import "server-only";
import { redis } from "@/lib/redis";
import { addDays, vnInstant, type Ymd } from "@/lib/calendar-time";
import type { GoogleCalendarEvent, GoogleCalendarRead } from "@/lib/calendar-w14/calendar-w14-model";
import { googleConfig } from "./config";
import { googleAccessToken, googleAccountEmail, GoogleNotConnectedError } from "./account";
import { GoogleApiError, listEventsPage } from "./calendar-api";
import { nextPageToken, parseGoogleEvents } from "./calendar-events-model";
import { needsReconnect } from "./meeting-gsync-model";
import { db } from "@/lib/db";

// OGS-208 — đọc sự kiện Google Calendar của CHÍNH người đăng nhập (userId lấy từ phiên ở server action, không nhận từ trình duyệt).
// Không lưu sự kiện vào DB: chỉ cache 5 phút theo từng người (Redis — mất Redis thì gọi thẳng Google mỗi lần). Ngắt kết nối → xoá cache.
// Token hết hạn / bị thu hồi → "reconnect" (account.ts đã xoá kết nối hỏng). Lỗi Google khác → "error" (mục OS vẫn hiện).

const CACHE_TTL_SECONDS = 5 * 60;
// v2 (OGS-217): bỏ sự kiện OS tự đẩy sang — cache v1 còn chứa chúng nên đổi khoá.
// v3 (OGS-350): sự kiện kéo nhiều ngày có thêm endDay / endClock — cache v2 thiếu nên đổi khoá.
const CACHE_PREFIX = "gcal:w14:v3:";
const PAGE_SIZE = 250;
/** Tối đa 4 trang (1000 sự kiện) cho 1 khoảng ngày. */
const MAX_PAGES = 4;

interface CachedEvents {
  email: string;
  fetchedAt: string;
  events: GoogleCalendarEvent[];
}

const cacheKey = (userId: string, from: Ymd, to: Ymd) => `${CACHE_PREFIX}${userId}:${from}:${to}`;

async function readCache(key: string): Promise<CachedEvents | null> {
  try {
    const hit = await redis.get(key);
    return hit ? (JSON.parse(hit) as CachedEvents) : null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: CachedEvents): Promise<void> {
  try {
    await redis.setex(key, CACHE_TTL_SECONDS, JSON.stringify(value));
  } catch {
    // Mất Redis → không cache, lần sau gọi lại Google.
  }
}

/** Xoá cache sự kiện Google của 1 người (ngắt kết nối / kết nối lại). */
export async function clearGoogleEventsCache(userId: string): Promise<void> {
  try {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${CACHE_PREFIX}${userId}:*`, "COUNT", 100);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    // Mất Redis → không có cache để xoá.
  }
}

async function fetchEvents(token: string, from: Ymd, to: Ymd, untitled: string): Promise<GoogleCalendarEvent[]> {
  const timeMin = vnInstant(from, 0).toISOString();
  const timeMax = vnInstant(addDays(to, 1), 0).toISOString();
  const out: GoogleCalendarEvent[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const json = await listEventsPage(token, { timeMin, timeMax, pageToken, maxResults: PAGE_SIZE });
    out.push(...parseGoogleEvents(json, untitled));
    pageToken = nextPageToken(json);
    if (!pageToken) break;
  }
  if (pageToken) console.warn(`[google] sự kiện vượt ${MAX_PAGES * PAGE_SIZE} — chỉ hiện phần đầu`);
  return out;
}

/**
 * Sự kiện Google của `userId` trong [from, to] (giờ VN). `userId` PHẢI là người đăng nhập (người gọi đã lấy từ phiên).
 * `messages` = chữ hiển thị (đã dịch) cho tiêu đề trống / lỗi.
 */
export async function readGoogleEvents(
  userId: string,
  from: Ymd,
  to: Ymd,
  messages: { untitled: string; failed: string },
): Promise<GoogleCalendarRead> {
  if (!googleConfig()) return { status: "not-configured" };
  const email = await googleAccountEmail(userId);
  if (!email) return { status: "disconnected" };
  // OGS-372: nhắc kết nối lại 1 lần khi thiếu quyền lịch "OGS Meeting" (không cache — kết nối lại xong là hết nhắc).
  const sync = await db.googleCalendarSync.findUnique({ where: { userId }, select: { appScope: true, googleEmail: true } });
  const reconnect = needsReconnect({ accountEmail: email, sync }) ? { meetingReconnect: true } : {};
  const key = cacheKey(userId, from, to);
  const hit = await readCache(key);
  if (hit && hit.email === email) return { status: "ok", ...hit, ...reconnect };
  try {
    const token = await googleAccessToken(userId);
    const events = await fetchEvents(token, from, to, messages.untitled);
    const value: CachedEvents = { email, fetchedAt: new Date().toISOString(), events };
    await writeCache(key, value);
    return { status: "ok", ...value, ...reconnect };
  } catch (err) {
    if (err instanceof GoogleNotConnectedError) return { status: "reconnect" };
    // 401 = token không còn hợp lệ; 403 = thiếu quyền lịch → cần kết nối lại.
    if (err instanceof GoogleApiError && (err.status === 401 || err.status === 403)) return { status: "reconnect" };
    console.error("[google] đọc sự kiện Google Calendar thất bại", err);
    return { status: "error", email, message: messages.failed, ...reconnect };
  }
}
