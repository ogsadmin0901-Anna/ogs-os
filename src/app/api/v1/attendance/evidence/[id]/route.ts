import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { otRoute } from "@/lib/attendance/ot-api";
import { canViewEvidence, presignEvidence } from "@/lib/attendance/attendance-evidence-server";

// GET /api/v1/attendance/evidence/<id> (OGS-423) — xem file bằng chứng của phiếu OT / đề nghị chỉnh công. Kiểm MỖI lần (người tải lên,
// người gửi, quản lý trực tiếp, người duyệt theo vai, người đã duyệt) rồi chuyển tới link R2 ký 5 phút. Không có quyền / không có file →
// 404 như nhau (không lộ file có tồn tại).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export const GET = otRoute<{ id: string }>(async ({ actor, params }) => {
  if (!isId(params.id)) return notFound();
  const ev = await db.attendanceEvidence.findUnique({
    where: { id: params.id },
    select: { uploaderId: true, otId: true, correctionId: true, fileKey: true, fileName: true },
  });
  if (!ev || !(await canViewEvidence(actor, ev))) return notFound();
  const location = await presignEvidence(ev);
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
});
