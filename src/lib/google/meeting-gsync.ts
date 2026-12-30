import "server-only";
import { db } from "@/lib/db";
import { googleConfig } from "./config";
import { claimEvery, runLater, withLock } from "./meeting-gsync-core";
import { pullMeetingCalendar } from "./meeting-gsync-pull";
import { pushMeeting } from "./meeting-gsync-push";

// OGS-372 — vòng đồng bộ Meeting ↔ Google chạy trong tiến trình app (không dùng watch / thông báo đẩy của Google):
//  - Mỗi 10 phút (src/instrumentation.ts bật lúc khởi động): lần lượt từng người đã kết nối Google, lô 20 người — đẩy lại Meeting đang chờ
//    (đến hẹn thử lại / vừa kết nối lại) rồi đọc phần thay đổi trên lịch "OGS Meeting" của họ (24 giờ / lần đọc lại toàn bộ để đối soát).
//  - Mở trang Lịch / vừa kết nối Google → rà ngay cho chính người đó (tối đa 1 lần / 10 phút, trừ lúc vừa kết nối) — như OGS-217.
//  - Khoá Redis theo người → không chạy chồng (2 tab, vòng nền + mở trang). Mất Redis → khoá trong tiến trình (app chạy 1 tiến trình).
//  - Nhẹ RAM: xử lý tuần tự, mỗi lượt tối đa 50 Meeting chờ / người, đọc Google từng trang.
// Tắt vòng nền: đặt MEETING_GSYNC_LOOP=off (vẫn rà khi mở trang Lịch).

export const MEETING_SYNC_EVERY_MS = 10 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;
const USER_BATCH = 20;
const PUSH_BATCH = 50;
const USER_LOCK_TTL_SECONDS = 15 * 60;
const VISIT_KEY = "gcal:meeting:v1:visit:";

/** Đồng bộ Meeting của 1 người (đẩy phần chờ + đọc lịch "OGS Meeting"). Đang có lượt khác cho người này → bỏ qua. Không ném lỗi. */
export async function syncMeetingsForUser(userId: string, opts: { full?: boolean } = {}): Promise<void> {
  if (!googleConfig()) return;
  await withLock(
    `gcal:meeting:v1:user:${userId}`,
    USER_LOCK_TTL_SECONDS,
    async () => {
      const now = new Date();
      const due = await db.googleMeetingLink.findMany({
        where: {
          userId,
          OR: [{ syncState: "PENDING", OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }, { syncState: "NOT_CONNECTED" }],
        },
        select: { meetingId: true },
        orderBy: { updatedAt: "asc" },
        take: PUSH_BATCH,
      });
      // Meeting bật đồng bộ mà chưa có event (Chủ trì vừa kết nối / kết nối lại) — chỉ cuộc họp chưa qua.
      const missing = await db.timeBlock.findMany({
        where: {
          userId,
          isMeeting: true,
          googleSync: true,
          meetingStatus: "SCHEDULED",
          endAt: { gte: now },
          googleMeetingLinks: { none: { userId } },
        },
        select: { id: true },
        orderBy: { startAt: "asc" },
        take: PUSH_BATCH,
      });
      for (const id of new Set([...due.map((d) => d.meetingId), ...missing.map((m) => m.id)])) {
        await pushMeeting(id).catch((err: unknown) => console.error("[gcal-meeting] đẩy lại thất bại", id, err));
      }
      await pullMeetingCalendar(userId, opts);
    },
    () => undefined,
  );
}

/**
 * Rà cho CHÍNH `userId` (người gọi lấy từ phiên): mở trang Lịch → tối đa 1 lần / 10 phút; `force` (vừa kết nối Google) → chạy ngay.
 * Chạy nền sau khi trả kết quả, không ném lỗi.
 */
export function scheduleMeetingSync(userId: string, opts: { force?: boolean } = {}): void {
  if (!googleConfig()) return;
  runLater(async () => {
    const claimed = await claimEvery(`${VISIT_KEY}${userId}`, MEETING_SYNC_EVERY_MS / 1000);
    if (!opts.force && !claimed) return;
    await syncMeetingsForUser(userId);
  });
}

let cycleRunning = false;

/** 1 vòng: mọi người đã kết nối Google, lô nhỏ, tuần tự. */
export async function runMeetingSyncCycle(): Promise<void> {
  if (cycleRunning || !googleConfig()) return;
  cycleRunning = true;
  try {
    let cursor: string | null = null;
    for (;;) {
      const batch: { userId: string }[] = await db.googleAccount.findMany({
        select: { userId: true },
        orderBy: { userId: "asc" },
        take: USER_BATCH,
        ...(cursor ? { cursor: { userId: cursor }, skip: 1 } : {}),
      });
      if (batch.length === 0) break;
      for (const { userId } of batch) {
        await syncMeetingsForUser(userId).catch((err: unknown) => console.error("[gcal-meeting] vòng đồng bộ 1 người thất bại", userId, err));
      }
      cursor = batch[batch.length - 1].userId;
      if (batch.length < USER_BATCH) break;
    }
  } catch (err) {
    console.error("[gcal-meeting] vòng đồng bộ thất bại", err);
  } finally {
    cycleRunning = false;
  }
}

const LOOP_KEY = "__ogsMeetingGsyncLoop";

/** Bật vòng nền (gọi 1 lần lúc khởi động — src/instrumentation.ts). Máy chủ chưa cấu hình Google / đang build → không bật. */
export function startMeetingSyncLoop(): void {
  const g = globalThis as Record<string, unknown>;
  if (g[LOOP_KEY] || !googleConfig()) return;
  if (process.env.MEETING_GSYNC_LOOP === "off" || process.env.NEXT_PHASE === "phase-production-build") return;
  const first = setTimeout(() => void runMeetingSyncCycle(), FIRST_RUN_DELAY_MS);
  first.unref?.();
  const timer = setInterval(() => void runMeetingSyncCycle(), MEETING_SYNC_EVERY_MS);
  timer.unref?.();
  g[LOOP_KEY] = timer;
  console.info("[gcal-meeting] bật vòng đồng bộ Meeting ↔ Google mỗi 10 phút");
}
