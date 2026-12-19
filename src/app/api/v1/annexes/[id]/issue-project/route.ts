import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { issueAnnexProjectFor } from "@/lib/annexes/annex-server";

// POST /api/v1/annexes/<id>/issue-project (OGS-177) — Cấp PRJ theo phụ lục Đã ký: 201 lần đầu; cấp lại (kể cả 2 lần gửi cùng lúc) → 200 trả
// đúng PRJ đã có. Chưa có file ký / sai trạng thái → 422, không tạo PRJ.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  const r = await issueAnnexProjectFor(session, params.id);
  return apiResult(r.created ? 201 : 200, r);
});
