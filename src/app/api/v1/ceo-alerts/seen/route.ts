import { ApiV1Error, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { canUseCeoAlerts, markCeoAlertSeenFor } from "@/lib/ceo/ceo-alerts-server";

// POST /api/v1/ceo-alerts/seen { key } (OGS-192) — "Đã xem" 1 thẻ cảnh báo: ghi người xem, lúc xem, mức lúc xem cho từng bản ghi gốc
// trong thẻ (mức tính lại ở máy chủ). Không phải CEO → 403 (kiểm trước khi đọc); khoá sai → 400; thẻ không còn → 404. Không gửi thông báo.
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ session, request }) => {
  if (!(await canUseCeoAlerts(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  const body = await readJsonBody(request);
  return markCeoAlertSeenFor(session, body.key, new Date());
});
