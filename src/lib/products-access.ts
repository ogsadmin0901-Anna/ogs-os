import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { ActionError } from "@/lib/action-error";
import { canUseProducts, PRODUCTS_DENIED, type ProductPermissionKey } from "@/lib/products-ceo-model";

/** Tài khoản có tính là CEO cho Products không (đọc vai + token agent 1 lần mỗi request). */
const isProductsCeoUser = cache(async (userId: string): Promise<boolean> => {
  const grants = await getUserGrants(userId);
  const account = await db.user.findUnique({
    where: { id: userId },
    select: { _count: { select: { agentTokens: true } }, roleAssignments: { select: { role: { select: { key: true } } } } },
  });
  if (!account) return false;
  return canUseProducts({
    hasPermission: true,
    isSystem: grants.isSystem,
    hasAgentToken: account._count.agentTokens > 0,
    v63Role: grants.v63Roles,
    roleKeys: account.roleAssignments.map((a) => a.role.key),
  });
});

/**
 * OGS-267 bổ sung — CHỖ KIỂM CHUNG "được dùng Products" (trang /products, action Product line): quyền products.* cần + là CEO (luật thuần
 * products-ceo-model.ts; CEO = vai V6.3 CEO hoặc vai CEO cũ; bot / tài khoản hệ thống / có token agent không bao giờ). Cache theo request.
 * KHÔNG kiểm products.* trực tiếp ở nơi khác (test products-ceo-model.test.ts rà).
 */
export const canUseProductsUser = cache(async (userId: string, perm: ProductPermissionKey): Promise<boolean> => {
  const grants = await getUserGrants(userId);
  if (!hasPermission(grants, perm)) return false;
  return isProductsCeoUser(userId);
});

/** Được xem Products (menu, luật chặn đường dẫn /products). */
export function canViewProductsUser(userId: string): Promise<boolean> {
  return canUseProductsUser(userId, "products.view");
}

/** Action Product line: đăng nhập + CEO có quyền products.* cần; không được → ActionError. */
export async function requireProductsPermission(perm: ProductPermissionKey) {
  const session = await requireAuth();
  if (!(await canUseProductsUser(session.user.id, perm))) throw new ActionError(PRODUCTS_DENIED);
  return session;
}
