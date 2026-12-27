import type { AuthSession } from "@/lib/require-auth";
import { ceoPeriodParam, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { canUseCeoRadar, loadRadarView } from "@/lib/ceo/radar-server";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { RadarScreen } from "@/components/ceo/radar/radar-view";

// Tab "CEO Radar" của CEO Command Center (OGS-303; OGS-337 tách khỏi tab Mục tiêu kinh doanh). Server component: trang /ceo đã chặn
// người không phải CEO V6.3; ở đây kiểm lại quyền CEO Radar TRƯỚC khi nạp số (phòng khi tab được gắn ở chỗ khác) — không có quyền → màn
// "Không có quyền". Kỳ = bộ chọn kỳ chung trên đầu trang (Năm / Quý / Tháng / YTD). Đang tải: CeoRadarSkeleton trong Suspense · Lỗi:
// ceo/error.tsx.

export async function CeoRadarTab({ session, period }: { session: AuthSession; period: CeoPeriod }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const view = await loadRadarView(session, period);
  // key theo kỳ: đổi kỳ ở bộ chọn chung → màn Radar dựng lại với số mới (không giữ số kỳ cũ trong state).
  return <RadarScreen key={ceoPeriodParam(period)} initial={view} />;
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
