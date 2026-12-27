import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { assertCeoRadar, saveRadarSettings } from "@/lib/ceo/radar-server";

// PUT /api/v1/ceo/radar/settings (OGS-303) — lưu cài đặt CEO Radar (1 dòng chung cả công ty).
//  Thân: { version, targets, profitMarginTarget, headcountBudgetPct, tierThresholds, insurance, roleMapping } — kiểm bằng zod → 400 nếu sai.
//  version = phiên bản lúc mở màn: đã có người lưu sau đó (nội dung khác) → 409 "Đã có người sửa, tải lại"; bấm Lưu 2 lần → không ghi thêm.
//  Ghi AuditLog. Chỉ CEO V6.3 (khoá ceo.radar); Admin, vai khác, bot → 403, kiểm trước khi đọc / ghi.
export const dynamic = "force-dynamic";

export const PUT = apiV1Route(async ({ session, request }) => {
  await assertCeoRadar(session);
  return saveRadarSettings(session, await readJsonBody(request));
});
