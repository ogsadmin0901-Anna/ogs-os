import type { Prisma, PrismaClient } from "@prisma/client";
import { sanitizeAuditValue, type AuditActionValue, type AuditEntityType } from "@/lib/audit/audit-model";

// Hàm ghi nhật ký DÙNG CHUNG (OGS-421) cho mọi chỗ ghi quyền / tài khoản — luật + danh sách hành động: audit-model.ts.
// Nhận client (transaction hoặc PrismaClient) để ghi CÙNG transaction với thay đổi (quay lui thì không còn dòng nhật ký). Không import
// "server-only" / db của app: src/lib/rbac/v63-admin.ts (dùng cả ở script) gọi hàm này.

type AuditClient = Prisma.TransactionClient | PrismaClient;

export interface AuditEntry {
  /** Người làm (null = script / hệ thống). */
  actorId: string | null;
  action: AuditActionValue;
  entityType: AuditEntityType;
  entityId: string;
  /** Giá trị trước / sau: chỉ mã vai / mã quyền / cờ — trường nhạy cảm bị bỏ (sanitizeAuditValue). */
  before?: unknown;
  after?: unknown;
}

const json = (v: unknown): Prisma.InputJsonValue | undefined => {
  const clean = sanitizeAuditValue(v);
  return clean === null ? undefined : (clean as Prisma.InputJsonValue);
};

export async function writeAuditLog(client: AuditClient, entry: AuditEntry): Promise<void> {
  await client.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId.slice(0, 30),
      before: json(entry.before),
      after: json(entry.after),
    },
  });
}

/**
 * Ghi lần bị từ chối vì không có quyền — ngoài transaction của thao tác (đã quay lui). Lỗi ghi chỉ log: không che mất câu báo lỗi gốc.
 */
export async function writeDeniedAudit(
  client: AuditClient,
  entry: { actorId: string; entityType: AuditEntityType; entityId: string; attempted: string; reason: string; detail?: Record<string, unknown> },
): Promise<void> {
  try {
    await writeAuditLog(client, {
      actorId: entry.actorId,
      action: "access.denied",
      entityType: entry.entityType,
      entityId: entry.entityId,
      after: { attempted: entry.attempted, reason: entry.reason, ...(entry.detail ?? {}) },
    });
  } catch (err) {
    console.error("[audit] không ghi được lần bị từ chối", err);
  }
}
