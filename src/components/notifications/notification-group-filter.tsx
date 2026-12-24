"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { NOTIFICATION_GROUPS, UNREAD_FILTER, type NotificationGroup, type NotificationPageFilter } from "@/lib/notifications/notification-model";

/** Bộ lọc của chuông / trang /notifications: "all" = mọi nhóm. */
export type NotificationGroupChoice = NotificationGroup | "all";

/**
 * Hàng nút lọc theo nhóm (OGS-180): Tất cả, Phê duyệt, Giao việc, Nhắc hạn, Chat, Hệ thống — 1 hàng, chỉ vuốt ngang (OGS-227).
 * Có `unreadCount` (chỉ trang /notifications, OGS-254) → thêm chip "Chưa đọc · n" ngay sau "Tất cả"; chuông không truyền nên không có.
 */
export function NotificationGroupFilter({
  value,
  onChange,
  disabled,
  compact,
  unreadCount,
  className,
}: {
  value: NotificationPageFilter;
  onChange: (next: NotificationPageFilter) => void;
  disabled?: boolean;
  compact?: boolean;
  unreadCount?: number;
  className?: string;
}) {
  const t = useTranslations("components.notifications.notificationGroupFilter");
  const choices: NotificationPageFilter[] =
    unreadCount == null ? ["all", ...NOTIFICATION_GROUPS] : ["all", UNREAD_FILTER, ...NOTIFICATION_GROUPS];
  return (
    <ScrollTabsNav
      as="div"
      role="group"
      ariaLabel={t("locTheoNhom")}
      activeKey={value}
      className={cn("flex gap-1.5", compact && "border-b border-slate-100 px-4 py-2", className)}
    >
      {choices.map((choice) => {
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
            {choice === UNREAD_FILTER ? t("chuaDocDem", { count: unreadCount ?? 0 }) : t(`nhom.${choice}`)}
          </button>
        );
      })}
    </ScrollTabsNav>
  );
}
