import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { PATHNAME_HEADER } from "@/lib/app-shell/request-path";

// Edge-light instance (chỉ authConfig — không Credentials/bcrypt/db) → middleware nhẹ.
const { auth } = NextAuth(authConfig);

export default auth((req) => {
  const path = req.nextUrl.pathname;
  // OGS-236: trang Quên mật khẩu dùng khi chưa đăng nhập (như /login).
  const isOnLogin = path.startsWith("/login") || path === "/forgot-password";
  const isAuthApi = path.startsWith("/api/auth");
  const isForceLogout = path.startsWith("/api/force-logout");
  // API cho bot AI (PM-AI / DEV-AI): tự xác thực token Bearer trong route (src/lib/agent/api.ts), không dùng cookie.
  const isAgentApi = path.startsWith("/api/agent/v1/");
  // API cho Ogs OS App (EXC-1436): tự xác thực token app trong route (src/lib/mobile/api.ts), không dùng cookie.
  const isMobileApi = path.startsWith("/api/mobile/v1/");
  // Luồng realtime dùng chung Web + app: app gửi token app (Bearer qmsm_…) — route tự kiểm (getActiveRouteSession(request)).
  const isMobileRealtime = path === "/api/chat/sse" && /^Bearer\s+qmsm_/i.test(req.headers.get("authorization") ?? "");
  // Connector MCP của Claude (docs/MCP.md): cổng /api/mcp tự xác thực token OAuth; đăng ký ứng dụng / đổi token / metadata là điểm công
  // khai theo chuẩn OAuth (src/lib/mcp/). Trang /oauth/authorize KHÔNG nằm ở đây — vẫn cần đăng nhập OS.
  const isMcpPublic = path === "/api/mcp" || path.startsWith("/api/oauth/") || path.startsWith("/.well-known/");
  // Báo phát hành từ deploy-prod.sh (POST /api/ops/released): tự xác thực Bearer OPS_RELEASE_TOKEN trong route (src/lib/agent/release-model.ts).
  const isOpsApi = path.startsWith("/api/ops/");
  // OGS-166: đăng nhập / đăng xuất / người đang đăng nhập của API v1 — route tự trả 401 JSON (login không cần phiên).
  const isV1AuthApi = path.startsWith("/api/v1/auth/") || path === "/api/v1/me";
  // OGS-194: Chấm công nhận cả phiên web lẫn token app (như /api/v1/me) — route tự xác thực, tự trả 401 JSON.
  const isV1AttendanceApi = path.startsWith("/api/v1/attendance/");
  const isApi = path.startsWith("/api");
  const hasValidSession = !!req.auth?.user?.id;

  // Always allow auth API + force-logout
  if (isAuthApi || isForceLogout || isAgentApi || isMobileApi || isMobileRealtime || isMcpPublic || isOpsApi || isV1AuthApi || isV1AttendanceApi) return;

  // Protect other API routes
  if (isApi && !hasValidSession) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (isApi) return;

  // On login page — don't redirect back if session exists
  // (user may have invalid session from DB reset)
  if (isOnLogin) return;

  // Not logged in → redirect to login
  if (!hasValidSession) {
    const login = new URL("/login", req.nextUrl);
    // Trang Cho phép của connector Claude: đăng nhập xong quay lại đúng yêu cầu kết nối (login chỉ nhận next bắt đầu bằng /oauth/authorize?).
    if (path === "/oauth/authorize") login.searchParams.set("next", `${path}${req.nextUrl.search}`);
    return Response.redirect(login);
  }

  // OGS-166: đường dẫn thật cho layout chặn link ngoài quyền (src/lib/rbac/forbidden.ts) — luôn ghi đè header trình duyệt gửi lên.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(PATHNAME_HEADER, path);
  return NextResponse.next({ request: { headers: requestHeaders } });
});

export const config = {
  // icon-192.png: public app logo used as the desktop-notification icon (the OS may fetch it without the session).
  // agents/: ảnh đại diện tĩnh của các bot agent (public/agents/*.svg) — cũng có thể hiện trong thông báo máy, không cần phiên.
  // icon.png / apple-icon.png (src/app — icon tab / màn hình chính) + brand/ (logo Ogs OS, public/brand/): trang đăng nhập cần khi chưa có phiên.
  // PWA (OGS-74): manifest, service worker, trang "Không có kết nối", icon + splash cài app — trình duyệt tải không kèm phiên.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|icon-192.png|agents/|brand/|manifest.webmanifest|sw.js|offline.html|pwa-192.png|pwa-512.png|pwa-maskable-512.png|pwa-splash).*)",
  ],
};
