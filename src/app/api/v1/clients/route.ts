import { apiResult, readJsonBody } from "@/lib/tasks/api-v1";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { clientCreateInput, parseClientListQuery } from "@/lib/crm/clients-api-model";
import { createClient, listClients } from "@/lib/crm/clients-server";

// OGS-169 — GET /api/v1/clients (khách người gọi xem được; ?space_id=&status=&q=&limit=&offset=) · POST /api/v1/clients (chỉ CEO / Commercial
// Manager; server cấp mã CUS, trạng thái mặc định PITCHING → 201). Thân / dữ liệu trả về snake_case (src/lib/crm/clients-api-model.ts).
export const dynamic = "force-dynamic";

export const GET = clientsRoute(async ({ session, request }) => {
  return listClients(session, mappedClient(parseClientListQuery(request.nextUrl.searchParams)));
});

export const POST = clientsRoute(async ({ session, request }) => {
  const input = mappedClient(clientCreateInput(await readJsonBody(request)));
  return apiResult(201, await createClient(session, input));
});
