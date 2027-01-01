import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { isId } from "@/lib/ids";
import { writeDeniedAudit } from "@/lib/audit/audit-log";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { listActiveGrants } from "@/lib/mcp/oauth";
import { AI_CONNECTION_MSG, groupAiConnections, type AiConnectionsByUser } from "@/lib/mcp/ai-connections-model";

// OGS-435: quyền + đọc dữ liệu cho phần "Kết nối AI" của màn Người dùng. Luật: src/lib/mcp/ai-connections-model.ts.

/**
 * HÀM KIỂM QUYỀN DÙNG CHUNG (spec mục 8 / 12): ai được xem + ngắt kết nối AI của người khác, và thấy dòng nhật ký kết nối AI. Hiện = CEO
 * V6.3 (isSystemCeoUser: vai CEO V6.3, người thật, không bot / MCP). Admin không phải CEO, quyền Lương riêng, vai Tài chính & Nhân sự
 * đều KHÔNG qua. Đổi luật (vd thêm Admin) → chỉ sửa hàm này.
 */
export function canManageAiConnections(userId: string): Promise<boolean> {
  return isSystemCeoUser(userId);
}

/**
 * Đầu mỗi action CEO: không phải CEO → ghi access.denied (ai, định làm gì, nhắm vào ai) rồi từ chối. `targetUserId` = người bị nhắm tới
 * (action xem danh sách: chính người gọi).
 */
export async function requireAiConnectionManager(session: AuthSession, attempted: string, targetUserId: unknown): Promise<void> {
  if (await canManageAiConnections(session.user.id)) return;
  await writeDeniedAudit(db, {
    actorId: session.user.id,
    entityType: "user",
    entityId: isId(targetUserId) ? targetUserId : "-",
    attempted,
    reason: AI_CONNECTION_MSG.ceoOnly,
  });
  throw new ActionError(AI_CONNECTION_MSG.ceoOnly);
}

/** Kết nối AI đang nối của mọi người (người gọi ĐÃ kiểm canManageAiConnections). */
export async function loadAiConnectionsByUser(): Promise<AiConnectionsByUser> {
  return groupAiConnections(await listActiveGrants());
}
