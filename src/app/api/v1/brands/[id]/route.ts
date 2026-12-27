import { apiV1Route } from "@/lib/tasks/api-v1";
import { ClientDeleteError, deleteBrandAsCeo, relatedCountsJson } from "@/lib/crm/client-delete-server";

// DELETE /api/v1/brands/:id (OGS-322) — xoá nhãn. Chỉ CEO V6.3 (khoá client.delete + là CEO V6.3, người thật); Admin, người phụ trách, vai
// khác, bot / MCP → 403, kiểm trước khi đọc. Không tìm thấy / ngoài phạm vi → 404. Nhãn có dữ liệu liên quan → 409
// { error, related: { workItems: 3, projects: 1, … } }, nhãn giữ nguyên. Xoá được → 200 { data: { deleted: true, … } } + audit_log.
export const dynamic = "force-dynamic";

export const DELETE = apiV1Route<{ id: string }>(async ({ session, params }) => {
  const result = await deleteBrandAsCeo(session, params.id);
  if (result.status === "blocked") throw new ClientDeleteError(result.message ?? "", 409, { related: relatedCountsJson(result.related) });
  return { deleted: true, id: result.brand.id, name: result.brand.name, customer: result.customer };
});
