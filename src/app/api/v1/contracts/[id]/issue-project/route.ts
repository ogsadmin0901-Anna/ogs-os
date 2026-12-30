import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { issueContractProjectFor } from "@/lib/annexes/annex-server";

// POST /api/v1/contracts/<id>/issue-project (OGS-177; OGS-368) — KHÔNG còn cấp PRJ mới từ hợp đồng: hợp đồng đã cấp / đã gắn dự án theo cách cũ
// → 200 trả dự án đó; còn lại → 422 (PRJ mới tạo ở POST /api/v1/projects có client_id — báo giá CEO đã duyệt + email khách đồng ý).
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  const r = await issueContractProjectFor(session, params.id);
  return apiResult(r.created ? 201 : 200, r);
});
