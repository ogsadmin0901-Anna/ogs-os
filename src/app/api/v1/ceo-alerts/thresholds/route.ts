import { ApiV1Error, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canUseCeoAlerts, getCeoAlertThresholdsFor, saveCeoAlertThresholdsFor } from "@/lib/ceo/ceo-alerts-server";

// /api/v1/ceo-alerts/thresholds (OGS-192) — ngưỡng cảnh báo của tab AI-Powered Management (1 dòng chung cả công ty).
//  GET → { value: { approvalWaitHours, invoiceOverdueDays, cirPercent, lateRatePercent }, isDefault, updatedAt, updatedByName }
//  PUT { approvalWaitHours, invoiceOverdueDays, cirPercent, lateRatePercent } — số nguyên dương (trễ hạn ≤ 100) → 400 nếu sai.
// Chỉ CEO (cùng cổng trang /ceo); vai khác, bot → 403, kiểm trước khi đọc / ghi.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => {
  if (!(await canUseCeoAlerts(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return getCeoAlertThresholdsFor(session);
});

export const PUT = apiV1Route(async ({ session, request }) => {
  if (!(await canUseCeoAlerts(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  return saveCeoAlertThresholdsFor(session, await readJsonBody(request));
});
