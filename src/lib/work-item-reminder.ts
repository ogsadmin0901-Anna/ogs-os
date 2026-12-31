import "server-only";
import { runAsReminderSweep } from "@/lib/private-work";
import { claimPeriodGeneration, runPeriodGeneration } from "@/lib/recurrence/generate";
import { db } from "@/lib/db";
import { createNotification, prepareNotification } from "@/lib/notify";
import { queueNotificationWebPush } from "@/lib/push/web-push";
import { isClosedStatus } from "@/lib/work-item-status";
import { displayCode } from "@/lib/work-item-task-code";
import { REMINDER_BATCH, reminderNotification, reminderRecipients, sweepDue, TASK_REMINDER_TYPE } from "@/lib/work-item-reminder-model";
import { vnToday } from "@/lib/calendar-time";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import {
  DEADLINE_REMINDER_BATCH,
  DEADLINE_REMINDER_TYPE,
  deadlineReminderNotification,
  dueDayOf,
  remindAtForDay,
  shouldSendReminder,
} from "@/lib/work-reminder-model";
import { canReceiveReminder, CLOSED_PRISMA_STATUSES, REMINDER_ITEM_SELECT, reminderFacts, syncWorkReminders } from "@/lib/work-reminder";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";
import { rollOverWorkDates } from "@/lib/work-rollover";
import {
  FOLLOW_UP_BATCH,
  FOLLOW_UP_NOTIFICATION_TYPE,
  followUpNotification,
  followUpRecipients,
  followUpSendFrom,
} from "@/lib/work-waiting-model";
import { sendDueAttendanceReminders } from "@/lib/attendance/attendance-reminder";
import { sendDueMeetingReminders } from "@/lib/meetings/meeting-reminder";

// Gửi nhắc việc (OGS-35) — luật ở lib/work-item-reminder-model.ts. Gọi trong after() của layout dashboard (cùng chỗ nhắc "Chờ tôi").
// Mỗi việc gửi 1 lần cho remindAt hiện tại: giữ chỗ bằng UPDATE … WHERE remind_sent_at IS NULL (2 tiến trình / 2 tab không gửi trùng);
// đổi giờ nhắc / người nhắc ở updateWorkItem → remind_sent_at = null → nhắc lại theo giờ mới. Việc đã đóng (Xong / Hủy) không nhắc.
// OGS-66: cùng lần quét này gửi luôn NHẮC HẠN (bảng work_reminder — 09:00 giờ VN ngày đến hạn, PIC của việc / mốc): không có luồng
// thứ hai, không khoá trong bộ nhớ — mỗi dòng Chờ gửi chỉ tiến trình giành được (UPDATE … WHERE status = 'PENDING') mới tạo Chuông.
// OGS-312: đầu lần quét — tự dời Ngày làm của việc chưa xong sang ngày mới (rollOverWorkDatesOnce).
// OGS-311: cùng lần quét gửi FOLLOW-UP việc đang chờ — từ 09:00 VN đúng ngày follow-up, 1 lần (giữ chỗ bằng UPDATE … WHERE
// waiting_notified_at IS NULL), cho người tạo + người làm. Quá ngày không báo lại; dời ngày → cờ về trống → báo vào ngày mới.
// OGS-377: cùng lần quét gửi NHẮC CHẤM CÔNG — Check in từ 09:00, Check out từ 18:00 VN, ngày làm việc (lib/attendance/attendance-reminder.ts).
// OGS-413: cùng lần quét gửi NHẮC TRƯỚC CUỘC HỌP (lib/meetings/meeting-reminder.ts) — mỗi người 1 Chuông / buổi.

let lastSweepMs = 0;

/** Có nên quét lần này không — giữ mốc ngay khi trả true (2 lần tải trang cùng lúc chỉ 1 lần quét). */
export function claimReminderSweep(nowMs: number = Date.now()): boolean {
  if (!sweepDue(lastSweepMs, nowMs)) return false;
  lastSweepMs = nowMs;
  return true;
}

let lastRolloverDay: string | null = null;

/**
 * OGS-312: tự dời Ngày làm của việc chưa xong sang hôm nay — mỗi tiến trình chạy 1 lần / ngày VN (lần quét đầu tiên sau 00:00). Câu UPDATE
 * tự chặn cộng 2 lần (work-rollover.ts) nên nhiều tiến trình cùng chạy vẫn đúng. Lỗi → ghi log, lần quét sau thử lại.
 */
async function rollOverWorkDatesOnce(now: Date): Promise<void> {
  const today = vnToday(now);
  if (lastRolloverDay === today) return;
  lastRolloverDay = today;
  try {
    await rollOverWorkDates(db, today);
  } catch (err) {
    lastRolloverDay = null;
    console.error("[work-date-rollover]", err);
  }
}

