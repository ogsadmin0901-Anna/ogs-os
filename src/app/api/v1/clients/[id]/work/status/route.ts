import { z } from "zod";
import { db } from "@/lib/db";
import { ApiV1Error, readJsonBody } from "@/lib/tasks/api-v1";
import { clientsRoute } from "@/lib/crm/clients-route";
import { CLIENT_WORK_MSG } from "@/lib/crm/clients-work-model";
import { KANBAN_COLUMNS } from "@/lib/my-work-v3-model";
import { moveClientWorkTaskFor } from "@/lib/crm/clients-work-server";

// OGS-360 — POST /api/v1/clients/:id/work/status { kind: "item" | "subtask", id, status, blockedReason? }: đổi trạng thái 1 việc của khách từ
// tab Công việc (Client Studio V3) — cùng luật với kéo Kanban trong tab (moveClientWorkTaskFor): Tài chính chỉ xem → 403; việc ngoài khách /
// khối của người xem → 404; việc cần duyệt sang Xong, Đang chờ thiếu lý do → 422.
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  kind: z.enum(["item", "subtask"]),
  id: z.string().min(1).max(40),
  status: z.enum(KANBAN_COLUMNS),
  blockedReason: z.string().max(2000).nullish(),
});

export const POST = clientsRoute<{ id: string }>(async ({ session, request, params }) => {
  const parsed = bodySchema.safeParse(await readJsonBody(request));
  if (!parsed.success) throw new ApiV1Error(422, parsed.error.issues[0]?.message ?? "invalid");
  const customer = await db.crmCustomer.findUnique({ where: { id: params.id }, select: { spaceId: true } });
  if (!customer?.spaceId) throw new ApiV1Error(404, CLIENT_WORK_MSG.notInScope);
  const b = parsed.data;
  return moveClientWorkTaskFor(session, { spaceId: customer.spaceId, customerId: params.id, kind: b.kind, id: b.id, status: b.status, blockedReason: b.blockedReason ?? null });
});
