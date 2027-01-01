"use server";

import { requirePermission } from "@/lib/rbac/require";
import { assertId } from "@/lib/ids";
import { AUDIT_ACTIONS, ROLE_HISTORY_ACTIONS, ROLE_HISTORY_USER_ACTIONS } from "@/lib/audit/audit-model";
import { loadAuditHistory, type AuditHistoryItem } from "@/lib/audit/audit-history";
import { canManageAiConnections } from "@/lib/mcp/ai-connections-server";
import { canManageLoginSessions } from "@/lib/users/login-session-admin";

// Khối "Lịch sử thay đổi" (OGS-421, spec mục 7 / G3): ai mở được màn thì xem được khối — kiểm ở máy chủ cùng quyền với màn.
// OGS-435: dòng kết nối AI (CEO ngắt kết nối AI, lần bị từ chối của action AI) chỉ trả cho CEO — lọc ở máy chủ cho mọi người khác.
// OGS-436: dòng phiên đăng nhập (CEO đăng xuất phiên, lần bị từ chối của action phiên) cũng chỉ trả cho CEO.

/** Lịch sử của 1 tài khoản (khung chi tiết người dùng): khoá / mở khoá, đổi vai, quyền xem lương, tạo / xoá, lần bị từ chối… Cần users.view. */
export async function getUserAuditHistory(userId: string): Promise<AuditHistoryItem[]> {
  const session = await requirePermission("users.view");
  const hideAiConnections = !(await canManageAiConnections(session.user.id));
  const hideLoginSessions = !(await canManageLoginSessions(session.user.id));
  return loadAuditHistory({ entityType: "user", entityId: assertId(userId, "Mã user") }, { hideAiConnections, hideLoginSessions });
}

/** Lịch sử của mục Quyền theo vai trò: sửa ô ma trận, tạo / sửa / xoá vai trò, gán vai cho người, xoá tài khoản. Cần roles.view. */
export async function getRoleAuditHistory(): Promise<AuditHistoryItem[]> {
  const session = await requirePermission("roles.view");
  const hideAiConnections = !(await canManageAiConnections(session.user.id));
  const hideLoginSessions = !(await canManageLoginSessions(session.user.id));
  return loadAuditHistory(
    {
      OR: [
        { entityType: "role", action: { in: [...ROLE_HISTORY_ACTIONS, AUDIT_ACTIONS.accessDenied] } },
        { entityType: "user", action: { in: [...ROLE_HISTORY_USER_ACTIONS] } },
      ],
    },
    { hideAiConnections, hideLoginSessions },
  );
}
