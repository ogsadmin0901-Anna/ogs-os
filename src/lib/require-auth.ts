import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import type { VerifiedSessionBrand } from "@/lib/permissions";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMobileUserId } from "@/lib/mobile/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { mobileBearerToken, verifyMobileToken } from "@/lib/mobile/token-format";
import { getUserGrants } from "@/lib/rbac/can";
import { blockedSpaceTypesOf } from "@/lib/rbac/project-gate-model";
import { loadWorkViewScope } from "@/lib/tasks/work-view-server";
import { CHANGE_PASSWORD_PATH, isSessionRevoked, mobileLoginAtMs } from "@/lib/users/password-reset-model";

// Xác thực người gọi. Server-only, KHÔNG "use server": export ở đây không thành endpoint.
// JWT (30 ngày) không bị thu hồi khi user bị khoá / xoá, nên mỗi lần gọi đều đọc lại user từ DB:
// role lấy từ DB (không tin role trong token), user bị khoá / đã xoá thì bị chặn.
//  - Server action / server component: requireAuth() (ném ActionError).
//  - Route handler (API, SSE): getActiveRouteSession() (trả null, route tự trả 401).
//  - Route /api/agent/v1 (bot AI): đã xác thực token Bearer → runAsAgent(userId) đặt ngữ cảnh, requireAuth dùng bot làm người gọi.
//  - Route /api/mcp (connector Claude): token OAuth → runAsMcpUser(userId) (lib/mcp/route.ts).
//  - Route /api/mobile/v1 (Ogs OS App): token app → runAsMobileUser(userId) (lib/mobile/api.ts). Route dùng chung với Web (SSE, xem tệp
//    chat) nhận thêm token app qua getActiveRouteSession(request) — header `Authorization: Bearer qmsm_…`.
// Session trả về mang brand VerifiedSessionBrand: chỉ nó mới truyền được vào các helper của @/lib/authz.
// OGS-236: phiên web / token app đăng nhập TRƯỚC lúc Admin / CEO đặt lại mật khẩu → coi như chưa đăng nhập. Phiên web (cookie) của
// người đang phải đổi mật khẩu → requireAuth chuyển về /change-password (trừ action đổi mật khẩu), route API trả 401. App không bị chặn.

async function loadActiveSession(request?: Request) {
  // Bot AI (route agent đã xác thực token) / người dùng app (route mobile): không có cookie đăng nhập, người gọi = user của ngữ cảnh.
  // currentPersonUserId: bot làm thay người thật đã nhờ nó (runAsPerson — lib/agent/context.ts) → người gọi là người đó.
  const contextUserId = currentPersonUserId() ?? currentAgentUserId() ?? currentMobileUserId() ?? currentMcpUserId();
  let session;
  // Mốc đăng nhập của phiên (ms) để cắt phiên cũ khi Admin đặt lại mật khẩu; null = ngữ cảnh đã xác thực ở nơi khác (bot, connector đã
  // bị thu hồi khi đặt lại, route app đã kiểm token ở getActiveRouteSession(request) trước khi vào runAsMobileUser).
  let loginAtMs: number | null = null;
  let isWebCookie = false;
  if (contextUserId) session = await contextSession(contextUserId);
  else {
    // Route dùng chung Web + app: có token app trong header → chỉ tin token đó (sai / hết hạn = chưa đăng nhập, không rơi về cookie).
    const mobileToken = mobileBearerToken(request?.headers.get("authorization"));
    if (mobileToken) {
      const payload = verifyMobileToken(mobileToken);
      session = payload ? await contextSession(payload.userId) : null;
      if (payload) loginAtMs = mobileLoginAtMs(payload.issuedAt);
    } else {
      session = await auth();
      isWebCookie = true;
      loginAtMs = session?.user?.loginAt ?? 0;
    }
  }
  if (!isId(session?.user?.id)) return { status: "anonymous" } as const;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { accountStatus: true, role: true, mustChangePassword: true, passwordResetAt: true },
  });
  // OGS-168: Đã khóa → mọi phiên (cookie Web, token app, bot, connector) bị chặn ngay ở request kế tiếp.
  if (!user || user.accountStatus === "LOCKED") return { status: "inactive" } as const;
  // OGS-236: đăng nhập trước lúc đặt lại mật khẩu → phiên đã bị cắt.
  if (loginAtMs !== null && isSessionRevoked(loginAtMs, user.passwordResetAt)) return { status: "anonymous" } as const;
  const mustChangePassword = isWebCookie && user.mustChangePassword;
  // OGS-146: khu Dự án & Công việc theo quyền "projects.view" (Admin có qua bypass, bot không bị chặn) — đọc 1 lần / request (cache).
  // OGS-174: phạm vi xem việc theo vai trò × Không gian (bảng quyền V6.3) — tính lại mỗi lượt, không lưu qua request.
  const [blockedSpaceTypes, workScope] = await Promise.all([
    (async () => blockedSpaceTypesOf(await getUserGrants(session.user.id)))(),
    loadWorkViewScope(session.user.id),
  ]);
  const verified = { ...session, user: { ...session.user, role: user.role, blockedSpaceTypes, workScope } };
  return { status: "active", mustChangePassword, session: verified as typeof verified & VerifiedSessionBrand } as const;
}

