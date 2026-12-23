import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canOpenHome, loadManagerStaffHome } from "@/lib/home/manager-staff-home";
import { homeApiDto } from "@/lib/home/manager-staff-home-model";

// GET /api/v1/home (OGS-196) — dữ liệu Trang chủ Manager / Staff (W02): 4 thẻ tasks · customers · notices · onboarding, mỗi thẻ
// { status: "ok", data } hoặc { status: "error" } (thẻ lỗi không kéo thẻ khác). Chỉ Commercial Manager / Staff / CEO / Admin; vai khác
// (Finance, People…) → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc gì. Khách lọc theo team (customerViewWhere — OGS-174). Không có
// Đã thu, Còn phải thu, ngân sách, file phụ lục, số toàn công ty; contract_value = null khi thiếu contract.value.view.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => {
  if (!(await canOpenHome(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return homeApiDto(await loadManagerStaffHome(session));
});
