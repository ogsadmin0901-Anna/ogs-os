import { NextResponse, type NextRequest } from "next/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { loadMe } from "@/lib/app-shell/me-server";
import { unauthorizedJson } from "@/lib/rbac/forbidden";

// GET /api/v1/me (OGS-166) — người đang đăng nhập (phiên web; token Ogs OS App cũng nhận): user, role (vai trò V6.3, null = người dùng
// cũ), permissions (quyền thực tế), menu, bottomTabs — cùng model với menu trên web. Chưa đăng nhập / bị khoá → 401 { error }.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getActiveRouteSession(request);
  if (!session) return unauthorizedJson();
  const me = await loadMe(session.user.id);
  if (!me) return unauthorizedJson();
  return NextResponse.json({ data: me }, { headers: { "Cache-Control": "no-store" } });
}
