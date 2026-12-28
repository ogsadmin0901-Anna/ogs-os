import { apiV1Route } from "@/lib/tasks/api-v1";
import { vnToday } from "@/lib/calendar-time";
import { parseRadarPeriod } from "@/lib/ceo/radar-model";
import { assertCeoRadar, loadRadarDashboard } from "@/lib/ceo/radar-server";

// GET /api/v1/ceo/radar?ky=2026|2026-q2|2026-03|2026-ytd — số của tab 2 «CEO Radar» (OGS-339, chỉ xem): thẻ KPI (Revenue Target / Actual /
// % đạt / Gap, Client theo Tier, Profit Margin, Staff Cost/Revenue, Đã thu / Dự thu tiếp) + 3 biểu đồ, dựng từ đúng dữ liệu tab 1 (kịch bản
// tab 1 áp dụng khi mở trang, bản đã lưu). Kỳ cùng dạng bộ chọn kỳ chung; thiếu / lạ → Năm của hôm nay.
// Chỉ CEO V6.3 (khoá ceo.radar); Admin, vai khác, bot → 403, kiểm trước khi đọc. Không có PUT / POST (tab chỉ xem).
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  return loadRadarDashboard(session, parseRadarPeriod(params, vnToday()));
});
