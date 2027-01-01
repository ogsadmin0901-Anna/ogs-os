import { Suspense } from "react";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import {
  PeopleCardSkeleton,
  PeopleChartCard,
  PeopleFunnelCard,
  PeopleTasksCard,
  PeopleUpcomingCard,
} from "@/components/people-home/people-home-cards";
import { PeoplePayrollCard, PeopleStudioSection, PeopleStudioSkeleton } from "@/components/people-home/people-studio-cards";
import type { AuthSession } from "@/lib/require-auth";
import type { SearchParamsRecord } from "@/lib/hr/people-home";
import { vnToday } from "@/lib/calendar-time";

// Nội dung Trang chủ People (W35 — OGS-198), dùng chung cho /overview/people và tab Tổng quan của khung People (/hr/overview — OGS-416).
// Người gọi PHẢI kiểm canOpenPeopleHomeFor trước (thiếu quyền → forbidden()).
// OGS-417 (People Studio V1 · Tab 1): trên cùng là phần mới — thanh lọc Tháng / Phòng ban / Trạng thái, 5 ô KPI, biểu đồ, cảnh báo, rồi
// khối Chi phí nhân sự (chỉ người có quyền lương — khối tự kiểm ở máy chủ). Các khối cũ giữ lại bên dưới (G5): Check IN / OUT, biểu đồ
// loại hợp đồng, Phễu tuyển dụng, Sắp tới, Việc People. Mỗi phần tải riêng trong Suspense (lỗi phần nào chỉ phần đó báo + Thử lại).
export function PeopleHomeBody({ session, searchParams = {} }: { session: AuthSession; searchParams?: SearchParamsRecord }) {
  const now = new Date();
  const today = vnToday(now);
  const props = { session, today, now };
  const studio = { session, params: searchParams, today };
  return (
    <div className="min-w-0 animate-fade-in space-y-[var(--os-block-gap)]">
      <Suspense fallback={<PeopleStudioSkeleton />}>
        <PeopleStudioSection {...studio} />
      </Suspense>
      <Suspense fallback={null}>
        <PeoplePayrollCard {...studio} />
      </Suspense>
      <AttendanceCard />
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2">
        <Suspense fallback={<PeopleCardSkeleton card="contract" />}>
          <PeopleChartCard chart="contract" {...props} />
        </Suspense>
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
