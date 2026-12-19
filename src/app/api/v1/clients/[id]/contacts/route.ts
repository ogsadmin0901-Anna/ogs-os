import { apiResult, readJsonBody } from "@/lib/tasks/api-v1";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { contactCreateInput } from "@/lib/crm/clients-api-model";
import { createClientContact, listClientContacts } from "@/lib/crm/clients-server";

// OGS-169 — GET / POST /api/v1/clients/:id/contacts. Thêm đầu mối: quyền sửa khách đó, bắt buộc type (COMMERCIAL / FINANCE) → 201.
export const dynamic = "force-dynamic";

export const GET = clientsRoute<{ id: string }>(async ({ session, params }) => listClientContacts(session, params.id));

export const POST = clientsRoute<{ id: string }>(async ({ session, request, params }) => {
  const input = mappedClient(contactCreateInput(await readJsonBody(request)));
  return apiResult(201, await createClientContact(session, params.id, input));
});
