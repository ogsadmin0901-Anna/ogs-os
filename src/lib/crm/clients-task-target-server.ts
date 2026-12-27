import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { CLIENTS_NOT_FOUND, clientsTargetProblem, clientsTaskTypeId } from "@/lib/crm/customer-task-target-model";

// Nơi lưu task của khách (OGS-150) — tách khỏi customer-task-server.ts để hàm tạo lõi (src/lib/tasks/create-task-core.ts, OGS-171)
// dùng được mà không vòng import. Server-only, KHÔNG "use server".

/** Khách cần cho việc tạo task: id + space CRM của khách ("Clients"). */
export interface CustomerTaskOwner {
  id: string;
  spaceId: string;
}

export interface ClientsTaskTarget {
  spaceId: string;
  spaceType: string;
  /** Loại Task của Clients. */
  typeId: string;
}

/**
 * Nơi lưu task của khách (OGS-150): space Clients của khách phải còn, là space CRM, có loại Task và người gọi có quyền tạo việc ở đó.
 * Không đạt → ActionError nói rõ nguyên nhân (không lưu sang space nào khác).
 */
export async function resolveClientsTaskTarget(
  session: AuthSession,
  customer: CustomerTaskOwner,
  /** OGS-330: hàm tạo lõi đã kiểm ngoại lệ CEO (ceoOpenSpaceOf) → không cần quyền tạo theo thành viên. */
  opts: { canCreate?: true } = {},
): Promise<ClientsTaskTarget> {
  const space = await db.space.findUnique({
    where: { id: customer.spaceId },
    select: { id: true, type: true, workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } } },
  });
  const typeId = space ? clientsTaskTypeId(space.workItemTypes) : null;
  const canCreate = space ? opts.canCreate === true || (await canAccessSpace(session, space.id, "create")) : false;
  const problem = clientsTargetProblem({ exists: !!space, isCrm: space?.type === "CRM", taskTypeId: typeId, canCreate });
  if (problem || !space || !typeId) throw new ActionError(problem ?? CLIENTS_NOT_FOUND);
  return { spaceId: space.id, spaceType: space.type, typeId };
}
