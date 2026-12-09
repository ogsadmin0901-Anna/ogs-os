// Nhắc việc (OGS-35): "nhắc ai / khi nào" của task. THUẦN — có test (work-item-reminder-model.test.ts).
// Gửi: lib/work-item-reminder.ts — chưa có cron nên dùng cùng cơ chế "lần tải trang" như nhắc "Chờ tôi" (waiting-reminder.ts):
// lần tải trang bất kỳ của bất kỳ ai (tối đa 1 lần / phút mỗi tiến trình) quét việc đã tới giờ nhắc mà chưa gửi.

export const TASK_REMINDER_TYPE = "task_reminder";
/** Khoảng cách tối thiểu giữa 2 lần quét trong 1 tiến trình. */
export const REMINDER_SWEEP_EVERY_MS = 60_000;
/** Số việc tối đa gửi mỗi lần quét (phần còn lại lần sau). */
export const REMINDER_BATCH = 100;

/** Lần quét này có chạy không (cách lần trước ≥ REMINDER_SWEEP_EVERY_MS). */
export function sweepDue(lastSweepMs: number, nowMs: number): boolean {
  return nowMs - lastSweepMs >= REMINDER_SWEEP_EVERY_MS;
}

/** Thông báo nhắc việc — tiêu đề có mã, nội dung là tên việc. */
export function reminderNotification(item: { code: string; title: string }): { title: string; message: string } {
  const title = `Nhắc việc ${item.code}`.slice(0, 255);
  return { title, message: item.title };
}

/** Người nhận: bỏ trùng, giữ thứ tự. */
export function reminderRecipients(ids: readonly string[], activeIds: ReadonlySet<string>): string[] {
  return [...new Set(ids)].filter((id) => activeIds.has(id));
}
