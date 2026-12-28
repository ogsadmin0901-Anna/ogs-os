import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { ClientDeleteError, deleteCustomerAsCeo, relatedCountsJson } from "@/lib/crm/client-delete-server";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { clientPatchInput } from "@/lib/crm/clients-api-model";
import { getClient, patchClient } from "@/lib/crm/clients-server";

// OGS-169 — GET /api/v1/clients/:id (luật xem khách hiện có; MST / tên xuất hoá đơn / địa chỉ thanh toán chỉ khi có quyền xem hoá đơn) ·
// PATCH /api/v1/clients/:id (quyền sửa hồ sơ khách; status qua hàm ghi chung — Đã hủy bắt buộc cancel_reason, vào ACTIVE áp luật Active).
// DELETE /api/v1/clients/:id (OGS-322): chỉ CEO V6.3 — Admin, người phụ trách, vai khác, bot / MCP → 403 (kiểm trước khi đọc); không tìm thấy →
// 404; khách có dữ liệu liên quan → 409 { error, related: { brands: 1, quotes: 2, … } }, khách giữ nguyên; xoá được → 200 + audit_log.
export const dynamic = "force-dynamic";

export const GET = clientsRoute<{ id: string }>(async ({ session, params }) => getClient(session, params.id));

export const PATCH = clientsRoute<{ id: string }>(async ({ session, request, params }) => {
  const input = mappedClient(clientPatchInput(await readJsonBody(request)));
  return patchClient(session, params.id, input);
});

// apiV1Route (không qua clientsRoute) để giữ mã HTTP + `related` của ClientDeleteError.
export const DELETE = apiV1Route<{ id: string }>(async ({ session, params }) => {
  const result = await deleteCustomerAsCeo(session, params.id);
  if (result.status === "blocked") throw new ClientDeleteError(result.message, 409, { related: relatedCountsJson(result.related) });
  return { deleted: true, ...result.target };
});
