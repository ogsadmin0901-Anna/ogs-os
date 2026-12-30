import { getLocale, getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import { pickLocale } from "@/i18n/locale";
import type { Translate } from "@/i18n/translate";
import { ceoPeriodParam, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { canUseCeoRadar, loadRadarDashboard } from "@/lib/ceo/radar-server";
import { loadCeoAlertsView, type CeoAlertCardView } from "@/lib/ceo/ceo-alerts-server";
import { buildRadarTodo } from "@/lib/ceo/radar-todo-model";
import { loadCeoApprovals } from "@/lib/ceo/ceo-ops-server";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { RadarBodySkeleton, RadarScreen } from "@/components/ceo/radar/radar-view";

// Tab 2 "CEO Radar" của CEO Command Center (OGS-303; OGS-339: màn chỉ xem; OGS-363: giao diện theo mockup — banner, 4 thẻ số, 2 hàng thẻ,
// ô dẫn Tab 1, khối OS giữ; phần đầu chung ở page.tsx — OGS-380). Server component:
// trang /ceo đã chặn người không phải CEO V6.3; ở đây kiểm lại quyền CEO Radar TRƯỚC khi nạp số (phòng khi tab được gắn ở chỗ khác) —
// không có quyền → màn "Không có quyền". Kỳ = bộ chọn kỳ chung trên đầu trang (Năm / Quý / Tháng / YTD). Đang tải: CeoRadarSkeleton trong
// Suspense · Lỗi nặng: ceo/error.tsx · Lỗi đọc Finance 1 khối / không tính được cảnh báo: báo trong khối đó, tab vẫn hiện.
// «Việc cần CEO xử lý» = danh sách «Chờ tôi duyệt» (loadCeoApprovals — OGS-380: hộp Chờ CEO duyệt đã bỏ, chỉ tab này còn đọc để giữ số đếm)
// + cảnh báo chưa xem của tab Quản trị bằng AI.

async function loadAlertsSoft(session: AuthSession): Promise<CeoAlertCardView[] | null> {
  try {
    const [tr, locale] = await Promise.all([getTranslations("components.ceo.aiAlerts"), getLocale()]);
    const t: Translate = (key, values) => (tr as unknown as Translate)(key, values);
    return (await loadCeoAlertsView(session, new Date(), { t, locale: pickLocale(locale, null) })).cards;
  } catch (err) {
    console.error("[ceo-radar] không tính được cảnh báo CEO", err);
    return null;
  }
}

export async function CeoRadarTab({ session, period }: { session: AuthSession; period: CeoPeriod }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const [dashboard, alerts, approvals] = await Promise.all([loadRadarDashboard(session, period), loadAlertsSoft(session), loadCeoApprovals(session)]);
  const todo = buildRadarTodo({ approvals, alerts });
  // key theo kỳ: đổi kỳ ở bộ chọn chung → màn Radar dựng lại với số mới (không giữ số kỳ cũ trong state).
  return <RadarScreen key={ceoPeriodParam(period)} initial={dashboard} todo={todo} userId={session.user.id} />;
}

/** Đang tải tab (Suspense): khung chờ nền sáng theo bố cục mới (banner → 4 thẻ số → 2 hàng thẻ → ô dẫn Tab 1), không có số. Đầu trang (.hero) đã
 *  vẽ ngoài Suspense (page.tsx). */
export function CeoRadarSkeleton({ label }: { label: string }) {
  return <RadarBodySkeleton label={label} />;
}
