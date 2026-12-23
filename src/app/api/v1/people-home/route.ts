import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canOpenPeopleHomeFor, loadPeopleHome } from "@/lib/hr/people-home";
import { peopleHomeApiDto } from "@/lib/hr/people-home-model";

// GET /api/v1/people-home (OGS-198) — số của Trang chủ People (W35): 4 ô, 2 biểu đồ (phòng chính, loại HĐ hiện hành), phễu tuyển dụng
// (chưa có dữ liệu → null), Sắp tới 30 ngày, Việc People (tối đa 10). Chỉ vai V6.3 CEO / People + Admin; vai khác (kể cả CEO / HR cũ),
// bot → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì. Không có lương, không có giá trị CCCD, sinh nhật chỉ ngày / tháng.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => {
  if (!(await canOpenPeopleHomeFor(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return peopleHomeApiDto(await loadPeopleHome(session));
});
