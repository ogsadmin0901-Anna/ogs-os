import { NextResponse } from "next/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { v63RolesOf } from "@/lib/rbac/forbidden";
import { canOpenMyTeam } from "@/lib/app-shell/v63-frame-model";
import { loadMyTeam } from "@/lib/my-team/my-team-server";

// OGS-224 — GET /api/team: Team của tôi (nhân viên có quản lý trực tiếp là người gọi + 3 số Đang làm · Quá hạn · Xong tuần này).
// Chỉ vai Commercial Manager (v63 "mgr"): chưa đăng nhập → 401, vai khác → 403 (kiểm MỖI lần ở máy chủ). Chỉ đọc.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

export async function GET() {
  const session = await getActiveRouteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  if (!canOpenMyTeam(await v63RolesOf(session.user.id))) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  return NextResponse.json(await loadMyTeam(session.user.id), { headers: NO_STORE });
}
