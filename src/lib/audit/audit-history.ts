import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AUDIT_HISTORY_LIMIT, auditChanges, auditTargetIds, sanitizeAuditValue, type AuditChange } from "@/lib/audit/audit-model";
import { aiAuditHiddenWhere, isAiConnectionAuditRow } from "@/lib/mcp/ai-connections-model";
import { isLoginSessionAuditRow, loginSessionAuditHiddenWhere } from "@/lib/users/login-session-model";
import { finDeleteAuditHiddenWhere, isFinDeleteAuditRow } from "@/lib/finance/fin-delete-log-model";

// Đọc nhật ký cho khối "Lịch sử thay đổi" (OGS-421): khung chi tiết người dùng + mục Quyền theo vai trò. Người gọi tự kiểm quyền
// (src/actions/audit-history.ts). Trả tên người làm / đối tượng (người đã xoá → tên đăng nhập lưu trong nhật ký), không trả mã băm,
// mật khẩu, token, số lương (giá trị đã lọc lúc ghi + lọc lại ở đây).
// OGS-438: LUÔN bỏ dòng nhật ký xoá Tài chính (chỉ CEO xem ở /finance/deleted-log) — kể cả khi người gọi là CEO.

export interface AuditHistoryItem {
  id: string;
  action: string;
  /** ISO. */
  at: string;
  actorName: string | null;
  entityType: string;
  /** Tên người / vai trò bị đổi (null = không còn, không tra được). */
  targetName: string | null;
  changes: AuditChange[];
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export interface AuditHistoryOptions {
  limit?: number;
  /** OGS-435: bỏ dòng kết nối AI (ngắt kết nối AI + lần bị từ chối của action AI) — người xem không phải CEO. */
  hideAiConnections?: boolean;
  /** OGS-436: bỏ dòng phiên đăng nhập (CEO đăng xuất phiên + lần bị từ chối của action phiên) — người xem không phải CEO. */
  hideLoginSessions?: boolean;
}

export async function loadAuditHistory(where: Prisma.AuditLogWhereInput, opts: AuditHistoryOptions = {}): Promise<AuditHistoryItem[]> {
  const { limit = AUDIT_HISTORY_LIMIT, hideAiConnections = false, hideLoginSessions = false } = opts;
  const hidden: Prisma.AuditLogWhereInput[] = [
    finDeleteAuditHiddenWhere(),
    ...(hideAiConnections ? [aiAuditHiddenWhere()] : []),
    ...(hideLoginSessions ? [loginSessionAuditHiddenWhere()] : []),
  ];
  const found = await db.auditLog.findMany({
    where: { AND: [where, ...hidden] },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, actorId: true, action: true, entityType: true, entityId: true, before: true, after: true, createdAt: true },
  });
  // Lọc lại lần nữa ở code (phòng điều kiện JSON của truy vấn sót dòng).
  const rows = found.filter((r) => !isFinDeleteAuditRow(r) && !(hideAiConnections && isAiConnectionAuditRow(r)) && !(hideLoginSessions && isLoginSessionAuditRow(r)));
  const { userIds, roleIds } = auditTargetIds(rows);
  const [users, roles] = await Promise.all([
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
    roleIds.length ? db.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  return rows.map((r) => {
    const before = sanitizeAuditValue(r.before) as Record<string, unknown> | null;
    const after = sanitizeAuditValue(r.after) as Record<string, unknown> | null;
    const saved = str(before?.name) ?? str(after?.name) ?? str(before?.username) ?? str(before?.roleKey) ?? str(after?.roleKey);
    const targetName =
      r.entityType === "user" ? (userName.get(r.entityId) ?? str(before?.username)) : r.entityType === "role" ? (roleName.get(r.entityId) ?? saved) : null;
    return {
      id: r.id,
      action: r.action,
      at: r.createdAt.toISOString(),
      actorName: r.actorId ? (userName.get(r.actorId) ?? null) : null,
      entityType: r.entityType,
      targetName,
      changes: auditChanges(r.before, r.after),
    };
  });
}
