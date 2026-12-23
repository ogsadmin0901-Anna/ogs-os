import "server-only";
import { lateConfigFromEnv, type LateConfig } from "@/lib/attendance/attendance-model";

// Cấu hình vào trễ (OGS-193) đọc từ biến môi trường MÁY CHỦ: ATTENDANCE_SHIFT_START (HH:mm) và ATTENDANCE_LATE_GRACE_MINUTES (số phút).
// Thiếu / sai → số mặc định ở DEFAULT_LATE_CONFIG (attendance-model.ts). Đọc mỗi lần gọi (không cache) để đổi env rồi khởi động lại là ăn.

export function attendanceLateConfig(): LateConfig {
  return lateConfigFromEnv(process.env);
}
