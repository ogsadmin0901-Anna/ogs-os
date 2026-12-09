import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import { isClosedStatus } from "@/lib/work-item-status";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { REMINDER_BATCH, reminderNotification, reminderRecipients, sweepDue, TASK_REMINDER_TYPE } from "@/lib/work-item-reminder-model";

// Gửi nhắc việc (OGS-35) — luật ở lib/work-item-reminder-model.ts. Gọi trong after() của layout dashboard (cùng chỗ nhắc "Chờ tôi").
// Mỗi việc gửi 1 lần cho remindAt hiện tại: giữ chỗ bằng UPDATE … WHERE remind_sent_at IS NULL (2 tiến trình / 2 tab không gửi trùng);
// đổi giờ nhắc / người nhắc ở updateWorkItem → remind_sent_at = null → nhắc lại theo giờ mới. Việc đã đóng (Xong / Hủy) không nhắc.

let lastSweepMs = 0;

/** Có nên quét lần này không — giữ mốc ngay khi trả true (2 lần tải trang cùng lúc chỉ 1 lần quét). */
export function claimReminderSweep(nowMs: number = Date.now()): boolean {
  if (!sweepDue(lastSweepMs, nowMs)) return false;
  lastSweepMs = nowMs;
  return true;
}

/** Quét + gửi các nhắc việc đã tới giờ. Lỗi chỉ ghi log. */
export async function sendDueTaskReminders(now: Date = new Date()): Promise<number> {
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
      const code = displayCode(row, legacyCode(row.space?.key, row.taskNumber)) || row.title;
      const { title, message } = reminderNotification({ code, title: row.title });
      const link = row.spaceId ? `/spaces/${row.spaceId}/work-items/${row.id}` : undefined;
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
