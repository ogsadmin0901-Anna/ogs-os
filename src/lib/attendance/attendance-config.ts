import "server-only";
import { db } from "@/lib/db";
import { lateConfigFromEnv, type LateConfig } from "@/lib/attendance/attendance-model";
import { lateConfigOf, settingsOf, type AttendanceSettings } from "@/lib/attendance/attendance-rules-model";

// Cài đặt chấm công (OGS-246): đọc dòng 'company' của bảng attendance_settings (Nhân sự sửa ở /attendance?tab=settings). Chưa có dòng →
// giờ vào ca / phút trễ lấy từ biến môi trường MÁY CHỦ như OGS-193 (ATTENDANCE_SHIFT_START, ATTENDANCE_LATE_GRACE_MINUTES — thiếu / sai thì
// số mặc định 09:00 + 30 phút), ngày làm việc T2–T6, phép năm 12. Đọc DB mỗi lần gọi (không cache) để lưu xong là ăn ngay.

export const ATTENDANCE_SETTINGS_ID = "company";

type SettingsClient = Pick<typeof db, "attendanceSetting">;

export async function loadAttendanceSettings(client: SettingsClient = db): Promise<{ settings: AttendanceSettings; saved: boolean }> {
  const row = await client.attendanceSetting.findUnique({
    where: { id: ATTENDANCE_SETTINGS_ID },
    select: { workWeekdays: true, shiftStartMin: true, lateGraceMinutes: true, shiftEndMin: true, annualLeaveDays: true },
  });
  return { settings: settingsOf(row, lateConfigFromEnv(process.env)), saved: row !== null };
}

/** Giờ vào ca + ngưỡng vào trễ đang dùng (lịch sử chấm công + thẻ Vào trễ của báo cáo). */
export async function attendanceLateConfig(client: SettingsClient = db): Promise<LateConfig> {
  return lateConfigOf((await loadAttendanceSettings(client)).settings);
}
