"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { loadVisibleWorkItem } from "@/lib/authz";
import { reminderStatusLabel, type ReminderStatus } from "@/lib/work-reminder-model";

// Dòng "Nhắc hạn" của panel việc / mốc (OGS-66): người nhận, giờ nhắc, trạng thái (Chờ gửi / Đã gửi · Đã đọc|Chưa đọc / Đã hủy).
// Đọc / chưa đọc lấy từ Chuông đã nối (Notification.read) — chưa SENT thì không bao giờ ghi "Đã gửi". Ai xem được việc thì xem được.

/** Số nhắc gần nhất hiện trên panel. */
const REMINDERS_SHOWN = 5;

export interface WorkReminderView {
  id: string;
  recipientName: string;
  /** ISO — panel hiện theo giờ VN. */
  remindAt: string;
  status: ReminderStatus;
  label: string;
}

export async function getWorkReminders(workItemId: string): Promise<WorkReminderView[]> {
  const session = await requireAuth();
  const item = await loadVisibleWorkItem(session, workItemId);
  const rows = await db.workReminder.findMany({
    where: { workItemId: item.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: REMINDERS_SHOWN,
    select: {
      id: true,
      remindAt: true,
      status: true,
      recipient: { select: { name: true } },
      notification: { select: { read: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    recipientName: r.recipient.name,
    remindAt: r.remindAt.toISOString(),
    status: r.status,
    label: reminderStatusLabel(r.status, r.notification?.read ?? false),
  }));
}
