import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { loadAttendanceSettings } from "@/lib/attendance/attendance-config";
import {
  ATTENDANCE_REMINDER_BATCH,
  ATTENDANCE_REMINDER_LINK,
  ATTENDANCE_REMINDER_TYPE,
  attendanceKindsByTime,
  attendanceReminderNotification,
  attendanceRemindersDue,
  isAttendanceReminderRecipient,
  isConfirmedHolidayStatus,
  type AttendanceReminderKind,
} from "@/lib/attendance/attendance-reminder-model";
import { prepareNotification, type PreparedNotification } from "@/lib/notify";
import { queueNotificationWebPush } from "@/lib/push/web-push";

// OGS-377 — gửi nhắc Check in (từ 09:00 VN) / Check out (từ 18:00 VN) vào ngày làm việc. Luật: attendance-reminder-model.ts.
// Gọi trong lần quét nhắc nền (src/lib/work-item-reminder.ts — chạy trong after() của layout, không làm chậm lần tải trang).
// Mỗi lần quét, mỗi loại lấy tối đa ATTENDANCE_REMINDER_BATCH người (phần còn lại lần quét sau):
//  1. lấy người cần nhắc (chưa có dòng attendance_reminder hôm nay cho loại này);
//  2. dựng Chuông theo ngôn ngữ người nhận (prepareNotification: người tắt nhóm Nhắc hạn → không có Chuông);
//  3. 1 giao dịch: ghi dòng đánh dấu (INSERT … ON CONFLICT DO NOTHING, kiểm lại chấm công ngay trong câu) → chỉ người ghi được dòng mới
//     tạo Chuông. 2 tab / 2 tiến trình cùng quét: bên chậm không ghi được dòng nào → không gửi trùng. Người tắt nhóm vẫn có dòng (khỏi
//     quét lại cả ngày);
//  4. đẩy điện thoại sau khi Chuông đã ghi (giờ yên lặng / Agent / thiếu VAPID → web-push.ts tự bỏ qua).

type Tx = Prisma.TransactionClient;

/** Gửi các nhắc chấm công đã tới giờ. Trả số Chuông đã tạo. Lỗi chỉ ghi log. */
export async function sendDueAttendanceReminders(now: Date = new Date()): Promise<number> {
  try {
    // Trước 09:00 VN: không loại nào tới giờ → khỏi đọc DB.
    if (attendanceKindsByTime(now).length === 0) return 0;
    const today = vnToday(now);
    const [{ settings }, holiday] = await Promise.all([
      loadAttendanceSettings(),
      db.holiday.findUnique({ where: { date: new Date(`${today}T00:00:00.000Z`) }, select: { status: true } }),
    ]);
    const kinds = attendanceRemindersDue(now, { workWeekdays: settings.workWeekdays, isConfirmedHoliday: isConfirmedHolidayStatus(holiday?.status) });
    let sent = 0;
    for (const kind of kinds) sent += await sendKind(kind, today, now);
    return sent;
  } catch (err) {
    console.error("[attendance-reminder]", err);
    return 0;
  }
}

/** Điều kiện chấm công hôm nay của từng loại (Check in: chưa có dòng; Check out: đã vào, chưa ra). */
function attendanceWhere(kind: AttendanceReminderKind, day: Date): Prisma.UserWhereInput {
  return kind === "check_in"
    ? { attendanceLogs: { none: { workDate: day } } }
    : { attendanceLogs: { some: { workDate: day, checkOutAt: null } } };
}

async function sendKind(kind: AttendanceReminderKind, today: Ymd, now: Date): Promise<number> {
  const day = new Date(`${today}T00:00:00.000Z`);
  const users = await db.user.findMany({
    where: {
      locked: false,
      role: { not: "SYSTEM" },
      attendanceReminders: { none: { workDate: day, kind } },
      ...attendanceWhere(kind, day),
    },
    orderBy: { id: "asc" },
    take: ATTENDANCE_REMINDER_BATCH,
    select: { id: true, role: true, locked: true, username: true, locale: true },
  });
  if (users.length === 0) return 0;

  const prepared = new Map<string, PreparedNotification>();
  for (const user of users) {
    if (!isAttendanceReminderRecipient(user)) continue;
    const { title, message } = attendanceReminderNotification(kind, user.locale);
    const data = await prepareNotification({
      userId: user.id,
      type: ATTENDANCE_REMINDER_TYPE[kind],
      group: "due",
      title,
      message,
      link: ATTENDANCE_REMINDER_LINK,
    });
    if (data) prepared.set(user.id, data);
  }

  const created = await db.$transaction(async (tx) => {
    const claimed = await claimReminders(tx, kind, today, now, users.map((u) => u.id));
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

/**
 * Ghi dòng "đã nhắc" cho những người còn đúng điều kiện chấm công NGAY LÚC GHI (vừa check in / check out trong lúc quét → bỏ).
 * Trả id người ghi được dòng mới — người đã có dòng (tiến trình khác ghi trước) không nằm trong kết quả.
 */
async function claimReminders(tx: Tx, kind: AttendanceReminderKind, today: Ymd, now: Date, userIds: string[]): Promise<string[]> {
  const rows =
    kind === "check_in"
      ? await tx.$queryRaw<{ user_id: string }[]>`
          INSERT INTO "attendance_reminder" ("user_id", "work_date", "kind", "created_at")
          SELECT u.id, ${today}::date, 'check_in', ${now} FROM unnest(${userIds}::text[]) AS u(id)
          WHERE NOT EXISTS (SELECT 1 FROM "attendance_logs" a WHERE a."user_id" = u.id AND a."work_date" = ${today}::date)
          ON CONFLICT DO NOTHING
          RETURNING "user_id"`
      : await tx.$queryRaw<{ user_id: string }[]>`
          INSERT INTO "attendance_reminder" ("user_id", "work_date", "kind", "created_at")
          SELECT u.id, ${today}::date, 'check_out', ${now} FROM unnest(${userIds}::text[]) AS u(id)
          WHERE EXISTS (
            SELECT 1 FROM "attendance_logs" a
            WHERE a."user_id" = u.id AND a."work_date" = ${today}::date AND a."check_out_at" IS NULL
          )
          ON CONFLICT DO NOTHING
          RETURNING "user_id"`;
  return rows.map((r) => r.user_id);
}
