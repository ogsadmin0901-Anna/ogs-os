import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { renewClientProjectFor } from "@/lib/projects/client-project-server";

// POST /api/v1/projects/<id>/renew (OGS-212) — Gia hạn dự án khách { annex_id, start_date?, end_date?, services: [{ service_id, pic_user_id? }] }:
// cấp PRJ mới theo phụ lục Đã ký (có file hai bên ký, chưa cấp PRJ, cùng Nhãn) qua luồng issue-project, nối PRJ tiền nhiệm, chép Dịch vụ + PIC.
// CEO / Finance — người khác 403. Thiếu phụ lục / file ký → 422, không tạo PRJ. Đã có PRJ kế nhiệm → 409. Trả 201.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await renewClientProjectFor(session, params.id, await readJsonBody(request))),
);
