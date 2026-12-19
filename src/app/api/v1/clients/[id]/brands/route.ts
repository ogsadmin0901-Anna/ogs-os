import { apiResult, readJsonBody } from "@/lib/tasks/api-v1";
import { clientsRoute, mappedClient } from "@/lib/crm/clients-route";
import { brandCreateInput } from "@/lib/crm/clients-api-model";
import { createClientBrand, listClientBrands } from "@/lib/crm/clients-server";

// OGS-169 — GET / POST /api/v1/clients/:id/brands. Thêm nhãn: chỉ CEO / Commercial Manager; trùng tên trong khách → 409; kênh lạ, ngành /
// người phụ trách không tồn tại → 422. Tạo → 201.
export const dynamic = "force-dynamic";

export const GET = clientsRoute<{ id: string }>(async ({ session, params }) => listClientBrands(session, params.id));

export const POST = clientsRoute<{ id: string }>(async ({ session, request, params }) => {
  const input = mappedClient(brandCreateInput(await readJsonBody(request)));
  return apiResult(201, await createClientBrand(session, params.id, input));
});
