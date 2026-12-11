import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Khung chờ của trang Dashboard CRM (lần tải đầu). Đổi bộ lọc thì KHÔNG dùng khung này — nội dung cũ mờ đi tới khi có dữ liệu mới.

function Block({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-100 motion-reduce:animate-none", className)} />;
}

/** Tab Công việc: 2 khung biểu đồ. */
export function WorkReportsSkeleton() {
  const t = useTranslations("components.sales.reports.reportSkeleton");
  return (
    <div className="space-y-4" aria-busy aria-label={t("dangTaiBaoCaoCong")}>
      <Block className="h-[260px] rounded-xl" />
      <Block className="h-[260px] rounded-xl" />
    </div>
  );
}

/** Cả trang (loading.tsx): tiêu đề + tab + nội dung. */
export function ReportsPageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Block className="h-5 w-24" />
        <Block className="h-3.5 w-72 max-w-full" />
      </div>
      <div className="flex gap-5 border-b border-slate-200 pb-2">
        <Block className="h-5 w-24" />
        <Block className="h-5 w-20" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Block key={i} className="h-[88px] rounded-xl" />
        ))}
      </div>
      <Block className="h-[300px] rounded-xl" />
    </div>
  );
}
