import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/lib/auth";
import { forbiddenJson } from "@/lib/rbac/forbidden";
import { isCrossSite } from "@/lib/api-v1-auth-model";

// POST /api/v1/auth/logout (OGS-166) — xoá cookie phiên web (NextAuth signOut, không chuyển trang). Sau đó GET /api/v1/me → 401.
// Chưa đăng nhập cũng trả 200 (đăng xuất lặp lại an toàn).
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (isCrossSite(request.headers.get("origin"), request.headers.get("host"))) return forbiddenJson();
  await signOut({ redirect: false });
  return NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": "no-store" } });
}
