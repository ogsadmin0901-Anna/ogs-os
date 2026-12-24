import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { deleteHoliday, updateHoliday } from "@/lib/attendance/attendance-settings-server";

// /api/v1/attendance/holidays/<id> (OGS-246) — sửa (PATCH, thân như POST /api/v1/attendance/holidays) / xoá (DELETE) 1 ngày nghỉ lễ.
// Chỉ CEO, Nhân sự, Tài chính & Nhân sự (403). Không có → 404; trùng ngày → 409. Bản chốt kỳ đã khoá không đổi.
export const dynamic = "force-dynamic";

export const PATCH = otRoute<{ id: string }>(async ({ actor, request, params }) => otJson(await updateHoliday(actor, params.id, await otBody(request))));

export const DELETE = otRoute<{ id: string }>(async ({ actor, params }) => otJson(await deleteHoliday(actor, params.id)));
