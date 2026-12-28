import type { AuthSession } from "@/lib/require-auth";
import { ceoPeriodParam, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { canUseCeoRadar, loadPlanView } from "@/lib/ceo/radar-server";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { PlanScreen } from "@/components/ceo/radar/plan-screen";

// Tab 1 «Mục tiêu kinh doanh» của CEO Command Center (OGS-338). Server component: trang /ceo đã chặn người không phải CEO V6.3; ở đây kiểm
// lại quyền CEO Radar TRƯỚC khi nạp số — không có quyền → màn "Không có quyền". Kỳ = bộ chọn kỳ chung. Đang tải: khung chờ trong Suspense
// (CeoRadarSkeleton) · Lỗi nặng: ceo/error.tsx · Lỗi đọc Finance của khối D / E: báo trong khối (loadPlanView trả null cho khối đó).

export async function CeoPlanTab({ session, period }: { session: AuthSession; period: CeoPeriod }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const view = await loadPlanView(session, period);
  // key theo kỳ: đổi kỳ ở bộ chọn chung → màn dựng lại với số mới (không giữ số / bản nháp kỳ cũ trong state).
  return <PlanScreen key={ceoPeriodParam(period)} initial={view} userId={session.user.id} />;
}
