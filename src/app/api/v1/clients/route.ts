import { ApiV1Error, apiResult, readJsonBody } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY, hasAnyPermission } from "@/lib/rbac/forbidden";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { clientCreateInput, parseClientListQuery } from "@/lib/crm/clients-api-model";
import { createClient, listClients } from "@/lib/crm/clients-server";

// GET /api/v1/clients (OGS-169 + OGS-166) — khách người gọi xem được; ?space_id=&status=&q=&limit=&offset=.
//  - Thiếu quyền "clients.view" (vd People) → 403 { error: "forbidden" }, kiểm ở máy chủ TRƯỚC khi đọc khách (OGS-166 AC4).
//  - Có quyền: khách trong space CRM mình là thành viên + luật xem khách OGS-174 (customerViewWhere — CEO / Finance mọi khách,
//    Manager / Staff khách team mình + khách mình phụ trách).
// POST /api/v1/clients (chỉ CEO / Commercial Manager; server cấp mã CUS, trạng thái mặc định PITCHING → 201).
// Thân / dữ liệu trả về snake_case (src/lib/crm/clients-api-model.ts).
export const dynamic = "force-dynamic";

export const GET = clientsRoute(async ({ session, request }) => {
  if (!(await hasAnyPermission(session.user.id, ["clients.view"]))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return listClients(session, mappedClient(parseClientListQuery(request.nextUrl.searchParams)));
});

export const POST = clientsRoute(async ({ session, request }) => {
  const input = mappedClient(clientCreateInput(await readJsonBody(request)));
  return apiResult(201, await createClient(session, input));
});
