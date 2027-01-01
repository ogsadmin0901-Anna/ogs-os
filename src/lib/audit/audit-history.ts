import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AUDIT_HISTORY_LIMIT, auditChanges, auditTargetIds, sanitizeAuditValue, type AuditChange } from "@/lib/audit/audit-model";

// Đọc nhật ký cho khối "Lịch sử thay đổi" (OGS-421): khung chi tiết người dùng + mục Quyền theo vai trò. Người gọi tự kiểm quyền
// (src/actions/audit-history.ts). Trả tên người làm / đối tượng (người đã xoá → tên đăng nhập lưu trong nhật ký), không trả mã băm,
// mật khẩu, token, số lương (giá trị đã lọc lúc ghi + lọc lại ở đây).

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

export async function loadAuditHistory(where: Prisma.AuditLogWhereInput, limit = AUDIT_HISTORY_LIMIT): Promise<AuditHistoryItem[]> {
  const rows = await db.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, actorId: true, action: true, entityType: true, entityId: true, before: true, after: true, createdAt: true },
  });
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
