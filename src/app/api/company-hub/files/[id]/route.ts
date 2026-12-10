import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { getActiveRouteSession } from "@/lib/require-auth";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { presignHubFile } from "@/lib/company-hub/hub-files";
import { getHubFileForViewer } from "@/lib/company-hub/hub-store";

// Xem / tải file đính kèm Company Hub (OGS-99): GET /api/company-hub/files/<id> (ảnh / PDF mở xem), ?download=1 (tải về). Kiểm MỖI lần:
// quyền Xem Hub + xem được dòng cha (mức chia sẻ; bản tin Chờ duyệt chỉ người quản lý) rồi chuyển tới link R2 ký 5 phút. Không có
// quyền / không có file / dòng đã xoá → 404 như nhau.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getActiveRouteSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: { "cache-control": "no-store" } });

  const { id } = await params;
  if (!isId(id)) return notFound();
  const viewer = await hubViewerOf(session.user.id);
  const file = await getHubFileForViewer(db, viewer, id);
  if (!file) return notFound();

  const location = await presignHubFile(file, req.nextUrl.searchParams.get("download") === "1");
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
}
