import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { getFinLocale } from "@/lib/finance/fin-locale";
import { parseFinanceFilters } from "@/lib/finance/finance-filter-model";
import { parseFinanceLocation } from "@/lib/finance/finance-catalog";
import { buildExportSheets, type ExportTranslate } from "@/lib/finance/finance-export";
import { exportFileName, parseExportPurpose } from "@/lib/finance/finance-export-model";
import { exportWorkbook } from "@/lib/finance/finance-export-xlsx";
import { csvFileName, sheetToCsv } from "@/lib/finance/revenue-tab-model";

// Xuất Excel 6 mục đích của /finance (OGS-203): GET /api/finance/export?purpose=view|ledger|arap|bank|pnl|ceo&tab=&sub=&client=&brand=
// &status=&from=&to=(&period=… của tab P&L). Nhận đúng tham số bộ lọc trên URL của trang (nút Xuất Excel gửi nguyên query).
// Máy chủ tự kiểm finance.view MỖI lần (không chỉ ẩn nút): chưa đăng nhập → 401, không có quyền → 403, không có số nào trong phản hồi.
// File .xlsx (exceljs — finance-export-xlsx.ts) tên OGS_FIN_<mục đích>_<từ>_<đến>.xlsx. Nội dung: src/lib/finance/finance-export.ts (+ finance-export-model.ts).
// OGS-402: &format=csv → file .csv (UTF-8 có BOM) của sheet đầu — cùng loader, cùng bộ lọc, cùng kiểm quyền với file Excel (nút Xuất CSV).

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const plain = (body: string, status: number) => new Response(body, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: NextRequest) {
  const session = await getActiveRouteSession();
  if (!session) return plain("Unauthorized", 401);
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) return plain("Forbidden", 403);

  const params = Object.fromEntries(req.nextUrl.searchParams) as Record<string, string | undefined>;
  const purpose = parseExportPurpose(params.purpose);
  if (!purpose) return plain("Bad purpose", 400);
  const now = new Date();
  const loc = parseFinanceLocation(params.tab, params.sub);
  const filters = parseFinanceFilters(params, loc, now);
  const [locale, tr, trCommon, trAnnex] = await Promise.all([
    getFinLocale(),
    getTranslations("components.finance.export"),
    getTranslations("common"),
    getTranslations("components.finance.annexes"),
  ]);
  const wrap = (fn: unknown): ExportTranslate => (key, values) => (fn as ExportTranslate)(key, values);

  let sheets;
  try {
    sheets = await buildExportSheets(purpose, { session, loc, filters, params, locale, now, t: wrap(tr), tc: wrap(trCommon), ta: wrap(trAnnex) });
  } catch (err) {
    // Loader tự kiểm quyền lại (vd mục Phụ lục cần quyền xem phụ lục) → ActionError = không được xem phần đó.
    if (err instanceof ActionError) return plain("Forbidden", 403);
    throw err;
  }

  if (params.format === "csv") {
    return new Response(sheets[0] ? sheetToCsv(sheets[0]) : "\uFEFF", {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="${csvFileName(exportFileName(purpose, filters.from, filters.to))}"`,
        "x-content-type-options": "nosniff",
        "content-type": "text/csv; charset=utf-8",
      },
    });
  }

  const body = await exportWorkbook(sheets);
  return new Response(body, {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="${exportFileName(purpose, filters.from, filters.to)}"`,
      "x-content-type-options": "nosniff",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
}
