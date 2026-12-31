import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { formatMinutes, vnMinuteOfDay, vnYmd } from "@/lib/calendar-time";
import { MEETING_REMINDER_TYPE } from "@/lib/notifications/notification-model";
import { prepareNotification, type PreparedNotification } from "@/lib/notify";
import { queueNotificationWebPush } from "@/lib/push/web-push";
import { reminderDue, reminderRecipients } from "./meeting-series-model";

// OGS-413 — nhắc trước cuộc họp bằng Chuông (mốc reminderMinutes của từng buổi: 5 / 15 / 30 / 60 phút). Luật: meeting-series-model.ts.
// Gọi trong lần quét nhắc nền (src/lib/work-item-reminder.ts — chạy trong after() của layout khi có người tải trang; repo không có lịch chạy
// nền → nhắc có thể đến muộn nếu lúc đó không ai mở Ogs OS — chấp nhận theo spec).
//  1. lấy các buổi Đã lên lịch, tới mốc nhắc, CHƯA bắt đầu, còn người nhận chưa được nhắc (đã hủy / đã qua → không nhắc);
//  2. người nhận = Chủ trì + người tham dự chưa Từ chối, tài khoản không khoá;
//  3. 1 giao dịch: ghi dòng meeting_reminder (INSERT … ON CONFLICT DO NOTHING, kiểm lại cuộc họp còn Đã lên lịch) → chỉ người ghi được dòng
//     mới có Chuông → nhiều tab / tiến trình cùng quét không gửi trùng (AC6: mỗi người đúng 1 thông báo). Người tắt nhóm "Nhắc hạn" vẫn có
//     dòng (khỏi quét lại).
//  4. đổi giờ / đổi mốc nhắc (src/actions/meetings.ts) → xoá dòng của buổi đó → nhắc lại theo giờ mới.

type Tx = Prisma.TransactionClient;

/** Số buổi tối đa mỗi lần quét (phần còn lại lần quét sau, ~1 phút). */
export const MEETING_REMINDER_BATCH = 100;

/** Câu thông báo theo ngôn ngữ người nhận. */
export function meetingReminderText(meeting: { title: string; startAt: Date }, minutesLeft: number, locale: string | null | undefined): { title: string; message: string } {
  const at = formatMinutes(vnMinuteOfDay(meeting.startAt));
  if (locale === "en") {
    return { title: `Meeting soon: ${meeting.title}`.slice(0, 255), message: `“${meeting.title}” starts at ${at} (in ${minutesLeft} min)`.slice(0, 500) };
  }
  // i18n-ignore — câu thông báo tiếng Việt
  return { title: `Sắp họp: ${meeting.title}`.slice(0, 255), message: `Cuộc họp “${meeting.title}” bắt đầu lúc ${at} (còn ${minutesLeft} phút)`.slice(0, 500) };
}

/** Gửi các nhắc trước cuộc họp đã tới mốc. Trả số Chuông đã tạo. Lỗi chỉ ghi log. */
export async function sendDueMeetingReminders(now: Date = new Date()): Promise<number> {
  try {
    const due = await db.$queryRaw<{ id: string }[]>`
      SELECT t."id" FROM "time_block" t
      WHERE t."is_meeting" = true AND t."meeting_status" = 'SCHEDULED' AND t."reminder_minutes" IS NOT NULL
        AND t."startAt" > ${now} AND t."startAt" - make_interval(mins => t."reminder_minutes") <= ${now}
        AND (
          NOT EXISTS (SELECT 1 FROM "meeting_reminder" r WHERE r."meeting_id" = t."id" AND r."user_id" = t."userId")
          OR EXISTS (
            SELECT 1 FROM "time_block_attendee" a
            WHERE a."blockId" = t."id" AND a."rsvp" <> 'DECLINED'
              AND NOT EXISTS (SELECT 1 FROM "meeting_reminder" r WHERE r."meeting_id" = t."id" AND r."user_id" = a."userId")
          )
        )
      ORDER BY t."startAt" ASC
      LIMIT ${MEETING_REMINDER_BATCH}`;
    let sent = 0;
    for (const { id } of due) sent += await sendOne(id, now);
    return sent;
  } catch (err) {
    console.error("[meeting-reminder]", err);
    return 0;
  }
}

async function sendOne(meetingId: string, now: Date): Promise<number> {
  const meeting = await db.timeBlock.findUnique({
    where: { id: meetingId },
    select: { id: true, title: true, startAt: true, userId: true, reminderMinutes: true, meetingStatus: true, attendees: { select: { userId: true, rsvp: true } } },
  });
  if (!meeting || meeting.meetingStatus !== "SCHEDULED" || !reminderDue(meeting.startAt, meeting.reminderMinutes, now)) return 0;
  const wanted = reminderRecipients(meeting.userId, meeting.attendees);
  const users = await db.user.findMany({ where: { id: { in: wanted }, locked: false }, select: { id: true, locale: true } });
  if (users.length === 0) return 0;
  const minutesLeft = Math.max(1, Math.round((meeting.startAt.getTime() - now.getTime()) / 60_000));
  const prepared = new Map<string, PreparedNotification>();
  for (const user of users) {
    const { title, message } = meetingReminderText(meeting, minutesLeft, user.locale);
    const data = await prepareNotification({
      userId: user.id,
      type: MEETING_REMINDER_TYPE,
      group: "due",
      title,
      message,
      link: `/calendar?date=${vnYmd(meeting.startAt)}`,
    });
    if (data) prepared.set(user.id, data);
  }
  const created = await db.$transaction(async (tx) => {
    const claimed = await claimReminders(tx, meeting.id, users.map((u) => u.id), now);
    const rows = claimed.flatMap((userId) => prepared.get(userId) ?? []);
    if (rows.length === 0) return [];
    return tx.notification.createManyAndReturn({
      data: rows,
      select: { id: true, userId: true, type: true, title: true, message: true, link: true, workItemId: true },
    });
  });
  if (created.length > 0) queueNotificationWebPush(created);
  return created.length;
}

/** Ghi dòng "đã nhắc" (cuộc họp còn Đã lên lịch NGAY LÚC GHI). Trả id người ghi được dòng mới — người đã có dòng không nằm trong kết quả. */
async function claimReminders(tx: Tx, meetingId: string, userIds: string[], now: Date): Promise<string[]> {
  const rows = await tx.$queryRaw<{ user_id: string }[]>`
    INSERT INTO "meeting_reminder" ("meeting_id", "user_id", "created_at")
    SELECT ${meetingId}, u.id, ${now} FROM unnest(${userIds}::text[]) AS u(id)
    WHERE EXISTS (SELECT 1 FROM "time_block" t WHERE t."id" = ${meetingId} AND t."meeting_status" = 'SCHEDULED')
    ON CONFLICT DO NOTHING
    RETURNING "user_id"`;
  return rows.map((r) => r.user_id);
}
