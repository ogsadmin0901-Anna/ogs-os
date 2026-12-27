"use client";

import { CalendarClock } from "lucide-react";
import { useTranslations } from "next-intl";
import { rolloverBadgeCount } from "@/lib/work-rollover-model";
import { cn } from "@/lib/utils";

// OGS-312 — nhãn "dời N lần": số lần hệ thống tự dời Ngày làm của việc chưa xong (lib/work-rollover-model.ts). Chỉ hiện khi N ≥ 1.
// Dùng ở dòng việc dùng chung (task-list-row.tsx), dòng việc máy tính của Việc của tôi và chi tiết việc / việc con.

export function RolloverBadge({ count, className }: { count: number | null | undefined; className?: string }) {
  const t = useTranslations("components.taskRow");
  const n = rolloverBadgeCount(count);
  if (n === null) return null;
  return (
    <span
      title={t("doiNLanGoiY", { count: n })}
      className={cn("inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-medium text-amber-700", className)}
      data-rollover-badge={n}
    >
      <CalendarClock size={11} aria-hidden />
      {t("doiNLan", { count: n })}
    </span>
  );
}
