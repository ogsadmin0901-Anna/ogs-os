import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { getActiveRouteSession } from "@/lib/require-auth";
import { viewerOf } from "@/lib/hr/access";
import { canViewSensitive } from "@/lib/hr/hr-model";
import { isContractObjectKey, presignContractFile } from "@/lib/hr/contract-files";

// Tải file hợp đồng NV (OGS-13): GET /api/hr/contracts/<id>/file. Chỉ hr.manage và chính chủ (như tab Hợp đồng & tài liệu) —
// kiểm MỖI lần rồi chuyển hướng tới link R2 ký 5 phút. Không có quyền / không có file → 404 như nhau.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getActiveRouteSession();
  if (!session) return new Response("Unauthorized", { status: 401, headers: { "cache-control": "no-store" } });

  const { id } = await params;
  if (!isId(id)) return notFound();
  const contract = await db.employeeContract.findUnique({
    where: { id },
    select: { id: true, fileKey: true, fileName: true, employee: { select: { userId: true } } },
  });
  if (!contract || !isContractObjectKey(contract.id, contract.fileKey)) return notFound();
  if (!canViewSensitive(await viewerOf(session), contract.employee)) return notFound();

  const location = await presignContractFile({ key: contract.fileKey, fileName: contract.fileName ?? "hop-dong" });
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
}
