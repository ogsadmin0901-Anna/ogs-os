import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { decideCorrection } from "@/lib/attendance/attendance-correction-server";

// POST /api/v1/attendance/corrections/<id>/decide (OGS-423) — { decision: "approve" | "reject", reason } (từ chối bắt buộc lý do → 400).
// Không đúng cấp / phiếu của chính mình → 403; đã đổi trạng thái / kỳ đã khoá → 409. Nhân sự duyệt → giờ chấm công ngày đó được cập nhật.
export const dynamic = "force-dynamic";

export const POST = otRoute<{ id: string }>(async ({ actor, request, params }) => otJson(await decideCorrection(actor, params.id, await otBody(request))));
