import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, isId } from "@/lib/ids";
import { decideSpaceAccess, getSpaceMembership, isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { customerViewWhere, isCustomerReadOnly, isCustomerWriteKey } from "@/lib/tasks/work-view-model";
import {
  CUSTOMER_REASSIGN_DENIED,
  customerCan,
  customerDeniedMessage,
  isOwnerChange,
  type CustomerCan,
  type HasSpacePermission,
} from "@/lib/crm/customer-permissions";

// Kiểm quyền trên TỪNG khách hàng cho server action đi qua @/lib/authz (crm.ts, custom-fields.ts, import Excel). Luật:
// src/lib/crm/customer-permissions.ts. Action đi qua requireSales (hoạt động khách, khách 360) dùng thẳng
// customerCan(access.hasSpace, …). Server-only, KHÔNG "use server".

export const CUSTOMER_NOT_FOUND = "Khách hàng không tồn tại hoặc đã bị xoá";

/** Quyền của người gọi trong 1 space (1 lần nạp vai trò) — để tính cờ cho nhiều khách. */
export interface SpaceCustomerPolicy {
  spaceId: string;
  userId: string;
  has: HasSpacePermission;
  can: (ownerId: string | null | undefined) => CustomerCan;
}

/**
 * Quyền trong space theo vai trò (ADMIN = mọi quyền). null = không xem được space (không phải thành viên / id lạ /
 * ADMIN với space không tồn tại).
 */
export async function loadCustomerPolicy(session: AuthzSession, spaceId: unknown): Promise<SpaceCustomerPolicy | null> {
  if (!isId(spaceId)) return null;
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  const [membership, space] = await Promise.all([
    getSpaceMembership(spaceId, userId),
    isAdmin ? db.space.findUnique({ where: { id: spaceId }, select: { id: true } }) : null,
  ]);
  if (!membership && !(isAdmin && space)) return null;
  // OGS-174: Finance chỉ đọc hồ sơ khách — quyền sửa customer.* luôn tắt.
  const readOnly = isCustomerReadOnly(session.user.workScope);
  const has: HasSpacePermission = (key) =>
    !(readOnly && isCustomerWriteKey(key)) && decideSpaceAccess({ userId, spaceId, isAdmin, membership }, key);
  return { spaceId, userId, has, can: (ownerId) => customerCan(has, userId, ownerId) };
}

export interface CustomerAccess {
  customer: { id: string; spaceId: string; ownerId: string | null };
  policy: SpaceCustomerPolicy;
  can: CustomerCan;
}

/**
 * Nạp khách + quyền của người gọi trên khách đó. Không có khách, không phải thành viên space của khách, hoặc khách ngoài phạm vi xem
 * theo vai trò (OGS-174 — customerViewWhere) cho ra CÙNG 1 câu `notFound` (không lộ khách nào có thật).
 */
export async function loadCustomerAccess(session: AuthzSession, customerId: unknown, notFound = CUSTOMER_NOT_FOUND): Promise<CustomerAccess> {
  const id = assertId(customerId, "Khách hàng");
  // OGS-174: khách ngoài phạm vi (team khác với Manager / Staff, mọi khách với People) → cùng câu "không tồn tại".
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id }, customerViewWhere(session.user.workScope)] },
    select: { id: true, spaceId: true, ownerId: true },
  });
  if (!customer) throw new ActionError(notFound);
  const policy = await loadCustomerPolicy(session, customer.spaceId);
  if (!policy) throw new ActionError(notFound);
  return { customer, policy, can: policy.can(customer.ownerId) };
}

/** Ném câu dễ hiểu khi người gọi không được `action` trên khách (của người khác / thiếu quyền). */
export function assertCustomerCan(access: Pick<CustomerAccess, "can" | "policy">, action: "edit" | "delete"): void {
  if (!access.can[action]) throw new ActionError(customerDeniedMessage(access.policy.has, action));
}

/** Đổi người phụ trách (khác hiện tại) cần "customer.edit" — xem customer-permissions.ts. */
export function assertCustomerOwnerChange(access: Pick<CustomerAccess, "can" | "customer">, nextOwnerId: string | null | undefined): void {
  if (isOwnerChange(access.customer.ownerId, nextOwnerId) && !access.can.reassign) throw new ActionError(CUSTOMER_REASSIGN_DENIED);
}
