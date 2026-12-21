import { db } from "@/lib/db";
import { attendanceJson, attendanceRoute } from "@/lib/attendance/attendance-api";
import { toAttendanceTodayApi } from "@/lib/attendance/attendance-model";
import { checkIn } from "@/lib/attendance/attendance-store";

// POST /api/v1/attendance/check-in (OGS-194) — Check IN hôm nay (giờ VN) cho CHÍNH người gọi, giờ IN = giờ máy chủ. Không đọc thân yêu
// cầu (toạ độ / giờ client gửi kèm bị bỏ qua). Đã IN → 409 { error: "already_checked_in", data: { today } }, giờ IN không đổi.
// Thành công → 201 { data: { today } }. Chưa đăng nhập → 401. Phiên web lẫn token App (Bearer) đều nhận.
export const dynamic = "force-dynamic";

export const POST = attendanceRoute(async ({ session, now }) => {
  const row = await checkIn(db, session.user.id, now);
  return attendanceJson({ today: toAttendanceTodayApi(row, now) }, 201);
});
