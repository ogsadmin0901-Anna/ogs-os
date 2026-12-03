import { useId, type ReactNode } from "react";
import { reportTimeLabel, ROLE_PROFILE_STALE_HOURS, type RoleInstanceView } from "@/lib/agent-training/role-view";
import { cn } from "@/lib/utils";

// Mảnh giao diện dùng chung của "Hồ sơ vai": khung mục phẳng (tiêu đề + nội dung), dòng "báo lúc …" / "Lâu chưa báo" / "Chưa chạy lần nào".

export function RoleSection({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn("rounded-xl border border-slate-200 bg-white", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2.5">
        <h2 id={headingId} className="text-[13px] font-semibold text-slate-800">
          {title}
        </h2>
        {action && <div className="text-[12px] text-slate-500">{action}</div>}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export function StaleBadge() {
  return (
    <span
      className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-px text-[11px] font-semibold text-amber-800"
      title={`Quá ${ROLE_PROFILE_STALE_HOURS} giờ agent chưa báo lại — có thể đang tắt`}
    >
      Lâu chưa báo
    </span>
  );
}

/** "● báo lúc 14:05 10/11/2026" (+ "Lâu chưa báo" khi quá hạn) hoặc "Chưa chạy lần nào". */
export function ReportStatus({ instance, className }: { instance: RoleInstanceView | null; className?: string }) {
  if (!instance) return <span className={cn("text-[12px] text-slate-500", className)}>Chưa chạy lần nào</span>;
  const stale = instance.freshness === "stale";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500", className)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", stale ? "bg-amber-500" : "bg-emerald-500")} />
      <span className="tabular-nums">báo lúc {reportTimeLabel(instance.reportedAt)}</span>
      {stale && <StaleBadge />}
    </span>
  );
}
