import { requireAuth } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { ActionError } from "@/lib/action-error";

/**
 * Guard cấp permission cho server action (song song với requireAuth/requireAdmin).
 * ADMIN luôn pass (bypass cứng trong `can`). Throw nếu thiếu quyền.
 * Dùng: `await requirePermission("products.edit")` ở đầu action.
 */
export async function requirePermission(perm: PermissionKey) {
  const session = await requireAuth();
  if (await can(session.user.id, perm)) return session;
  throw new ActionError(`Permission denied: ${perm}`);
}

/** Cần ÍT NHẤT một trong các quyền. */
export async function requireAnyPermission(...perms: PermissionKey[]) {
  const session = await requireAuth();
  for (const p of perms) {
    if (await can(session.user.id, p)) return session;
  }
  throw new ActionError(`Permission denied: ${perms.join(" | ")}`);
}
