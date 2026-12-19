"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { formatDate } from "@/lib/format-date";
import { isAbsoluteUrl } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { markAsRead, markAllAsRead, deleteNotification, deleteReadNotifications } from "@/actions/notifications";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { NotificationGroupFilter, type NotificationGroupChoice } from "@/components/notifications/notification-group-filter";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  context: string | null;
  link: string | null;
  read: boolean;
  createdAt: Date;
}

const TYPE_ICON: Record<string, string> = {
  bug_assigned: "bg-blue-100 text-blue-600",
  bug_status: "bg-amber-100 text-amber-600",
  bug_comment: "bg-violet-100 text-violet-600",
  testcase_round: "bg-green-100 text-green-600",
  testcase_comment: "bg-violet-100 text-violet-600",
  goal_comment: "bg-violet-100 text-violet-600",
  goal_update: "bg-emerald-100 text-emerald-700",
  goal_meeting_scheduled: "bg-blue-100 text-blue-600",
  goal_action_assigned: "bg-amber-100 text-amber-700",
  calendar_block: "bg-sky-100 text-sky-700",
  admin_message: "bg-red-100 text-red-600",
  mention: "bg-blue-100 text-blue-600",
};

export function NotificationList({ notifications, group }: { notifications: Notification[]; group: NotificationGroupChoice }) {
  const locale = useAppLocale();
  const t = useTranslations("components.notifications.notificationList");
  const router = useRouter();
  const [switching, startSwitch] = useTransition();

  // Đổi nhóm lọc (OGS-180): ghi lên URL (?type=…) để trang tải lại danh sách ở máy chủ; "Tất cả" = bỏ tham số.
  function handleGroup(next: NotificationGroupChoice) {
    if (next === group) return;
    startSwitch(() => router.replace(next === "all" ? "/notifications" : `/notifications?type=${next}`, { scroll: false }));
  }
  const hasUnread = notifications.some((n) => !n.read);
  const hasRead = notifications.some((n) => n.read);

  async function run(task: () => Promise<unknown>) {
    try {
      await task();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocThongBao")));
    }
  }

  async function handleMarkAll() {
    try {
      await markAllAsRead();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDanhDauDuocThu")));
    }
  }

  // Bấm: chuyển Đã đọc rồi mở trang gốc (OGS-62) — đánh dấu lỗi vẫn mở trang.
  async function handleClick(notif: Notification) {
    if (!notif.read) {
      await markAsRead(notif.id).catch((err: unknown) => console.error("[notifications] mark read failed:", err));
    }
    if (notif.link) {
      if (isAbsoluteUrl(notif.link)) {
        window.open(notif.link, "_blank", "noopener,noreferrer");
        router.refresh();
      } else {
        router.push(notif.link);
      }
    } else {
      router.refresh();
    }
  }

  return (
    <div className="space-y-4" aria-busy={switching || undefined}>
      <NotificationGroupFilter value={group} onChange={handleGroup} disabled={switching} />
      {(hasUnread || hasRead) && (
        <div className="flex justify-end gap-2">
          {hasRead && (
            <Button
              variant="outline"
              onClick={() => void run(deleteReadNotifications)}
              className="h-8 border-slate-200 text-[12px] font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
            >
              {t("xoaDaDoc")}
            </Button>
          )}
          {hasUnread && (
          <Button
            variant="outline"
            onClick={handleMarkAll}
            className="h-8 border-slate-200 text-[12px] font-medium text-slate-600 hover:bg-slate-50"
          >
            {t("danhDauDaDoc")}
          </Button>
          )}
        </div>
      )}

      {notifications.length === 0 ? (
        <div className="rounded-xl border border-slate-200/60 bg-white shadow-sm">
          <div className="flex flex-col items-center justify-center py-12">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mb-3 text-slate-300" strokeLinecap="round">
              <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
            </svg>
            {group === "all" ? (
              <>
                <p className="text-[14px] font-medium text-slate-500">{t("chuaCoThongBao")}</p>
                <p className="mt-1 text-[12px] text-slate-500">{t("banDaXemHetThong")}</p>
              </>
            ) : (
              <p className="text-[14px] font-medium text-slate-500">{t("khongCoThongBao")}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-sm">
          {notifications.map((notif, i) => (
            <div key={notif.id} className={`group relative ${!notif.read ? "bg-blue-50/30" : ""} ${i > 0 ? "border-t border-slate-100" : ""}`} data-notification={notif.id}>
            <button
              onClick={() => handleClick(notif)}
              className="flex w-full gap-3 py-4 pl-5 pr-12 text-left transition-colors hover:bg-slate-50"
            >
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${TYPE_ICON[notif.type] ?? "bg-slate-100 text-slate-500"}`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] leading-snug ${!notif.read ? "font-semibold text-slate-900" : "text-slate-700"}`}>
                  {notif.title}
                </p>
                <p className="mt-0.5 text-[12px] text-slate-500">{notif.message}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {notif.context ? <span data-notification-context>{notif.context} · </span> : null}
                  {formatDate(notif.createdAt, locale)}
                </p>
              </div>
              {!notif.read && (
                <div className="mt-2 h-2 w-2 shrink-0 rounded-full bg-blue-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void run(() => deleteNotification(notif.id))}
              aria-label={t("xoaThongBao", { title: notif.title })}
              title={t("xoa")}
              className="absolute right-3 top-3.5 flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-opacity hover:bg-rose-50 hover:text-rose-600 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 sm:opacity-0 sm:group-hover:opacity-100"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
