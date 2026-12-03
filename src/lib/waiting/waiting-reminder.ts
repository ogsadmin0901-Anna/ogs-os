import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import type { AuthzSession } from "@/lib/authz";
import { loadWaiting, waitingCountsOf } from "@/lib/waiting/waiting-load";
import { waitingReminderKey, waitingSummaryTitle } from "@/lib/waiting/waiting-model";
import { vnParts } from "@/lib/vn-time";

// Nhắc "Chờ tôi" hằng ngày (chưa có cron): lần tải trang đầu tiên sau 08:00 giờ VN mỗi ngày, mỗi người 1 lần. Đã nhắc hôm nay = đã có
// thông báo "waiting_daily" từ đầu ngày (giờ VN); trong 1 tiến trình (pm2 fork, 1 bản) khoá giữ trong bộ nhớ để 2 tab không cùng gửi và
// ngày không có việc chờ không phải đọc lại "Chờ tôi" mỗi lần tải trang.
// Layout đọc session + kiểm khoá TRONG lúc render (cookies / headers không được đọc trong after()), rồi mới giao runWaitingReminder
// cho after() — hàm này chỉ đụng DB.

/** Khoá nhắc hôm nay nếu đã tới giờ và chưa nhắc; null = không cần nhắc (1 lần đọc khoá chính). */
export async function dueWaitingReminderKey(userId: string, now: Date = new Date()): Promise<string | null> {
  const key = waitingReminderKey(userId, now);
  if (!key || claimed.has(key)) return null;
  const sent = await db.notification.findFirst({
    where: { userId, type: REMINDER_TYPE, createdAt: { gte: vnDayStart(now) } },
    select: { id: true },
  });
  if (!sent) return key;
  claim(key);
  return null;
}

const REMINDER_TYPE = "waiting_daily";
const VN_OFFSET_MS = 7 * 3_600_000;

/** Đầu ngày (00:00 giờ VN) của `now`. */
function vnDayStart(now: Date): Date {
  const p = vnParts(now);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - VN_OFFSET_MS);
}

/** Khoá đã nhắc trong tiến trình này — khoá có ngày ("cho-toi:<user>:<yyyy-mm-dd>"), sang ngày mới thì xoá khoá cũ. */
const claimed = new Set<string>();
let claimedDay = "";

function claim(key: string): boolean {
  const day = key.slice(key.lastIndexOf(":") + 1);
  if (day !== claimedDay) {
    claimed.clear();
    claimedDay = day;
  }
  if (claimed.has(key)) return false;
  claimed.add(key);
  return true;
}

async function tryClaim(key: string): Promise<boolean> {
  return claim(key);
}

/** Giữ khoá rồi gửi 1 thông báo "Bạn có N việc đang chờ: …" → /calendar?view=waiting nếu có việc. Lỗi chỉ ghi log. */
export async function runWaitingReminder(session: AuthzSession, key: string): Promise<void> {
  try {
    if (!(await tryClaim(key))) return;
    const title = waitingSummaryTitle(waitingCountsOf(await loadWaiting(session)));
    if (!title) return;
    await createNotification({
      userId: session.user.id,
      type: REMINDER_TYPE,
      title,
      message: "Các việc Agent đã làm xong phần mình và đang chờ bạn. Mở “Chờ tôi” để xem và xử lý.",
      link: "/calendar?view=waiting",
    });
  } catch (err) {
    console.error("[waiting-reminder]", err);
  }
}
