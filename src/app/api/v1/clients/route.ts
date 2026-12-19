import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { hasAnyPermission, requireApiPermission } from "@/lib/rbac/forbidden";

// GET /api/v1/clients?take= (OGS-166) — danh sách khách (Clients) theo quyền V6.3, kiểm ở máy chủ MỖI lần:
//  - thiếu "clients.view" (vd People) → 403 { error: "forbidden" }, không dữ liệu (AC4); chưa đăng nhập → 401.
//  - "clients.view_all" (CEO, Finance; Admin qua bypass) → mọi khách (mã, tên).
//  - chỉ "clients.view" (Manager, Staff) → khách team mình: khách chưa có team_id (thuộc OGS-174) nên hiện trả danh sách trống (spec mục 9).
export const dynamic = "force-dynamic";

const MAX_TAKE = 200;

export async function GET(request: NextRequest) {
  const session = await requireApiPermission(request, "clients.view");
  if (session instanceof Response) return session;
  const raw = Number(request.nextUrl.searchParams.get("take") ?? 50);
  const take = Number.isInteger(raw) && raw > 0 ? Math.min(raw, MAX_TAKE) : 50;
  const all = await hasAnyPermission(session.user.id, ["clients.view_all"]);
  const clients = all
    ? await db.crmCustomer.findMany({ select: { id: true, code: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take })
    : [];
  return NextResponse.json({ data: { clients, scope: all ? "all" : "team" } }, { headers: { "Cache-Control": "no-store" } });
}
