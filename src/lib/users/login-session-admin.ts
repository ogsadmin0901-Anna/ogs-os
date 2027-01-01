import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { isId } from "@/lib/ids";
import { writeDeniedAudit } from "@/lib/audit/audit-log";
import { canManageAiConnections } from "@/lib/mcp/ai-connections-server";
import { LOGIN_SESSION_MSG, groupOpenSessions, openSessionCandidateWhere, type LoginSessionsByUser } from "@/lib/users/login-session-model";

// OGS-436: quyền + đọc danh sách cho phần "Phiên đăng nhập" của màn Người dùng (/hr/accounts). Luật: src/lib/users/login-session-model.ts.

/** Phiên còn mở của mọi người (người gọi ĐÃ kiểm quyền CEO). `currentSessionId` = phiên người xem đang dùng (đánh dấu). */
export async function loadOpenLoginSessions(currentSessionId: string | null, now = Date.now()): Promise<LoginSessionsByUser> {
  const rows = await db.loginSession.findMany({
    where: openSessionCandidateWhere(now),
    select: {
      id: true,
      userId: true,
      kind: true,
      userAgent: true,
      loginAt: true,
      lastSeenAt: true,
      revokedAt: true,
      user: { select: { accountStatus: true, passwordResetAt: true } },
    },
  });
  const owners = new Map(rows.map((r) => [r.userId, r.user]));
  return groupOpenSessions(rows, owners, now, currentSessionId);
}

/**
 * Quyền xem + đăng xuất phiên của người khác: DÙNG LẠI luật của Kết nối AI (OGS-435 canManageAiConnections = CEO V6.3, người thật).
 * Admin không phải CEO không qua.
 */
export function canManageLoginSessions(userId: string): Promise<boolean> {
  return canManageAiConnections(userId);
}

/** Đầu mỗi action CEO: không phải CEO → ghi access.denied (ai, định làm gì, nhắm vào ai) rồi từ chối. */
export async function requireLoginSessionManager(session: AuthSession, attempted: string, targetUserId: unknown): Promise<void> {
  if (await canManageLoginSessions(session.user.id)) return;
  await writeDeniedAudit(db, {
    actorId: session.user.id,
    entityType: "user",
    entityId: isId(targetUserId) ? targetUserId : "-",
    attempted,
    reason: LOGIN_SESSION_MSG.ceoOnly,
  });
  throw new ActionError(LOGIN_SESSION_MSG.ceoOnly);
}