/** Quét + gửi các nhắc việc đã tới giờ. Lỗi chỉ ghi log. */
export async function sendDueTaskReminders(now: Date = new Date()): Promise<number> {
  // OGS-175: chạy nền (không người xem) → thấy cả việc Riêng tư để chủ việc vẫn được nhắc; người khác bị chặn ở createNotification.
  return runAsReminderSweep(async () => {
    await rollOverWorkDatesOnce(now);
    // OGS-215: sinh kỳ hiện tại của việc lặp + mẫu E-com cùng nhịp quét (giãn tối đa 1 lần / 10 phút) — TRƯỚC nhắc việc để việc vừa sinh
    // có "Nhắc trước" tới giờ thì được nhắc ngay lượt này. Thấy cả việc gốc Riêng tư (chủ việc vẫn có kỳ mới).
    if (claimPeriodGeneration(now.getTime())) await runPeriodGeneration(now);
    const deadline = await sendDueDeadlineReminders(now);
    const followUps = await sendDueFollowUps(now);
    // OGS-377: nhắc Check in (09:00) / Check out (18:00) ngày làm việc — tự bắt lỗi, không chặn các nhắc khác.
    const attendance = await sendDueAttendanceReminders(now);
    // OGS-413: nhắc trước cuộc họp — tự bắt lỗi, không chặn các nhắc khác.
    const meetings = await sendDueMeetingReminders(now);
    return deadline + followUps + attendance + meetings + (await sendDueManualReminders(now));
  });
}

/** Nhắc việc tự chọn giờ (OGS-35: "Nhắc ai" + "Nhắc lúc"). */
async function sendDueManualReminders(now: Date): Promise<number> {
  try {
    const due = await db.workItem.findMany({
      where: { remindAt: { lte: now }, remindSentAt: null },
      orderBy: { remindAt: "asc" },
      take: REMINDER_BATCH,
      select: { id: true, title: true, status: true, taskCode: true, taskNumber: true, spaceId: true, remindUserIds: true, space: { select: { key: true } } },
    });
    let sent = 0;
    for (const row of due) {
      // Giữ chỗ không đụng updatedAt (không đẩy việc lên đầu "mới cập nhật").
      const claimed = await db.$executeRaw`UPDATE "work_item" SET "remind_sent_at" = ${now} WHERE "id" = ${row.id} AND "remind_sent_at" IS NULL`;
      if (claimed === 0 || isClosedStatus(row.status) || row.remindUserIds.length === 0) continue;
      const active = await db.user.findMany({ where: { id: { in: row.remindUserIds }, locked: false }, select: { id: true } });
      const recipients = reminderRecipients(row.remindUserIds, new Set(active.map((u) => u.id)));
      const code = displayCode(row) || row.title;
      const { title, message } = reminderNotification({ code, title: row.title });
      const link = (await workerItemLink(row.spaceId, row.id)) ?? undefined;
      for (const userId of recipients) {
        await createNotification({ userId, type: TASK_REMINDER_TYPE, title, message, link });
        sent++;
      }
    }
    return sent;
  } catch (err) {
    console.error("[task-reminder]", err);
    return 0;
  }
}

// ---------- Nhắc hạn (OGS-66) ----------

/**
 * Sau 09:00 VN: việc / mốc đến hạn hôm nay còn mở, có PIC mà chưa có dòng nhắc nào cho 09:00 hôm nay (hạn đặt qua đường không đồng bộ
 * nhắc — API agent, nhập file…) → đồng bộ để có nhắc. Việc đã có dòng (kể cả Đã hủy) thì thôi — lần sửa việc đã quyết định rồi.
 */
async function backfillTodayReminders(now: Date): Promise<void> {
  const today = vnToday(now);
  const remindAt = remindAtForDay(today);
  if (now.getTime() < remindAt.getTime()) return;
  const day = new Date(`${today}T00:00:00.000Z`);
  const rows = await db.workItem.findMany({
    where: {
      intake: "ACCEPTED",
      status: { notIn: CLOSED_PRISMA_STATUSES },
      assigneeId: { not: null },
      OR: [
        { workItemType: { name: EPIC_TYPE_NAME }, deliveryDate: day },
        { OR: [{ typeId: null }, { workItemType: { name: { not: EPIC_TYPE_NAME } } }], deadline: day },
      ],
      workReminders: { none: { remindAt } },
    },
    take: DEADLINE_REMINDER_BATCH,
    select: { id: true },
  });
  for (const row of rows) await syncWorkReminders(db, row.id, now);
}

