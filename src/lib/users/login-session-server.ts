import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { clampUserAgent, shouldTouchLastSeen, webSessionKey, type LoginSessionKind } from "@/lib/users/login-session-model";

// OGS-436: ghi / kiểm phiên đăng nhập (bảng login_session). Luật: src/lib/users/login-session-model.ts. File này được require-auth nhập →
// KHÔNG nhập gì kéo ngược về require-auth (quyền CEO + đọc danh sách ở login-session-admin.ts).
//  - trackLoginSession: gọi ở chỗ kiểm chung mọi lượt gọi (src/lib/require-auth.ts) cho cookie web + token app. Phiên chưa có dòng → tạo
//    (phiên đăng nhập TRƯỚC bản này cũng tự vào danh sách ở lượt thao tác đầu tiên — không ai phải đăng nhập lại); đã kết thúc → chặn.
//  - Không ghi / trả token, cookie; không ghi trang người đó xem hay việc người đó làm — chỉ lúc hoạt động gần nhất (tối đa 5 phút / lần).

export interface TrackInput {
  userId: string;
  kind: LoginSessionKind;
  sessionKey: string;
  loginAt: Date | null;
  /** Đọc User-Agent khi cần (chỉ lúc tạo dòng). */
  userAgent: () => Promise<string | null>;
}

export type TrackResult = { id: string; revoked: boolean } | null;

/**
 * Tìm / tạo dòng phiên, ghi lại lần hoạt động gần nhất (tối đa 5 phút / lần). Trả `revoked: true` nếu phiên đã bị đăng xuất. Lỗi DB (vd
 * bảng chưa có trong lúc phát hành) → null: KHÔNG chặn người dùng, chỉ ghi log.
 */
export async function trackLoginSession(input: TrackInput, now = Date.now()): Promise<TrackResult> {
  try {
    const where = { userId_sessionKey: { userId: input.userId, sessionKey: input.sessionKey } };
    const found = await db.loginSession.findUnique({ where, select: { id: true, revokedAt: true, lastSeenAt: true } });
    if (found) {
      if (found.revokedAt) return { id: found.id, revoked: true };
      if (shouldTouchLastSeen(found.lastSeenAt, now)) {
        // Không chờ: chỉ là mốc hoạt động, lỗi thì lượt sau ghi lại. WHERE revokedAt null → không "hồi sinh" phiên vừa bị đăng xuất.
        void db.loginSession
          .updateMany({ where: { id: found.id, revokedAt: null }, data: { lastSeenAt: new Date(now) } })
          .catch((err: unknown) => console.error("[login-session] không ghi được lần hoạt động", errText(err)));
      }
      return { id: found.id, revoked: false };
    }
    const userAgent = clampUserAgent(await input.userAgent().catch(() => null));
    try {
      const created = await db.loginSession.create({
        data: {
          userId: input.userId,
          kind: input.kind,
          sessionKey: input.sessionKey,
          loginAt: input.loginAt,
          userAgent,
          firstSeenAt: new Date(now),
          lastSeenAt: new Date(now),
        },
        select: { id: true },
      });
      return { id: created.id, revoked: false };
    } catch (err) {
      // 2 lượt gọi cùng lúc của cùng phiên → lượt sau trùng khoá: đọc lại dòng lượt trước vừa tạo.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const again = await db.loginSession.findUnique({ where, select: { id: true, revokedAt: true } });
        if (again) return { id: again.id, revoked: again.revokedAt !== null };
      }
      throw err;
    }
  } catch (err) {
    console.error("[login-session] không kiểm được phiên", errText(err));
    return null;
  }
}

/** Phiên còn chưa bị đăng xuất (stream realtime đang mở kiểm lại định kỳ). Lỗi DB → coi như còn (lượt sau kiểm lại). */
export async function isLoginSessionStillOpen(sessionId: string): Promise<boolean> {
  const row = await db.loginSession.findUnique({ where: { id: sessionId }, select: { revokedAt: true } }).catch(() => undefined);
  return row === undefined || (row !== null && row.revokedAt === null);
}

/** Người dùng tự bấm Đăng xuất trên web (NextAuth signOut) → đóng dòng phiên của cookie đó (không còn hiện là phiên mở). */
export async function endOwnWebSession(userId: unknown, loginAt: unknown): Promise<void> {
  // Phiên rất cũ (không mốc đăng nhập) dùng chung 1 dòng với các phiên cũ khác của người đó → không đóng, tránh đẩy nhầm máy khác ra.
  if (!isId(userId) || typeof loginAt !== "number" || !(loginAt > 0)) return;
  const sessionKey = webSessionKey(loginAt);
  await db.loginSession
    .updateMany({ where: { userId, sessionKey, revokedAt: null }, data: { revokedAt: new Date(), revokedById: userId } })
    .catch((err: unknown) => console.error("[login-session] không đóng được phiên khi đăng xuất", errText(err)));
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
