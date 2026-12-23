import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { lockOtPeriod } from "@/lib/attendance/ot-server";

// POST /api/v1/attendance/ot/period-lock (OGS-195) — Khoá kỳ, chỉ People (vai khác → 403). Thân { period: "YYYY-MM" }. Ghi bản chốt
// attendance_periods cho mọi nhân viên của kỳ; sau đó không gửi / sửa / duyệt phiếu có ngày trong kỳ. Kỳ đã khoá / chưa tới / không có
// nhân viên → 409. → { data: { period, employees, pending } }.
export const dynamic = "force-dynamic";

export const POST = otRoute(async ({ actor, request, now }) => otJson(await lockOtPeriod(actor, await otBody(request), now)));
