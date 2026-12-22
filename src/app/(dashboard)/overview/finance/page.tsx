import { Suspense } from "react";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AttendanceCard } from "@/components/attendance/attendance-card";
import { PageBanner } from "@/components/os/os-ui";
import {
  AttentionInvoicesCard,
  BankStat,
  CardSkeleton,
  DueTasksCard,
  FinanceQuickActions,
  OpenTasksStat,
  PayableStat,
  ReceivableStat,
  RecurringCard,
  StatSkeleton,
} from "@/components/finance-home/finance-home-cards";
import { requireAuth } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { canOpenFinanceHomeFor, financeHomeAsOf } from "@/lib/finance/finance-home";

// W34 Trang chủ Finance (OGS-197) — thay trang tạm của OGS-166. Chỉ vai ceo, v63_ceo, v63_fin, accountant hoặc Admin (còn quyền Xem
// Finance); vai khác (kể cả HR cũ có finance.view) / bot → màn Không có quyền (forbidden()), kiểm ở máy chủ TRƯỚC khi đọc gì. API cùng
// luật + cùng hàm đọc: GET /api/v1/finance-home. Trên cùng: 3 nút nhanh; ô Check IN / OUT (OGS-194); 4 ô số; 3 thẻ danh sách. Mỗi ô / thẻ
// tải riêng trong Suspense (khung xám riêng, lỗi chỉ phần đó báo + Thử lại). Đang tải cả trang: loading.tsx · lỗi cả trang: error.tsx.
export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await requireAuth();
  if (!(await canOpenFinanceHomeFor(session))) forbidden();
  const t = await getTranslations("components.financeHome");
  const now = new Date();
  const today = vnToday(now);
  const asOf = financeHomeAsOf(now);

  return (
    <div className="min-w-0 animate-fade-in">
      <PageBanner title={t("tieuDe")} />
      <FinanceQuickActions />
      <AttendanceCard />
      <div className="mb-[var(--os-block-gap)] grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        <Suspense fallback={<StatSkeleton stat="receivable" />}>
          <ReceivableStat asOf={asOf} />
        </Suspense>
        <Suspense fallback={<StatSkeleton stat="payable" />}>
          <PayableStat asOf={asOf} />
        </Suspense>
        <Suspense fallback={<StatSkeleton stat="bank" />}>
          <BankStat asOf={asOf} />
        </Suspense>
        <Suspense fallback={<StatSkeleton stat="openTasks" />}>
          <OpenTasksStat session={session} />
        </Suspense>
      </div>
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2 xl:grid-cols-3">
        <Suspense fallback={<CardSkeleton card="dueTasks" />}>
          <DueTasksCard session={session} today={today} />
        </Suspense>
        <Suspense fallback={<CardSkeleton card="attention" />}>
          <AttentionInvoicesCard asOf={asOf} today={today} />
        </Suspense>
        <Suspense fallback={<CardSkeleton card="recurring" />}>
          <RecurringCard session={session} today={today} />
        </Suspense>
      </div>
    </div>
  );
}
