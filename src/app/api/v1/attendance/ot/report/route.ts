import { otJson, otRoute } from "@/lib/attendance/ot-api";
import { otReport } from "@/lib/attendance/ot-server";

// GET /api/v1/attendance/ot/report?period=YYYY-MM&department=<id|all>&employee=<id|all> (OGS-195, OGS-423) — báo cáo Chấm công & OT.
// People và CEO xem cả công ty; quản lý trực tiếp (Employee.managerId) chỉ xem người mình quản lý; người khác → 403. period trống → tháng
// hiện tại (giờ VN). → { data: OtReportApi }: giờ OT chỉ tính phiếu Đã duyệt, Phiếu đang chờ đếm phiếu Chờ…; theo người: Vào trễ, Về
// sớm, Quên Check Out, Chưa chấm công, Bất thường; lọc 1 nhân viên → kèm chi tiết từng ngày (days). Không có trường tiền.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor, request, now }) => {
  const q = request.nextUrl.searchParams;
  return otJson(await otReport(actor, { period: q.get("period"), department: q.get("department"), employee: q.get("employee") }, now));
});
