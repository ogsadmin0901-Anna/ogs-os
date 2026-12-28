"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { isAbsoluteUrl } from "@/lib/utils";
import { markAsRead, markAllAsRead, getNotifications, deleteNotification, deleteReadNotifications } from "@/actions/notifications";
import { actionErrorMessage } from "@/lib/action-error";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import type { RealtimeEvent } from "@/lib/realtime-events";
import { DesktopNotifyQuickToggle } from "@/components/notifications/desktop-notify-quick-toggle";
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

export function NotificationBell() {
  const locale = useAppLocale();
  const t = useTranslations("components.notifications.notificationBell");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  // Bộ lọc nhóm (OGS-180) — giữ khi đóng / mở lại chuông.
  const [group, setGroup] = useState<NotificationGroupChoice>("all");
  const groupRef = useRef(group);
  const ref = useRef<HTMLDivElement>(null);

  // Unread count + new-notification signal from the shared realtime stream
  // (one connection per browser — never open a dedicated EventSource here).
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    groupRef.current = group;
  }, [group]);
  const onRealtime = useCallback((event: RealtimeEvent) => {
    if (event.type === "notification_count") setCount(event.count);
    if (event.type === "notification_new" && openRef.current) {
      // Dropdown is open → show the new item right away.
      getNotifications(groupRef.current)
        .then(setNotifications)
        .catch((err) => console.error("[notifications] refresh failed:", err));
    }
  }, []);
  useRealtimeEvents(onRealtime);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  async function load(next: NotificationGroupChoice) {
    setLoading(true);
    try {
      const data = await getNotifications(next);
      // Lượt tải cũ về sau lượt mới (bấm đổi nhóm nhanh) → bỏ.
      if (groupRef.current === next) setNotifications(data);
    } catch { /* ignore */ }
    setLoading(false);
  }

  async function handleOpen() {
    setOpen(!open);
    if (!open) await load(group);
  }

  function handleGroup(next: NotificationGroupChoice) {
    if (next === group) return;
    groupRef.current = next;
    setGroup(next);
    setNotifications([]);
    void load(next);
  }

  async function handleMarkAllRead() {
    try {
      await markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setCount(0);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDanhDauDuocThu")));
    }
  }

  // Xoá 1 dòng / mọi dòng đã đọc — lạc quan, lỗi thì trả lại. Số chưa đọc: SSE tự đếm lại khi có dòng bị xoá.
  async function handleDelete(notif: Notification) {
    const prev = notifications;
    setNotifications((list) => list.filter((n) => n.id !== notif.id));
    if (!notif.read) setCount((c) => Math.max(0, c - 1));
    try {
      await deleteNotification(notif.id);
    } catch (err) {
      setNotifications(prev);
      if (!notif.read) setCount((c) => c + 1);
      toast.error(actionErrorMessage(err, t("khongXoaDuocThongBao")));
    }
  }

  async function handleDeleteRead() {
    const prev = notifications;
    setNotifications((list) => list.filter((n) => !n.read));
    try {
      await deleteReadNotifications();
      router.refresh();
    } catch (err) {
      setNotifications(prev);
      toast.error(actionErrorMessage(err, t("khongXoaDuocThongBao")));
    }
  }

  // Bấm thông báo (OGS-62): chuyển Đã đọc rồi mở đúng trang gốc (task: /spaces/<space>/work-items/<id>). Đánh dấu lỗi vẫn mở trang
  // (dòng giữ Chưa đọc, lần sau bấm lại); việc đã bị xoá → trang việc báo "Không tìm thấy".
  async function handleClick(notif: Notification) {
    if (!notif.read) {
      try {
        await markAsRead(notif.id);
        setNotifications((prev) => prev.map((n) => n.id === notif.id ? { ...n, read: true } : n));
        setCount((c) => Math.max(0, c - 1));
      } catch (err) {
        console.error("[notifications] mark read failed:", err);
      }
    }
    setOpen(false);
    if (notif.link) {
      if (isAbsoluteUrl(notif.link)) {
        window.open(notif.link, "_blank", "noopener,noreferrer");
      } else {
        router.push(notif.link);
      }
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={handleOpen}
        aria-label={count > 0 ? t("thongBaoChuaDoc", { count }) : t("thongBao")}
        aria-expanded={open}
        // Theme tối giản (OGS-183): nút icon 44×44 không viền trên thanh trên, icon nét mảnh.
        className={`relative flex h-[var(--os-control-h)] w-[var(--os-control-h)] items-center justify-center rounded-lg transition-colors hover:bg-os-topbar-hover ${
          count > 0 ? "text-os-topbar-ink" : "text-os-topbar-muted hover:text-os-topbar-ink"
        }`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
        </svg>
        {count > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-os-danger px-1 text-[10px] font-semibold text-white">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(360px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h3 className="text-[14px] font-semibold text-slate-900">{t("thongBao")}</h3>
            <div className="flex items-center gap-2">
              {count > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-medium text-blue-600 hover:text-blue-800"
                >
                  {t("danhDauDaDoc")}
                </button>
              )}
              {notifications.some((n) => n.read) && (
                <button
                  onClick={() => void handleDeleteRead()}
                  className="text-[11px] font-medium text-slate-500 hover:text-rose-700"
                >
                  {t("xoaDaDoc")}
                </button>
              )}
              <Link
                href="/notifications"
                onClick={() => setOpen(false)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-700"
              >
                {t("xemTatCa")}
              </Link>
            </div>
          </div>

          {/* Chuông không có chip "Chưa đọc" (OGS-254 chỉ áp cho trang) → không bao giờ nhận "unread". */}
          <NotificationGroupFilter value={group} onChange={(next) => next !== "unread" && handleGroup(next)} compact />

          {/* List */}
          <div className="max-h-[400px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-slate-500">{group === "all" ? t("chuaCoThongBao") : t("khongCoThongBao")}</div>
            ) : (
              notifications.slice(0, 10).map((notif) => (
                <div key={notif.id} className={`group relative ${!notif.read ? "bg-blue-50/30" : ""}`} data-notification={notif.id}>
                <button
                  onClick={() => handleClick(notif)}
                  className="flex w-full gap-3 py-3 pl-4 pr-10 text-left transition-colors hover:bg-slate-50"
                >
                  <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${TYPE_ICON[notif.type] ?? "bg-slate-100 text-slate-500"}`}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-[12px] leading-snug break-words ${!notif.read ? "font-semibold text-slate-900" : "text-slate-700"}`}>
                      {notif.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{notif.message}</p>
                    <p className="mt-1 truncate text-[10px] text-slate-400">
                      {notif.context ? <span data-notification-context>{notif.context} · </span> : null}
                      {formatDate(notif.createdAt, locale)}
                    </p>
                  </div>
                  {!notif.read && (
                    <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-label={t("chuaDoc")} role="img" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(notif)}
                  aria-label={t("xoaThongBao", { title: notif.title })}
                  title={t("xoa")}
                  className="absolute right-2 top-2.5 flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-100 transition-opacity hover:bg-rose-50 hover:text-rose-600 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                      <path d="M18 6L6 18M6 6l12 12" />
                    </svg>
                </button>
                </div>
              ))
            )}
          </div>
          <DesktopNotifyQuickToggle onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
