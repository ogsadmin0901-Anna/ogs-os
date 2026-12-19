import { NextResponse, type NextRequest } from "next/server";
import { CredentialsSignin } from "next-auth";
import { signIn } from "@/lib/auth";
import { db } from "@/lib/db";
import { forbiddenJson } from "@/lib/rbac/forbidden";
import { isCrossSite, loginFailureOf, loginInputOf } from "@/lib/api-v1-auth-model";

// POST /api/v1/auth/login { username, password } (OGS-166) — đăng nhập web bằng CHÍNH luồng NextAuth hiện có (Credentials → checkCredentials:
// cùng giới hạn tần suất, cùng chống dò tài khoản). Đúng → đặt cookie phiên, trả { data: { user } }; sai → 401 { error:
// "invalid_credentials" }, KHÔNG tạo phiên. Bị khoá (đúng mật khẩu) → 403; quá nhiều lần → 429. Không đặt dưới /api/auth (của NextAuth).
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;
const BODY_MAX_BYTES = 10_000;

export async function POST(request: NextRequest) {
  if (isCrossSite(request.headers.get("origin"), request.headers.get("host"))) return forbiddenJson();
  const text = await request.text();
  let body: unknown = null;
  if (text.length <= BODY_MAX_BYTES) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  const { username, password } = loginInputOf(body);
  try {
    await signIn("credentials", { username, password, redirect: false });
  } catch (err) {
    if (err instanceof CredentialsSignin) {
      const failure = loginFailureOf(err.code);
      return NextResponse.json({ error: failure.error }, { status: failure.status, headers: noStore });
    }
    console.error("[api-v1/auth/login]", err instanceof Error ? err.name : "unknown");
    return NextResponse.json({ error: "server_error" }, { status: 500, headers: noStore });
  }
  const user = await db.user.findUnique({ where: { username }, select: { id: true, name: true, username: true, avatarUrl: true } });
  return NextResponse.json({ data: { user } }, { headers: noStore });
}
