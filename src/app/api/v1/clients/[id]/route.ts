import { readJsonBody } from "@/lib/tasks/api-v1";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { clientPatchInput } from "@/lib/crm/clients-api-model";
import { getClient, patchClient } from "@/lib/crm/clients-server";

// OGS-169 — GET /api/v1/clients/:id (luật xem khách hiện có; MST / tên xuất hoá đơn / địa chỉ thanh toán chỉ khi có quyền xem hoá đơn) ·
// PATCH /api/v1/clients/:id (quyền sửa hồ sơ khách; status qua hàm ghi chung — Đã hủy bắt buộc cancel_reason, vào ACTIVE áp luật Active).
export const dynamic = "force-dynamic";

export const GET = clientsRoute<{ id: string }>(async ({ session, params }) => getClient(session, params.id));

export const PATCH = clientsRoute<{ id: string }>(async ({ session, request, params }) => {
  const input = mappedClient(clientPatchInput(await readJsonBody(request)));
  return patchClient(session, params.id, input);
});
