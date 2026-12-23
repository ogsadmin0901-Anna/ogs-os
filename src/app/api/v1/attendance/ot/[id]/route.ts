import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { resubmitOt } from "@/lib/attendance/ot-server";

// PATCH /api/v1/attendance/ot/<id> (OGS-195) — sửa và gửi lại phiếu Trả sửa của CHÍNH người gọi (chỉ Commercial Staff). Thân như POST
// /api/v1/attendance/ot. Phiếu về Chờ Manager duyệt → 200 { data: OtRequestApi }. Không phải phiếu của mình → 404; không ở Trả sửa,
// trùng giờ, kỳ khoá → 409.
export const dynamic = "force-dynamic";

export const PATCH = otRoute<{ id: string }>(async ({ actor, request, params }) => otJson(await resubmitOt(actor, params.id, await otBody(request))));
