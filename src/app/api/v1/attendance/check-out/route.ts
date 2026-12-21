import { db } from "@/lib/db";
import { attendanceJson, attendanceRoute } from "@/lib/attendance/attendance-api";
import { toAttendanceTodayApi } from "@/lib/attendance/attendance-model";
import { checkOut } from "@/lib/attendance/attendance-store";

// POST /api/v1/attendance/check-out (OGS-194) — Check OUT hôm nay (giờ VN) cho CHÍNH người gọi, giờ OUT = giờ máy chủ. Không đọc thân
// yêu cầu. Chưa IN → 409 { error: "not_checked_in" } (không tạo dòng); đã OUT → 409 { error: "already_checked_out" } (giờ OUT không đổi).
// Ngày cũ quên OUT không OUT bù được (chỉ đụng dòng hôm nay). Thành công → 200 { data: { today } }. Chưa đăng nhập → 401.
export const dynamic = "force-dynamic";

export const POST = attendanceRoute(async ({ session, now }) => {
  const row = await checkOut(db, session.user.id, now);
  return attendanceJson({ today: toAttendanceTodayApi(row, now) });
});
