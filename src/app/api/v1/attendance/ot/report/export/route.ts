import { otRoute, OT_NO_STORE } from "@/lib/attendance/ot-api";
import { loadOtDepartmentOptions, otReportForExport } from "@/lib/attendance/ot-server";
import { buildOtExportXlsx } from "@/lib/attendance/ot-export";
import { OT_MSG, OtError, exportFileName } from "@/lib/attendance/ot-model";

// GET /api/v1/attendance/ot/report/export?period=YYYY-MM&department=<id|all> (OGS-195) — xuất Excel đúng bộ lọc của báo cáo, chỉ People
// và CEO (vai khác → 403). 1 sheet "Timesheet Import", đúng 12 cột tab 05 Timesheet Import của HR Master (OT_EXPORT_COLUMNS). Cột chấm
// công + Ngày còn trống để trống; Emp_ID trống khi hồ sơ chưa có mã. Không có cột tiền. Kỳ chưa có dữ liệu → file chỉ có tiêu đề.
// OGS-423 (AC7): tên file + sheet "Kỳ dữ liệu" ghi rõ từ ngày – đến ngày. Vẫn chỉ People / CEO (quản lý trực tiếp xem báo cáo team nhưng
// không xuất). Tạo file lỗi (OGS-233) → log [api-v1/attendance/ot/report/export] kèm nguyên nhân, trả 500 { error: "ot_export_failed", message }.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALL_DEPARTMENTS = "Tất cả bộ phận / All departments"; // i18n-ignore — chữ trong file Excel xuất cho FIN

export const GET = otRoute(async ({ actor, request, now }) => {
  const q = request.nextUrl.searchParams;
  const report = await otReportForExport(actor, { period: q.get("period"), department: q.get("department"), employee: q.get("employee") }, now);
  const departmentLabel = report.department === "all" ? ALL_DEPARTMENTS : ((await loadOtDepartmentOptions()).find((d) => d.id === report.department)?.label ?? "");
  let file: Uint8Array<ArrayBuffer>;
  try {
    file = await buildOtExportXlsx(report, { departmentLabel, exportedAt: now });
  } catch (err) {
    console.error("[api-v1/attendance/ot/report/export] tạo file Excel lỗi:", err instanceof Error ? err.message : "unknown");
    throw new OtError(500, "ot_export_failed", OT_MSG.exportFailed);
  }
  return new Response(file, {
    headers: {
      ...OT_NO_STORE,
      "content-disposition": `attachment; filename="${exportFileName(report.period)}"`,
      "x-content-type-options": "nosniff",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
});
