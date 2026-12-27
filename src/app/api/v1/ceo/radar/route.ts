import { apiV1Route } from "@/lib/tasks/api-v1";
import { vnToday } from "@/lib/calendar-time";
import { parseRadarPeriod } from "@/lib/ceo/radar-model";
import { assertCeoRadar, loadRadarView } from "@/lib/ceo/radar-server";

// GET /api/v1/ceo/radar?ky=2026|2026-q2|2026-03|2026-ytd (OGS-303; OGS-337: kỳ cùng dạng bộ chọn kỳ chung — Năm / Quý / Tháng / YTD,
// năm 2026 / 2027) — toàn bộ số của màn CEO Radar (Performance, khách theo Tier, biểu đồ theo tháng, 4 ô tóm tắt từ kịch bản Base, cài
// đặt). Thiếu / lạ → Năm của hôm nay.
// Chỉ CEO V6.3 (khoá ceo.radar); Admin, vai khác, bot → 403, kiểm trước khi đọc.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  return loadRadarView(session, parseRadarPeriod(params, vnToday()));
});
