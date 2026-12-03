import { NextResponse, type NextRequest } from "next/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { googleConfig } from "@/lib/google/config";
import { googleAuthUrl } from "@/lib/google/oauth";
import { GOOGLE_NONCE_COOKIE, GOOGLE_STATE_TTL_MS } from "@/lib/google/connect-page";
import { randomNonce, safeReturnTo, signState } from "@/lib/google/secrets";

// Bắt đầu kết nối Google (nút "Kết nối Google" trong form sự kiện mở URL này trong popup):
// ký `state` (người dùng + nonce + hạn 10 phút) và gắn nonce vào cookie httpOnly → /api/google/callback kiểm cả hai.

export async function GET(req: NextRequest) {
  const session = await getActiveRouteSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const config = googleConfig();
  if (!config) return new Response("Google chưa được cấu hình trên máy chủ này", { status: 503 });

  const nonce = randomNonce();
  const state = signState({
    userId: session.user.id,
    returnTo: safeReturnTo(req.nextUrl.searchParams.get("returnTo")),
    nonce,
    expiresAt: Date.now() + GOOGLE_STATE_TTL_MS,
  });
  const res = NextResponse.redirect(googleAuthUrl(config, state));
  res.cookies.set(GOOGLE_NONCE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.baseUrl.startsWith("https://"),
    path: "/api/google",
    maxAge: GOOGLE_STATE_TTL_MS / 1000,
  });
  return res;
}
