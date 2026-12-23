import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ATTENDANCE_API_ERROR, attendanceJson, attendanceRoute } from "@/lib/attendance/attendance-api";
import { monthKey, parseMonthParam, toAttendanceDayApi, toAttendanceTodayApi, type AttendanceMeApi } from "@/lib/attendance/attendance-model";
import { findToday, listMonth } from "@/lib/attendance/attendance-store";
import { attendanceLateConfig } from "@/lib/attendance/attendance-config";

// GET /api/v1/attendance/me?month=YYYY-MM (OGS-194) — chấm công của CHÍNH người gọi: khối hôm nay + các ngày trong tháng (mặc định tháng
// này, giờ VN; mới nhất trước). user_id lấy từ phiên / token — không có tham số chọn người. month sai dạng → 422 { error: "month_invalid" }.
// Trả { data: { now, today, month, items } } (AttendanceMeApi). Chưa đăng nhập → 401.
export const dynamic = "force-dynamic";

export const GET = attendanceRoute(async ({ session, request, now }) => {
  const ym = parseMonthParam(request.nextUrl.searchParams.get("month"), now);
  if (!ym) return NextResponse.json({ error: ATTENDANCE_API_ERROR.monthInvalid }, { status: 422, headers: { "Cache-Control": "no-store" } });
  const [today, rows] = await Promise.all([findToday(db, session.user.id, now), listMonth(db, session.user.id, ym)]);
  const lateConfig = attendanceLateConfig();
  const data: AttendanceMeApi = {
    now: now.toISOString(),
    today: toAttendanceTodayApi(today, now),
    month: monthKey(ym),
    items: rows.map((r) => toAttendanceDayApi(r, lateConfig)),
  };
  return attendanceJson(data);
});
