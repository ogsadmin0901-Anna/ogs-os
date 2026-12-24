import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { getAttendanceSettings, saveAttendanceSettings } from "@/lib/attendance/attendance-settings-server";

// /api/v1/attendance/settings (OGS-246) — Quy tắc chung của Cài đặt chấm công (1 dòng cả công ty).
//  GET → { data: AttendanceSettingsApi } — ai xem được Báo cáo chấm công (People, CEO, Tài chính & Nhân sự); vai khác → 403.
//  PUT { work_weekdays: number[] (1 = T2 … 7 = CN), shift_start: "HH:mm", late_grace_minutes, annual_leave_days } → lưu, trả như GET.
//      Chỉ CEO, Nhân sự, Tài chính & Nhân sự — người khác 403, dữ liệu không đổi. Sai dữ liệu → 400 { error, message }.
// Phiên web (cookie) hoặc token Ogs OS App (Bearer); PUT bằng cookie chặn gọi chéo nguồn (otRoute).
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor }) => otJson(await getAttendanceSettings(actor)));

export const PUT = otRoute(async ({ actor, request }) => otJson(await saveAttendanceSettings(actor, await otBody(request))));
