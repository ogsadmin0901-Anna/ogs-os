import { NextResponse, type NextRequest } from "next/server";
import { checkCredentials } from "@/lib/auth-credentials";
import { db } from "@/lib/db";
import { MobileApiError, mobileError, readJson } from "@/lib/mobile/api";
import { signMobileToken } from "@/lib/mobile/token-format";

// POST /api/mobile/v1/auth/login { username, password } — đăng nhập Ogs OS App bằng đúng tài khoản Web (cùng luật kiểm:
// src/lib/auth-credentials.ts). Trả token app 30 ngày (lib/mobile/token-format.ts). Không cần token.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const result = await checkCredentials({ username, password });
    if (result.status === "rate_limited") throw new MobileApiError(429, "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 1 phút.");
    if (result.status === "locked") throw new MobileApiError(403, "Tài khoản đã bị khoá. Liên hệ quản trị để mở lại.", "account_locked");
    if (result.status !== "ok") throw new MobileApiError(401, "Tên đăng nhập hoặc mật khẩu không đúng", "invalid_credentials");
    const { token, expiresAt } = signMobileToken(result.user.id);
    const user = await db.user.findUnique({
      where: { id: result.user.id },
      select: { id: true, name: true, username: true, avatarUrl: true },
    });
    return NextResponse.json({ data: { token, expiresAt: expiresAt.toISOString(), user } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return mobileError(err);
  }
}
