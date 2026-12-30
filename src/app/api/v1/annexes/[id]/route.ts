import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { getAnnexFor, updateAnnexFor } from "@/lib/annexes/annex-server";

// GET /api/v1/annexes/<id> (OGS-177) — phụ lục (Finance, CEO, Quản trị; người khác → 403). Luật: src/lib/annexes/annex-model.ts.
// PATCH /api/v1/annexes/<id> (OGS-368) — nhóm Hợp đồng & Phụ lục: { status?, number?, draft_pic_id?, sent_date?, follow_up_date?, signed_date?,
// draft_url?, signed_url? } (chỉ trường gửi lên; ngày YYYY-MM-DD; trống = xoá). status = NOT_STARTED | DRAFTING | SENT | WAITING_SIGN | SIGNED |
// NOT_APPLICABLE — SENT khi CEO chưa duyệt → 422. Mỗi trường đổi ghi lịch sử; mã PRJ không đổi. Không sửa được → 403.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => getAnnexFor(session, params.id));

export const PATCH = apiV1Route<{ id: string }>(async ({ session, request, params }) => updateAnnexFor(session, params.id, await readJsonBody(request)));
