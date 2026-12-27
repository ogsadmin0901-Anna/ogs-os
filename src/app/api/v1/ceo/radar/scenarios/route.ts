import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { assertCeoRadar, listRadarScenarios, saveRadarScenario } from "@/lib/ceo/radar-server";

// /api/v1/ceo/radar/scenarios (OGS-303) — kịch bản mô phỏng của CEO Radar (BASE | CONSERVATIVE | GROWTH, mỗi năm 1 dòng / loại).
//  GET ?year=2027 → [{ id, year, kind, version, updatedAt, inputs }] (chưa có Base → tự tạo bằng số giả mặc định).
//  PUT { year, kind, inputs, version, clientRequestId } — inputs kiểm bằng zod → 400; phiên bản cũ → 409; cùng clientRequestId → trả bản đã
//  lưu (bấm 2 lần không ghi 2 lần). Ghi AuditLog. Chỉ CEO V6.3 (khoá ceo.radar); Admin, vai khác, bot → 403, kiểm trước khi đọc / ghi.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  return listRadarScenarios(session, request.nextUrl.searchParams.get("year"));
});

export const PUT = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  return saveRadarScenario(session, await readJsonBody(request));
});
