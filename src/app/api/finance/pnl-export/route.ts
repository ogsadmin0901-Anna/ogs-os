import type { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { getActiveRouteSession } from "@/lib/require-auth";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { getFinLocale } from "@/lib/finance/fin-locale";
import { finMessages } from "@/lib/finance/pnl-i18n";
import { describeFilters, exportFileName, parsePnlFilters, parsePnlPeriod, periodLabel, pnlExportMatrix, toCsv } from "@/lib/finance/pnl-model";
import { loadPnlView } from "@/lib/finance/pnl-queries";
import { loadScopeOptions } from "@/lib/finance/finance-v63-queries";
import { FIN_NONE } from "@/lib/finance/finance-filter-model";

// Xuất báo cáo Doanh thu / Chi phí / Lợi nhuận (OGS-85 AC5, AC6): GET /api/finance/pnl-export?format=csv|xlsx&period=…&customer=…
// Máy chủ tự kiểm finance.view MỖI lần (không chỉ ẩn nút): chưa đăng nhập → 401, không có quyền → 403, không có số nào trong phản hồi.
// File = đúng các dòng / cột đang hiện trên tab theo kỳ + bộ lọc của query (cùng hàm tính pnl-model.ts). Chữ theo ngôn ngữ người xem.
// OGS-406: đúng 7 cột của bảng V4 (thêm 2 cột % Doanh thu); thiếu số → "N/A".

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const plain = (body: string, status: number) => new Response(body, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: NextRequest) {
  const session = await getActiveRouteSession();
  if (!session) return plain("Unauthorized", 401);
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) return plain("Forbidden", 403);

  const params = Object.fromEntries(req.nextUrl.searchParams);
  const format = params.format === "xlsx" ? "xlsx" : params.format === "csv" ? "csv" : null;
  if (!format) return plain("Bad format", 400);
  const period = parsePnlPeriod(params.period, new Date());
  const filters = parsePnlFilters(params);
  const locale = await getFinLocale();
  const t = finMessages(locale);

  const view = await loadPnlView(period, filters);
  const matrix = pnlExportMatrix(view.report, t);
  const fileName = exportFileName(period.key, format);
  const headers = {
    "cache-control": "no-store",
    "content-disposition": `attachment; filename="${fileName}"`,
    "x-content-type-options": "nosniff",
  };

  if (format === "csv") return new Response(toCsv(matrix), { headers: { ...headers, "content-type": "text/csv; charset=utf-8" } });

  const label = (list: { value: string; label: string }[], v: string | null) => (v ? (list.find((o) => o.value === v)?.label ?? v) : null);
  // OGS-201: Client / Brand của bộ lọc chung ("none" = Không gắn).
  const scope = filters.client || filters.brand ? await loadScopeOptions() : null;
  const scopeLabel = (list: { value: string; label: string }[] | undefined, v: string | null) =>
    v === FIN_NONE ? t.filters.none : label(list ?? [], v);
  const info = describeFilters(
    periodLabel(period.key, locale, t),
    {
      customer: label(view.options.customers, filters.customerId),
      project: label(view.options.projects, filters.projectId),
      service: label(view.options.services, filters.serviceId),
      leadSource: filters.leadSource,
      cc: label(view.options.costCenters, filters.cc),
      client: scopeLabel(scope?.clients, filters.client),
      brand: scopeLabel(scope?.brands, filters.brand),
    },
    t,
  );
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  // OGS-406: 7 cột — Chỉ tiêu · Kế hoạch · % DT kế hoạch · Thực tế · % DT thực tế · Chênh lệch · % đạt / sử dụng.
  sheet["!cols"] = [{ wch: 40 }, { wch: 18 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 18 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(book, sheet, t.title.slice(0, 31).replace(/[\\/?*[\]:]/g, "-"));
  const infoSheet = XLSX.utils.aoa_to_sheet(info);
  infoSheet["!cols"] = [{ wch: 20 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(book, infoSheet, t.filters.button);
  const buf = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: { ...headers, "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  });
}
