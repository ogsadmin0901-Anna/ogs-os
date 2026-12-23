import { Suspense } from "react";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { PageBanner } from "@/components/os/os-ui";
import { BrandNmvCard, CompanyNoticesCard, HomeCardSkeleton, MyCustomersCard, OnboardingCard, TodayTasksCard } from "@/components/home/home-cards";
import { requireAuth } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { canOpenHome } from "@/lib/home/manager-staff-home";

// W02 Trang chủ Commercial Manager / Staff (OGS-196). Chỉ Commercial Manager, Commercial Staff, CEO, Admin — vai khác (Finance,
// People…) / bot → màn Không có quyền (forbidden()), kiểm ở máy chủ TRƯỚC khi đọc gì; API cùng luật: GET /api/v1/home.
// Đầu trang: ô Check IN / OUT (OGS-194). Dưới: lưới 5 thẻ (thẻ thứ 5 "Mục tiêu NMV của Nhãn" — OGS-213) (1 cột ở điện thoại), mỗi thẻ tải riêng trong Suspense (khung xương riêng,
// thẻ lỗi chỉ thẻ đó báo lỗi + Thử lại). Đang tải cả trang: loading.tsx · lỗi cả trang: error.tsx.
export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await requireAuth();
  if (!(await canOpenHome(session))) forbidden();
  const t = await getTranslations("components.home");
  const now = new Date();
  const today = vnToday(now);

  return (
    <div className="min-w-0 animate-fade-in">
      <PageBanner title={t("tieuDe")} />
      <AttendanceCard />
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2">
        <Suspense fallback={<HomeCardSkeleton card="tasks" />}>
          <TodayTasksCard session={session} today={today} now={now} />
        </Suspense>
        <Suspense fallback={<HomeCardSkeleton card="customers" />}>
          <MyCustomersCard session={session} />
        </Suspense>
        <Suspense fallback={<HomeCardSkeleton card="notices" />}>
          <CompanyNoticesCard userId={session.user.id} />
        </Suspense>
        <Suspense fallback={<HomeCardSkeleton card="onboarding" />}>
          <OnboardingCard userId={session.user.id} />
        </Suspense>
        <Suspense fallback={<HomeCardSkeleton card="brandNmv" />}>
          <BrandNmvCard session={session} now={now} />
        </Suspense>
      </div>
    </div>
  );
}
