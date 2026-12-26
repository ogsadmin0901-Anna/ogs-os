import { getTranslations } from "next-intl/server";
import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { getStoredLocale } from "@/i18n/request";
import type { Translate } from "@/i18n/translate";
import { canUseCeoAlerts, loadCeoAlertsView } from "@/lib/ceo/ceo-alerts-server";

// GET /api/v1/ceo-alerts (OGS-192) — cảnh báo của tab AI-Powered Management, Tổng quan CEO: thẻ cảnh báo (nhóm, mức, đã xem, tiêu đề,
// mô tả có số, dòng "AI đề xuất" theo câu mẫu, link bản ghi gốc, nội dung điền sẵn cho Tạo việc), nguồn từng nhóm (Commerce = chưa có
// nguồn), ngưỡng. Chỉ người có "Xem CEO Overview" / "Xem Tổng quan CEO"; vai khác, bot → 403 { error: "forbidden" }, kiểm TRƯỚC khi đọc
// gì. Số tiền chỉ có khi người gọi có finance.view. Chỉ đọc — không tạo việc, không gửi thông báo.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => {
  if (!(await canUseCeoAlerts(session))) throw new ApiV1Error(403, FORBIDDEN_BODY.error);
  // OGS-288: giao diện web khoá VI, còn API app di động giữ ngôn ngữ đã lưu của người gọi như trước (Q3-B: để nguyên).
  const locale = await getStoredLocale();
  const tr = await getTranslations({ locale, namespace: "components.ceo.aiAlerts" });
  const t: Translate = (key, values) => (tr as unknown as Translate)(key, values);
  return loadCeoAlertsView(session, new Date(), { t, locale });
});
