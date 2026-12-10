import type { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { getActiveRouteSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { isId } from "@/lib/ids";
import { db } from "@/lib/db";
import { getLocale } from "next-intl/server";
import { normalizeCiLocale } from "@/lib/import/customer-import-i18n";
import { loadCustomerBatchReport } from "@/lib/import/customer-import-queries";
import { reconcileSheets, reportFileName } from "@/lib/import/customer-import-view";

// Tải báo cáo đối soát (xlsx) của 1 lô Nhập khách (OGS-92 AC7): GET /api/spaces/<spaceId>/customer-import/<mã lô>/report.
// Máy chủ tự kiểm quyền MỖI lần (không chỉ ẩn nút): chưa đăng nhập → 401, không phải Admin → 403 (không đọc lô nào).
// Mọi ô chữ bắt đầu bằng = + - @ được thêm ' ở đầu (escapeFormula trong reconcileSheets).

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const plain = (body: string, status: number) => new Response(body, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ spaceId: string; code: string }> }) {
  const session = await getActiveRouteSession();
  if (!session) return plain("Unauthorized", 401);
  if (!isSystemAdmin(session)) return plain("Forbidden", 403);

  const { spaceId, code } = await params;
  if (!isId(spaceId)) return plain("Not found", 404);
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (space?.type !== "CRM") return plain("Not found", 404);
  const report = await loadCustomerBatchReport(spaceId, decodeURIComponent(code));
  if (!report) return plain("Not found", 404);

  let locale = normalizeCiLocale(undefined);
  try {
    // Ngôn ngữ chung của người dùng (OGS-73: hồ sơ → cookie → VI).
    locale = normalizeCiLocale(await getLocale());
  } catch {
    // Ngoài request → VI.
  }
  const book = XLSX.utils.book_new();
  for (const s of reconcileSheets(report.view, report.entries, locale)) {
    const sheet = XLSX.utils.aoa_to_sheet(s.rows);
    sheet["!cols"] = s.widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, s.name.slice(0, 31));
  }
  const buf = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="${reportFileName(report.view.code)}"`,
      "x-content-type-options": "nosniff",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
}
