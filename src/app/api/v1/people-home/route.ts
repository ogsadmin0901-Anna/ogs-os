import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canOpenPeopleHomeFor, loadPeopleHome } from "@/lib/hr/people-home";
import { peopleTabApiDto } from "@/lib/hr/people-studio-model";

// GET /api/v1/people-home (OGS-198) — số của Trang chủ People (W35): 4 ô, 2 biểu đồ (phòng chính, loại HĐ hiện hành), phễu tuyển dụng
// (chưa có dữ liệu → null), Sắp tới 30 ngày, Việc People (tối đa 10). Chỉ vai V6.3 CEO / People + Admin; vai khác (kể cả CEO / HR cũ),
// bot → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì. Không có giá trị CCCD, sinh nhật chỉ ngày / tháng.
// OGS-417 (tab Tổng quan People Studio): thêm `studio` (5 ô KPI, biểu đồ, cảnh báo) theo ?month=YYYY-MM&department=<id>&status=
// all|PROBATION|ACTIVE. Trường `payroll` (Chi phí nhân sự ÷ Doanh thu từ P&L FIN) CHỈ có khi người gọi có quyền lương (canAccessSalary —
// gọi qua bot / MCP / app luôn không có); không có quyền thì máy chủ không đọc số FIN và phản hồi không có trường này.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  if (!(await canOpenPeopleHomeFor(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  return peopleTabApiDto(await loadPeopleHome(session, params));
});