async function contextSession(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  return user ? { user: { id: user.id, name: user.name }, expires: new Date(Date.now() + 60_000).toISOString() } : null;
}

/**
 * Session của người gọi (role đọc lại từ DB). Chưa đăng nhập / phiên đã bị cắt → "Unauthorized"; user bị khoá / đã xoá → "Account is
 * locked". Phiên web đang phải đổi mật khẩu (OGS-236) → chuyển về /change-password, trừ khi `allowMustChangePassword` (action đổi
 * mật khẩu chính mình).
 */
export async function requireAuth(options?: { allowMustChangePassword?: boolean }) {
  const result = await loadActiveSession();
  if (result.status === "anonymous") throw new ActionError("Unauthorized");
  if (result.status === "inactive") throw new ActionError("Account is locked");
  if (result.mustChangePassword && !options?.allowMustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  return result.session;
}

/** Session đã xác thực mà mọi helper phân quyền (@/lib/authz) nhận. */
export type AuthSession = Awaited<ReturnType<typeof requireAuth>>;

export async function requireAdmin() {
  const session = await requireAuth();
  if (session.user.role !== "ADMIN") {
    throw new ActionError("Admin access required");
  }
  return session;
}

/**
 * Cho route handler (API route, SSE): session nếu user còn tồn tại và không bị khoá, ngược lại null. Không throw.
 * Truyền `request` để nhận thêm token Ogs OS App (`Authorization: Bearer qmsm_…`); `handleUpload` (upload-route) cũng truyền request. Bearer chỉ có tác dụng ở route middleware cho qua — hiện là `/api/mobile/v1/*` và SSE.
 * Dùng: `const session = await getActiveRouteSession(); if (!session) return new Response("Unauthorized", { status: 401 });`
 */
export async function getActiveRouteSession(request?: Request): Promise<AuthSession | null> {
  const result = await loadActiveSession(request);
  // OGS-236: phiên web đang phải đổi mật khẩu → API web coi như chưa đăng nhập (401) cho tới khi đổi xong.
  return result.status === "active" && !result.mustChangePassword ? result.session : null;
}

/**
 * User còn tồn tại, không bị khoá, và (OGS-236) chưa bị Admin / CEO đặt lại mật khẩu sau mốc `sinceMs`. Stream SSE đang mở dùng để kiểm
 * lại định kỳ rồi đóng stream nếu false — `sinceMs` = lúc mở stream (phiên đã qua kiểm tra lúc đó, nên đặt lại sau mốc này = phiên bị cắt).
 */
export async function isActiveUser(userId: string, sinceMs?: number): Promise<boolean> {
  if (!isId(userId)) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { accountStatus: true, passwordResetAt: true } });
  if (user === null || user.accountStatus === "LOCKED") return false;
  return sinceMs === undefined || !isSessionRevoked(sinceMs, user.passwordResetAt);
}
