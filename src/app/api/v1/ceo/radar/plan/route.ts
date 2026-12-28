import { apiV1Route } from "@/lib/tasks/api-v1";
import { vnToday } from "@/lib/calendar-time";
import { parseRadarPeriod } from "@/lib/ceo/radar-model";
import { assertCeoRadar, loadPlanView } from "@/lib/ceo/radar-server";

// GET /api/v1/ceo/radar/plan?ky=2026|2026-q2|2026-03|2026-ytd (OGS-338) — số của tab 1 «Mục tiêu kinh doanh»: khối A–C (số Radar + 3 kịch
// bản Mô phỏng 01–03), khối D P&L Summary (Actual theo luật báo cáo P&L Finance), khối E Client Cashflow. Kỳ thiếu / lạ → Năm của hôm nay.
// Chỉ đọc. Chỉ CEO V6.3 (khoá ceo.radar); Admin, vai khác, bot → 403, kiểm trước khi đọc.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  return loadPlanView(session, parseRadarPeriod(params, vnToday()));
});
