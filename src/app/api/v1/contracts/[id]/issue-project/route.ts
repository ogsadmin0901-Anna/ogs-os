import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { issueContractProjectFor } from "@/lib/annexes/annex-server";

// POST /api/v1/contracts/<id>/issue-project { brand_id } (OGS-177) — Cấp PRJ theo hợp đồng không có phụ lục (cần file hai bên ký; brand_id
// = Nhãn của khách khi hợp đồng chưa có Nhãn). 201 lần đầu; cấp lại / hợp đồng đã gắn dự án theo cách cũ → 200 trả dự án đó.
// Hợp đồng loại Phụ lục cũ / chưa có file ký → 422.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const r = await issueContractProjectFor(session, params.id, await readJsonBody(request));
  return apiResult(r.created ? 201 : 200, r);
});
