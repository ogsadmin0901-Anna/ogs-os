import { getLocale, getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import { pickLocale } from "@/i18n/locale";
import type { Translate } from "@/i18n/translate";
import { ceoPeriodParam, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { canUseCeoRadar, loadRadarDashboard } from "@/lib/ceo/radar-server";
import { loadCeoAlertsView, type CeoAlertCardView } from "@/lib/ceo/ceo-alerts-server";
import { buildRadarTodo } from "@/lib/ceo/radar-todo-model";
import type { CeoApprovalsData } from "@/components/ceo/ceo-approvals-box";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { RadarScreen } from "@/components/ceo/radar/radar-view";

// Tab 2 "CEO Radar" của CEO Command Center (OGS-303; OGS-339: màn chỉ xem — thẻ KPI, 3 biểu đồ, «Việc cần CEO xử lý»). Server component:
// trang /ceo đã chặn người không phải CEO V6.3; ở đây kiểm lại quyền CEO Radar TRƯỚC khi nạp số (phòng khi tab được gắn ở chỗ khác) —
// không có quyền → màn "Không có quyền". Kỳ = bộ chọn kỳ chung trên đầu trang (Năm / Quý / Tháng / YTD). Đang tải: CeoRadarSkeleton trong
// Suspense · Lỗi nặng: ceo/error.tsx · Lỗi đọc Finance 1 khối / không tính được cảnh báo: báo trong khối đó, tab vẫn hiện.
// «Việc cần CEO xử lý» = hộp Chờ CEO duyệt (trang /ceo đã nạp — truyền xuống, không đọc lần 2) + cảnh báo chưa xem của tab Quản trị bằng AI.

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

export async function CeoRadarTab({ session, period, approvals }: { session: AuthSession; period: CeoPeriod; approvals: CeoApprovalsData }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const [dashboard, alerts] = await Promise.all([loadRadarDashboard(session, period), loadAlertsSoft(session)]);
  const todo = buildRadarTodo({ approvals, alerts });
  // key theo kỳ: đổi kỳ ở bộ chọn chung → màn Radar dựng lại với số mới (không giữ số kỳ cũ trong state).
  return <RadarScreen key={ceoPeriodParam(period)} initial={dashboard} todo={todo} userId={session.user.id} />;
}

/** Đang tải tab (Suspense): khung màn Radar, không có số. */
export function CeoRadarSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-4 rounded-2xl bg-[#16231a] p-4 sm:p-6">
      <span className="sr-only">{label}</span>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3 w-40 animate-pulse rounded bg-[#2a3d2e]" />
          <div className="h-8 w-48 animate-pulse rounded bg-[#2a3d2e]" />
        </div>
        <div className="h-20 w-20 animate-pulse rounded-full bg-[#2a3d2e]" />
      </div>
      <div className="h-24 animate-pulse rounded-xl bg-[#1f3024]" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="h-72 animate-pulse rounded-xl bg-[#1f3024] lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-xl bg-[#1f3024]" />
      </div>
    </div>
  );
}