/** Gửi Chuông cho các nhắc hạn Chờ gửi đã tới giờ. Nhắc không còn đúng (đổi hạn / PIC, Xong / Hủy, mất quyền) → hủy, không gửi. */
async function sendDueDeadlineReminders(now: Date): Promise<number> {
  try {
    await backfillTodayReminders(now);
    const due = await db.workReminder.findMany({
      where: { status: "PENDING", remindAt: { lte: now } },
      orderBy: { remindAt: "asc" },
      take: DEADLINE_REMINDER_BATCH,
      select: { id: true, workItemId: true, recipientId: true, remindAt: true },
    });
    let sent = 0;
    for (const row of due) {
      const item = await db.workItem.findUnique({
        where: { id: row.workItemId },
        select: { ...REMINDER_ITEM_SELECT, title: true, taskCode: true, taskNumber: true, space: { select: { key: true } } },
      });
      if (!item) continue;
      const facts = reminderFacts(item);
      const allowed = await canReceiveReminder(db, item, row.recipientId);
      if (!shouldSendReminder(row, facts, allowed)) {
        await db.workReminder.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", cancelledAt: now } });
        await syncWorkReminders(db, item.id, now);
        continue;
      }
      const code = displayCode(item) || item.title;
      const { title, message } = deadlineReminderNotification({ isEpic: facts.isEpic, code, title: item.title, dueDay: dueDayOf(facts) as string });
      const link = await workerItemLink(item.spaceId, item.id);
      // OGS-180: nhóm "due" — người nhận tắt Nhắc hạn ở Hồ sơ, hoặc không còn xem được việc (dự án Riêng tư, HR & FIN) → hủy nhắc, không gửi.
      const data = await prepareNotification({ userId: row.recipientId, type: DEADLINE_REMINDER_TYPE, group: "due", title, message, link, workItemId: item.id });
      if (!data) {
        await db.workReminder.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", cancelledAt: now } });
        continue;
      }
      // Giành dòng + tạo Chuông + nối Chuông trong 1 giao dịch: tạo Chuông lỗi → dòng về lại Chờ gửi (không bao giờ "Đã gửi" mà
      // không có Chuông); tiến trình khác giành trước → count 0 → không tạo gì.
      const delivered = await db.$transaction(async (tx) => {
        const claimed = await tx.workReminder.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "SENT", sentAt: now } });
        if (claimed.count === 0) return null;
        const notification = await tx.notification.create({ data, select: { id: true } });
        await tx.workReminder.update({ where: { id: row.id }, data: { notificationId: notification.id } });
        return notification.id;
      });
      if (delivered) {
        sent++;
        // OGS-266: đẩy lên điện thoại sau khi Chuông đã ghi (giờ yên lặng / Agent / thiếu VAPID → web-push.ts tự bỏ qua).
        queueNotificationWebPush([{ ...data, id: delivered }]);
      }
    }
    return sent;
  } catch (err) {
    console.error("[deadline-reminder]", err);
    return 0;
  }
}

// ---------- Follow-up việc đang chờ (OGS-311) ----------

/** Gửi thông báo follow-up cho việc đang chờ có ngày follow-up hôm nay (sau 09:00 VN), chưa báo. Lỗi chỉ ghi log. */
async function sendDueFollowUps(now: Date): Promise<number> {
  try {
    const today = vnToday(now);
    if (now.getTime() < followUpSendFrom(today).getTime()) return 0;
    const due = await db.workItem.findMany({
      where: {
        waitingFollowUpDate: new Date(`${today}T00:00:00.000Z`),
        waitingNotifiedAt: null,
        status: { notIn: CLOSED_PRISMA_STATUSES },
        OR: [{ typeId: null }, { workItemType: { name: { not: EPIC_TYPE_NAME } } }],
      },
      orderBy: { id: "asc" },
      take: FOLLOW_UP_BATCH,
      select: {
        id: true,
        title: true,
        taskCode: true,
        taskNumber: true,
        spaceId: true,
        reporterId: true,
        assigneeId: true,
        waitingForName: true,
        waitingWhat: true,
        waitingForUser: { select: { name: true } },
        space: { select: { key: true } },
      },
    });
    let sent = 0;
    for (const row of due) {
      // Giữ chỗ (2 tiến trình / 2 tab không gửi trùng), không đụng updatedAt. Ngày vừa bị dời trong lúc quét → không khớp → bỏ.
      const claimed = await db.$executeRaw`UPDATE "work_item" SET "waiting_notified_at" = ${now} WHERE "id" = ${row.id} AND "waiting_notified_at" IS NULL AND "waiting_follow_up_date" = ${today}::date`;
      if (claimed === 0) continue;
      const ids = followUpRecipients(row.reporterId, row.assigneeId);
      if (ids.length === 0) continue;
      const active = await db.user.findMany({ where: { id: { in: ids }, locked: false }, select: { id: true } });
      const recipients = reminderRecipients(ids, new Set(active.map((u) => u.id)));
      const code = displayCode(row) || row.title;
      const { title, message } = followUpNotification({
        code,
        title: row.title,
        waitingName: row.waitingForUser?.name ?? row.waitingForName,
        what: row.waitingWhat,
      });
      const link = (await workerItemLink(row.spaceId, row.id)) ?? undefined;
      for (const userId of recipients) {
        // Nhóm "due" (tắt được ở Hồ sơ như nhắc hạn); người không còn xem được việc → createNotification bỏ qua.
        const created = await createNotification({ userId, type: FOLLOW_UP_NOTIFICATION_TYPE, group: "due", title, message, link, workItemId: row.id });
        if (created) sent++;
      }
    }
    return sent;
  } catch (err) {
    console.error("[follow-up-reminder]", err);
    return 0;
  }
}
