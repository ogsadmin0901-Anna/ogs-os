import { ApiV1Error, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { isId } from "@/lib/ids";
import { bulkDeleteIds } from "@/lib/crm/client-delete-model";
import { assertClientDelete, deleteCustomersAsCeo, relatedCountsJson } from "@/lib/crm/client-delete-server";

// POST /api/v1/clients/bulk-delete (OGS-322) — xoá nhiều khách: { ids: string[] (1–500), space_id?: string }. Chỉ CEO V6.3; Admin, người phụ
// trách, vai khác, bot / MCP → 403 (kiểm trước khi đọc thân / khách). Xử lý từng khách: khách có dữ liệu liên quan / không tìm thấy → bỏ qua
// kèm lý do; còn lại xoá. 200 { data: { deleted: [...], skipped: [{ id, name, code, reason, related }] } }.
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ session, request }) => {
  await assertClientDelete(session);
  const body = await readJsonBody(request);
  const ids = bulkDeleteIds(body.ids);
  if (!ids) throw new ApiV1Error(400, "Danh sách khách không hợp lệ");
  const spaceId = body.space_id === undefined || body.space_id === null ? undefined : body.space_id;
  if (spaceId !== undefined && !isId(spaceId)) throw new ApiV1Error(400, "Space không hợp lệ");
  const { deleted, skipped } = await deleteCustomersAsCeo(session, ids, spaceId);
  return { deleted, skipped: skipped.map((s) => ({ ...s, related: relatedCountsJson(s.related) })) };
});
