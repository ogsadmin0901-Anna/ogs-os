import type { AuthSession } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { parseRadarPeriod } from "@/lib/ceo/radar-model";
import { canUseCeoRadar, loadRadarView } from "@/lib/ceo/radar-server";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { RadarScreen } from "@/components/ceo/radar/radar-view";

// Tab "Mục tiêu kinh doanh" của Tổng quan CEO = màn CEO Radar (OGS-303, thay 4 thẻ năm của OGS-188). Server component: kiểm quyền CEO
// Radar (CHỈ CEO V6.3 có khoá ceo.radar — Admin cũng bị chặn) TRƯỚC khi nạp số; không có quyền → màn "Không có quyền" (thanh tab vẫn còn
// để sang tab khác). Kỳ lấy từ URL (?mode=&year=&quarter=&month=), mặc định 2026–2027. Đang tải: CeoRadarSkeleton trong Suspense ·
// Lỗi: ceo/error.tsx.

type RawParams = Record<string, string | string[] | undefined>;

export async function CeoRadarTab({ session, params }: { session: AuthSession; params: RawParams }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const view = await loadRadarView(session, parseRadarPeriod(params, vnToday()));
  return <RadarScreen initial={view} />;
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
