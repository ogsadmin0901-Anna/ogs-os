"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { NOTIFICATION_GROUPS, type NotificationGroup } from "@/lib/notifications/notification-model";

/** Bộ lọc của chuông / trang /notifications: "all" = mọi nhóm. */
export type NotificationGroupChoice = NotificationGroup | "all";

const CHOICES: readonly NotificationGroupChoice[] = ["all", ...NOTIFICATION_GROUPS];

/** Hàng nút lọc theo nhóm (OGS-180): Tất cả, Duyệt, Giao việc, Nhắc hạn, Chat, Hệ thống — 1 hàng, chỉ vuốt ngang (OGS-227). */
export function NotificationGroupFilter({
  value,
  onChange,
  disabled,
  compact,
}: {
  value: NotificationGroupChoice;
  onChange: (next: NotificationGroupChoice) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("components.notifications.notificationGroupFilter");
  return (
    <ScrollTabsNav as="div" role="group" ariaLabel={t("locTheoNhom")} activeKey={value} className={cn("flex gap-1.5", compact && "border-b border-slate-100 px-4 py-2")}>
      {CHOICES.map((choice) => {
        const active = choice === value;
        return (
          <button
            key={choice}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(choice)}
            data-notification-group={choice}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-lg border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60",
              compact ? "px-2.5 py-0.5 text-[11px]" : "px-3 py-1 text-[12px]",
              active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            {t(`nhom.${choice}`)}
          </button>
        );
      })}
    </ScrollTabsNav>
  );
}
