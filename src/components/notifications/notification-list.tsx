"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { formatDate } from "@/lib/format-date";
import { isAbsoluteUrl } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { markAsRead, markAllAsRead, deleteNotification } from "@/actions/notifications";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { NotificationGroupFilter } from "@/components/notifications/notification-group-filter";
import { groupNotificationsByDay, type NotificationPageFilter } from "@/lib/notifications/notification-model";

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

export function NotificationList({
  notifications,
  filter,
  unreadCount,
}: {
  notifications: Notification[];
  filter: NotificationPageFilter;
  /** Tổng chưa đọc thật của mọi nhóm (số ở chip "Chưa đọc"). */
  unreadCount: number;
}) {
  const locale = useAppLocale();
  const t = useTranslations("components.notifications.notificationList");
  const router = useRouter();
  const [switching, startSwitch] = useTransition();

  // Đổi bộ lọc (OGS-180, OGS-254): ghi lên URL (?type=…) để trang tải lại danh sách ở máy chủ; "Tất cả" = bỏ tham số.
  function handleFilter(next: NotificationPageFilter) {
    if (next === filter) return;
    startSwitch(() => router.replace(next === "all" ? "/notifications" : `/notifications?type=${next}`, { scroll: false }));
  }
  // Ẩn "Đánh dấu đã đọc tất cả" khi không còn thông báo chưa đọc (nút đánh dấu mọi nhóm → xét tổng chưa đọc).
  const hasUnread = unreadCount > 0;
  const sections = groupNotificationsByDay(notifications);
  const dayTitle = (section: (typeof sections)[number]) =>
    section.kind === "today" ? t("homNay") : section.kind === "yesterday" ? t("homQua") : section.date;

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
      {/* Mockup V6.3 (OGS-254): chip căn trái + "Đánh dấu đã đọc tất cả" sát phải trên CÙNG 1 hàng. Điện thoại: chip vuốt ngang, nút
          xuống dòng nằm bên phải. Trang không còn "Xoá đã đọc" (chuông vẫn giữ). */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3" data-notification-toolbar>
        <NotificationGroupFilter
          value={filter}
          onChange={handleFilter}
          disabled={switching}
          unreadCount={unreadCount}
          className="md:flex-1"
        />
        {hasUnread && (
          <Button
            variant="outline"
            onClick={handleMarkAll}
            className="h-8 shrink-0 self-end border-slate-200 text-[12px] font-medium text-slate-600 hover:bg-slate-50 md:self-auto"
          >
            {t("danhDauDaDoc")}
          </Button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-xl border border-slate-200/60 bg-white shadow-sm">
          <div className="flex flex-col items-center justify-center py-12">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mb-3 text-slate-300" strokeLinecap="round">
              <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
            </svg>
            {filter === "all" ? (
              <>
                <p className="text-[14px] font-medium text-slate-500">{t("chuaCoThongBao")}</p>
                <p className="mt-1 text-[12px] text-slate-500">{t("banDaXemHetThong")}</p>
              </>
            ) : (
              <p className="text-[14px] font-medium text-slate-500">{filter === "unread" ? t("khongConChuaDoc") : t("khongCoThongBao")}</p>
            )}
          </div>
        </div>
      ) : (
        // Chia theo ngày giờ VN (OGS-254): HÔM NAY, HÔM QUA, rồi dd/mm/yyyy — tiêu đề nhóm chữ hoa nhỏ.
        <div className="space-y-5">
          {sections.map((section) => (
            <section key={section.key} data-notification-day={section.kind}>
              <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{dayTitle(section)}</h2>
              <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-sm">
                {section.items.map((notif, i) => (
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
                      <p className={`text-[13px] leading-snug break-words ${!notif.read ? "font-semibold text-slate-900" : "text-slate-700"}`}>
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
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
