"use server";

import { revalidatePath } from "next/cache";
import { ActionError } from "@/lib/action-error";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { requireAuth } from "@/lib/require-auth";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { loadOpenLoginSessions, requireLoginSessionManager } from "@/lib/users/login-session-admin";
import {
  LOGIN_SESSION_AUDIT_ATTEMPT,
  LOGIN_SESSION_ID_PATTERN,
  LOGIN_SESSION_MSG,
  isLoginSessionOpen,
  revokeAuditAfter,
  toLoginSessionView,
  type LoginSessionsByUser,
} from "@/lib/users/login-session-model";

// OGS-436: CEO xem / đăng xuất phiên đăng nhập của từng người (/hr/accounts → Người dùng). Chỉ CEO V6.3 (cùng luật Kết nối AI — OGS-435),
// kiểm ở máy chủ trong TỪNG action; người khác bị từ chối + ghi access.denied. Trả thiết bị, lúc đăng nhập, lần hoạt động gần nhất + mã
// dòng phiên (để bấm Đăng xuất) — không token, không cookie.

/** Phiên còn mở của mọi người: userId → danh sách (không có trong map = không có phiên mở). */
export async function listUserLoginSessions(): Promise<LoginSessionsByUser> {
  const session = await requireAuth();
  await requireLoginSessionManager(session, LOGIN_SESSION_AUDIT_ATTEMPT.list, session.user.id);
  return loadOpenLoginSessions(session.loginSessionId);
}

/**
 * CEO đăng xuất 1 phiên của 1 người: đánh dấu kết thúc (lượt gọi kế tiếp của phiên đó bị đẩy ra — src/lib/require-auth.ts), các phiên khác
 * của người đó vẫn chạy. Ghi Lịch sử thay đổi cùng transaction. Không đăng xuất được phiên chính mình đang dùng.
 */
export async function revokeUserLoginSession(userId: string, sessionId: string): Promise<void> {
  const session = await requireAuth();
  await requireLoginSessionManager(session, LOGIN_SESSION_AUDIT_ATTEMPT.revoke, userId);
  if (!isId(userId) || typeof sessionId !== "string" || !LOGIN_SESSION_ID_PATTERN.test(sessionId)) {
    throw new ActionError(LOGIN_SESSION_MSG.invalid);
  }
  if (sessionId === session.loginSessionId) throw new ActionError(LOGIN_SESSION_MSG.ownCurrent);
  const row = await db.loginSession.findFirst({
    where: { id: sessionId, userId },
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
  if (!row || !isLoginSessionOpen(row, row.user, Date.now())) throw new ActionError(LOGIN_SESSION_MSG.notActive);
  const view = toLoginSessionView(row, session.loginSessionId);
  const revoked = await db.$transaction(async (tx) => {
    const { count } = await tx.loginSession.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: session.user.id },
    });
    if (count === 0) return false;
    await writeAuditLog(tx, {
      actorId: session.user.id,
      action: AUDIT_ACTIONS.loginSessionRevoke,
      entityType: "user",
      entityId: userId,
      after: revokeAuditAfter(view),
    });
    return true;
  });
  if (!revoked) throw new ActionError(LOGIN_SESSION_MSG.notActive);
  revalidatePath("/hr/accounts");
}
