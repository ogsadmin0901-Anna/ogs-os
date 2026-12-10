import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

function Block({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-100 motion-reduce:animate-none", className)} />;
}

/** Khung chờ dashboard Khai thác KH: bộ lọc + 5 thẻ số + 4 biểu đồ. */
export function LeadReportSkeleton() {
  const t = useTranslations("components.crm.leadReport.skeleton");
  return (
    <div className="space-y-4" aria-busy aria-label={t("dangTai")}>
      <Block className="h-9 w-full max-w-[720px]" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <Block className="h-3 w-20" />
            <Block className="h-6 w-24" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <Block className="h-4 w-48" />
            <Block className="h-[260px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
