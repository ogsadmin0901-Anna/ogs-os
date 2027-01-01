"use server";

import { requirePermission } from "@/lib/rbac/require";
import { assertId } from "@/lib/ids";
import { AUDIT_ACTIONS, ROLE_HISTORY_ACTIONS, ROLE_HISTORY_USER_ACTIONS } from "@/lib/audit/audit-model";
import { loadAuditHistory, type AuditHistoryItem } from "@/lib/audit/audit-history";

// Khối "Lịch sử thay đổi" (OGS-421, spec mục 7 / G3): ai mở được màn thì xem được khối — kiểm ở máy chủ cùng quyền với màn.

/** Lịch sử của 1 tài khoản (khung chi tiết người dùng): khoá / mở khoá, đổi vai, quyền xem lương, tạo / xoá, lần bị từ chối… Cần users.view. */
export async function getUserAuditHistory(userId: string): Promise<AuditHistoryItem[]> {
  await requirePermission("users.view");
  return loadAuditHistory({ entityType: "user", entityId: assertId(userId, "Mã user") });
}

/** Lịch sử của mục Quyền theo vai trò: sửa ô ma trận, tạo / sửa / xoá vai trò, gán vai cho người, xoá tài khoản. Cần roles.view. */
export async function getRoleAuditHistory(): Promise<AuditHistoryItem[]> {
  await requirePermission("roles.view");
  return loadAuditHistory({
    OR: [
      { entityType: "role", action: { in: [...ROLE_HISTORY_ACTIONS, AUDIT_ACTIONS.accessDenied] } },
      { entityType: "user", action: { in: [...ROLE_HISTORY_USER_ACTIONS] } },
    ],
  });
}
