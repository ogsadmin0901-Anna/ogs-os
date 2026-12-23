import { Suspense } from "react";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { PageBanner } from "@/components/os/os-ui";
import {
  PeopleCardSkeleton,
  PeopleChartCard,
  PeopleFunnelCard,
  PeopleKpiRow,
  PeopleKpiSkeleton,
  PeopleTasksCard,
  PeopleUpcomingCard,
} from "@/components/people-home/people-home-cards";
import { requireAuth } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { canOpenPeopleHomeFor } from "@/lib/hr/people-home";

// W35 Trang chủ People (OGS-198) — thay trang tạm. Chỉ vai V6.3 CEO / People + Admin; vai khác (kể cả CEO / HR cũ), bot → màn Không có
// quyền (forbidden()), kiểm ở máy chủ TRƯỚC khi đọc gì; API cùng luật: GET /api/v1/people-home. Đầu trang: ô Check IN / OUT (OGS-194).
// Hàng 1: 4 ô số · Hàng 2: 2 biểu đồ · Hàng 3: Phễu tuyển dụng, Sắp tới, Việc People. Mỗi phần tải riêng trong Suspense (khung xương
// riêng, lỗi phần nào chỉ phần đó báo + Thử lại). Đang tải cả trang: loading.tsx · lỗi cả trang: error.tsx. Không có lương.
export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await requireAuth();
  if (!(await canOpenPeopleHomeFor(session))) forbidden();
  const t = await getTranslations("components.peopleHome");
  const now = new Date();
  const today = vnToday(now);
  const props = { session, today, now };

  return (
    <div className="min-w-0 animate-fade-in space-y-[var(--os-block-gap)]">
      <PageBanner title={t("tieuDe")} />
      <AttendanceCard />
      <Suspense fallback={<PeopleKpiSkeleton />}>
        <PeopleKpiRow {...props} />
      </Suspense>
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2">
        <Suspense fallback={<PeopleCardSkeleton card="department" />}>
          <PeopleChartCard chart="department" {...props} />
        </Suspense>
        <Suspense fallback={<PeopleCardSkeleton card="contract" />}>
          <PeopleChartCard chart="contract" {...props} />
        </Suspense>
      </div>
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2 xl:grid-cols-3">
        <PeopleFunnelCard />
        <Suspense fallback={<PeopleCardSkeleton card="upcoming" />}>
          <PeopleUpcomingCard {...props} />
        </Suspense>
        <Suspense fallback={<PeopleCardSkeleton card="tasks" />}>
          <PeopleTasksCard session={session} today={today} />
        </Suspense>
      </div>
    </div>
  );
}
