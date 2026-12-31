import { Suspense } from "react";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import {
  PeopleCardSkeleton,
  PeopleChartCard,
  PeopleFunnelCard,
  PeopleKpiRow,
  PeopleKpiSkeleton,
  PeopleTasksCard,
  PeopleUpcomingCard,
} from "@/components/people-home/people-home-cards";
import type { AuthSession } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";

// Nội dung Trang chủ People (W35 — OGS-198), dùng chung cho /overview/people và tab Tổng quan của khung People (/hr/overview — OGS-416).
// Người gọi PHẢI kiểm canOpenPeopleHomeFor trước (thiếu quyền → forbidden()). Đầu trang: ô Check IN / OUT (OGS-194).
// Hàng 1: 4 ô số · Hàng 2: 2 biểu đồ · Hàng 3: Phễu tuyển dụng, Sắp tới, Việc People. Mỗi phần tải riêng trong Suspense (khung xương
// riêng, lỗi phần nào chỉ phần đó báo + Thử lại). Không có lương.
export function PeopleHomeBody({ session }: { session: AuthSession }) {
  const now = new Date();
  const today = vnToday(now);
  const props = { session, today, now };
  return (
    <div className="min-w-0 animate-fade-in space-y-[var(--os-block-gap)]">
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
