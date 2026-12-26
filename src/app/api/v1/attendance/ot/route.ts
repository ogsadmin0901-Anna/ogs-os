import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { listMyOt, submitOt } from "@/lib/attendance/ot-server";

// /api/v1/attendance/ot (OGS-195) — Commercial Staff / Commercial Manager (vai v63_staff, v63_mgr — OGS-272 + quyền ot.submit); vai khác → 403.
//  GET  → { data: { items: OtRequestApi[] } } phiếu của CHÍNH người gọi, mới nhất trước.
//  POST { ot_date: "YYYY-MM-DD", from_time: "HH:MM", to_time: "HH:MM", ot_type: weekday|weekend|holiday, description }
//       → 201 { data: OtRequestApi } ở Chờ Manager duyệt. hours do máy chủ tính (gửi kèm bị bỏ qua). Sai dữ liệu → 400; trùng giờ,
//       chưa có Manager, kỳ đã khoá → 409 { error, message }.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor }) => otJson({ items: await listMyOt(actor) }));

export const POST = otRoute(async ({ actor, request }) => otJson(await submitOt(actor, await otBody(request)), 201));
