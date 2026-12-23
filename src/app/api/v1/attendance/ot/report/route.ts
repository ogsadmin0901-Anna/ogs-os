import { otJson, otRoute } from "@/lib/attendance/ot-api";
import { otReport } from "@/lib/attendance/ot-server";

// GET /api/v1/attendance/ot/report?period=YYYY-MM&department=<id|all> (OGS-195) — báo cáo Chấm công & OT, chỉ People và CEO (vai khác
// → 403). period trống → tháng hiện tại (giờ VN). → { data: OtReportApi }: giờ OT chỉ tính phiếu Đã duyệt, Phiếu đang chờ đếm phiếu
// Chờ…; các cột chấm công null (nối sau). Không có trường tiền.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor, request, now }) => {
  const q = request.nextUrl.searchParams;
  return otJson(await otReport(actor, q.get("period"), q.get("department"), now));
});
