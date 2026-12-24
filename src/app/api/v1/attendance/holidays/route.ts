import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { createHoliday, listHolidayYear } from "@/lib/attendance/attendance-settings-server";

// /api/v1/attendance/holidays (OGS-246) — bảng Ngày nghỉ lễ của Cài đặt chấm công.
//  GET ?year=YYYY (trống → năm nay) → { data: HolidayYearApi } (ngày lễ của năm, năm để lọc, công chuẩn 12 tháng). Ai xem được Báo cáo.
//  POST { date: "YYYY-MM-DD" | null, name, status: "confirmed" | "unconfirmed", note, year } → 200 { data: HolidayApi }. Chỉ CEO, Nhân sự,
//       Tài chính & Nhân sự (403). Đã xác nhận mà trống ngày / sai dữ liệu → 400; trùng ngày → 409.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor, request, now }) => otJson(await listHolidayYear(actor, request.nextUrl.searchParams.get("year"), now)));

export const POST = otRoute(async ({ actor, request }) => otJson(await createHoliday(actor, await otBody(request))));
