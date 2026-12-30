import type { NextRequest } from "next/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { toCsv } from "@/lib/finance/pnl-model";
import { loadFinWorkingFiles } from "@/lib/working-files/working-file-server";
import { filterFinFiles, finFilesCsvMatrix, finFilesCsvName, parseFinFileQuery } from "@/lib/working-files/fin-working-file-model";

// OGS-396 — Xuất CSV tab Working File của Tài chính: GET /api/finance/working-files/export?q=&type=&source=&status=
// Máy chủ tự kiểm quyền Working File MỖI lần (CEO / vai gộp Tài chính & Nhân sự — như tab): chưa đăng nhập → 401, không có quyền → 403, không
// có dòng nào trong phản hồi. File = đúng các link người xem được thấy, lọc theo cùng luật ô tìm / Type / Source / Status của bảng
// (fin-working-file-model.ts), 6 cột mặc định (URL đầy đủ) + người thêm. Không cấp thêm quyền Drive (chỉ là link).

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const plain = (body: string, status: number) => new Response(body, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: NextRequest) {
  const session = await getActiveRouteSession(req);
  if (!session) return plain("Unauthorized", 401);
  const data = await loadFinWorkingFiles(session);
  if (!data) return plain("Forbidden", 403);
  const query = parseFinFileQuery(Object.fromEntries(req.nextUrl.searchParams));
  const rows = filterFinFiles(data.rows, query, data.columns);
  return new Response(toCsv(finFilesCsvMatrix(rows, data.columns)), {
    headers: {
      "cache-control": "no-store",
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${finFilesCsvName(vnToday())}"`,
      "x-content-type-options": "nosniff",
    },
  });
}
