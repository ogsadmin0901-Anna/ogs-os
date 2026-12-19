import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { hasAnyPermission, requireApiPermission } from "@/lib/rbac/forbidden";
import { loadWorkViewScope } from "@/lib/tasks/work-view-server";
import { customerViewWhere } from "@/lib/tasks/work-view-model";

// GET /api/v1/clients?take= (OGS-166) — danh sách khách (Clients) theo quyền V6.3, kiểm ở máy chủ MỖI lần:
//  - thiếu "clients.view" (vd People) → 403 { error: "forbidden" }, không dữ liệu (AC4); chưa đăng nhập → 401.
//  - "clients.view_all" (CEO, Finance; Admin qua bypass) → mọi khách (mã, tên).
//  - chỉ "clients.view" (Manager, Staff) → khách team mình (crm_customer.team_id thuộc team V6.3 của mình) + khách mình phụ trách —
//    cùng luật hồ sơ khách của OGS-174 (work-view-model.ts customerViewWhere).
export const dynamic = "force-dynamic";

const MAX_TAKE = 200;

export async function GET(request: NextRequest) {
  const session = await requireApiPermission(request, "clients.view");
  if (session instanceof Response) return session;
  const raw = Number(request.nextUrl.searchParams.get("take") ?? 50);
  const take = Number.isInteger(raw) && raw > 0 ? Math.min(raw, MAX_TAKE) : 50;
  const all = await hasAnyPermission(session.user.id, ["clients.view_all"]);
  const where = all ? {} : customerViewWhere(await loadWorkViewScope(session.user.id));
  const clients = await db.crmCustomer.findMany({ where, select: { id: true, code: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take });
  return NextResponse.json({ data: { clients, scope: all ? "all" : "team" } }, { headers: { "Cache-Control": "no-store" } });
}
