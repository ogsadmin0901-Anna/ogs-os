import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { getActiveRouteSession, type AuthSession } from "@/lib/require-auth";
import { mobileBearerToken } from "@/lib/mobile/token-format";
import { unauthorizedJson } from "@/lib/rbac/forbidden";
import { isSameOrigin } from "@/lib/tasks/task-api-model";
import { AttendanceError, toAttendanceTodayApi, type AttendanceTodayApi } from "@/lib/attendance/attendance-model";
import { findToday } from "@/lib/attendance/attendance-store";

// Khung route /api/v1/attendance/* (OGS-194) — theo mẫu GET /api/v1/me: nhận PHIÊN WEB (cookie) lẫn token Ogs OS App (Bearer qmsm_…)
// qua getActiveRouteSession(request); middleware cho qua, route tự trả 401 { error: "unauthorized" }. Ai đăng nhập cũng chấm được
// (kể cả CEO, người chưa có vai trò V6.3) — không kiểm quyền thêm. user_id luôn lấy từ phiên / token, KHÔNG từ client; route KHÔNG đọc
// thân yêu cầu (client gửi kèm toạ độ cũng bị bỏ qua, không lưu, không ghi log).
// POST bằng cookie: chặn gọi chéo nguồn (Origin khác host). Lỗi trạng thái → 409 { error: <mã>, data: { today } }; lỗi lạ → 500.

const REQUESTS_PER_MINUTE = 60;
const noStore = { "Cache-Control": "no-store" } as const;

export const ATTENDANCE_API_ERROR = {
  crossSite: "cross_site",
  rateLimited: "rate_limited",
  monthInvalid: "month_invalid",
  serverError: "server_error",
} as const;

export interface AttendanceApiContext {
  session: AuthSession;
  request: NextRequest;
  now: Date;
}

export function attendanceRoute(handler: (ctx: AttendanceApiContext) => Promise<NextResponse>) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const bearer = mobileBearerToken(request.headers.get("authorization"));
    if (request.method !== "GET" && !bearer && !isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
      return NextResponse.json({ error: ATTENDANCE_API_ERROR.crossSite }, { status: 403, headers: noStore });
    }
    const session = await getActiveRouteSession(request);
    if (!session) return unauthorizedJson();
    try {
      const { success } = await rateLimit(`ratelimit:api-v1-attendance:${session.user.id}`, REQUESTS_PER_MINUTE, 60);
      if (!success) return NextResponse.json({ error: ATTENDANCE_API_ERROR.rateLimited }, { status: 429, headers: noStore });
      return await handler({ session, request, now: new Date() });
    } catch (err) {
      if (err instanceof AttendanceError) {
        // Kèm trạng thái hôm nay để màn hình / App cập nhật ngay (giờ IN / OUT đã có giữ nguyên).
        const today = await todayOf(session.user.id, new Date()).catch(() => null);
        return NextResponse.json({ error: err.code, data: today ? { today } : null }, { status: err.httpStatus, headers: noStore });
      }
      console.error("[api-v1/attendance]", err instanceof Error ? err.message : "unknown");
      return NextResponse.json({ error: ATTENDANCE_API_ERROR.serverError }, { status: 500, headers: noStore });
    }
  };
}

export function attendanceJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json({ data }, { status, headers: noStore });
}

export async function todayOf(userId: string, now: Date): Promise<AttendanceTodayApi> {
  return toAttendanceTodayApi(await findToday(db, userId, now), now);
}
