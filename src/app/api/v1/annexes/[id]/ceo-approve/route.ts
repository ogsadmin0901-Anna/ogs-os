import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { approveAnnexFor } from "@/lib/annexes/annex-server";

// POST /api/v1/annexes/<id>/ceo-approve (OGS-177; OGS-368) — CEO duyệt phụ lục: ghi người + lúc duyệt (không đổi trạng thái — duyệt rồi mới
// chuyển «Đã gửi khách» được). Không phải CEO → 403; đã duyệt → 409.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  await readJsonBody(request);
  return approveAnnexFor(session, params.id);
});
