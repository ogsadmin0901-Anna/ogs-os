"use client";

import { useCallback, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  getDesktopPermission,
  playNotifySound,
  requestDesktopPermission,
  showDesktopNotification,
  subscribeDesktopPermission,
  type DesktopPermission,
} from "@/lib/desktop-notify";
import { APP_NAME } from "@/lib/app-name";
import { openOsNotificationSettings, osNotificationHint, osNotificationSettingsUrl } from "@/lib/desktop-notify-os";
import {
  isBannerSnoozed,
  loadDesktopNotifySettings,
  saveDesktopNotifySettings,
  subscribeDesktopNotifyStore,
} from "@/lib/desktop-notify-settings";
import {
  APP_NOTIFY_ICON,
  DEFAULT_DESKTOP_NOTIFY_SETTINGS,
  type DesktopNotifySettings,
} from "@/lib/desktop-notify-rules";

/** Browser permission for OS notifications; "unsupported" on the server render and where the API is missing. */
export function useDesktopPermission(): DesktopPermission {
  return useSyncExternalStore(subscribeDesktopPermission, getDesktopPermission, () => "unsupported");
}

/** This device's notification preferences for `userId`, live across tabs. */
export function useDesktopNotifySettings(
  userId: string | null,
): [DesktopNotifySettings, (patch: Partial<DesktopNotifySettings>) => boolean] {
  const settings = useSyncExternalStore(
    subscribeDesktopNotifyStore,
    () => (userId ? loadDesktopNotifySettings(userId) : DEFAULT_DESKTOP_NOTIFY_SETTINGS),
    () => DEFAULT_DESKTOP_NOTIFY_SETTINGS,
  );
  const update = useCallback(
    (patch: Partial<DesktopNotifySettings>) => {
      if (!userId) return false;
      return saveDesktopNotifySettings(userId, { ...loadDesktopNotifySettings(userId), ...patch });
    },
    [userId],
  );
  return [settings, update];
}

/**
 * "Bật thông báo": ask the browser (call from a click), switch this device on
 * when granted, and tell the user what happened.
 */
export function useEnableDesktopNotify(userId: string | null): () => Promise<DesktopPermission> {
  const [, update] = useDesktopNotifySettings(userId);
  return useCallback(async () => {
    const result = await requestDesktopPermission();
    if (result === "granted") {
      update({ enabled: true });
      toast.success("Đã bật thông báo trên máy");
    } else if (result === "denied") {
      // Đã chặn thì trang web không được tự mở lại (chính sách trình duyệt) — chỉ ra đúng chỗ bấm.
      toast.error("Trình duyệt đang chặn thông báo của trang này", {
        description: "Bấm biểu tượng ổ khoá bên trái thanh địa chỉ → Thông báo → Cho phép, rồi tải lại trang.",
        duration: 15000,
      });
    } else if (result === "default") {
      // Chrome "chế độ yên lặng" tự ẩn hộp hỏi quyền → chỉ còn biểu tượng chuông gạch chéo trên thanh địa chỉ.
      toast.warning("Trình duyệt đã ẩn hộp hỏi quyền", {
        description: "Bấm biểu tượng chuông/ổ khoá trên thanh địa chỉ → Cho phép thông báo.",
        duration: 15000,
      });
    } else if (result === "unsupported") {
      toast.error("Trình duyệt này không hỗ trợ thông báo trên máy");
    }
    return result;
  }, [update]);
}

/** "Gửi thử": a sample popup from this tab (user gesture → the ping may play). `title` = tên app đang hiển thị (useBranding). */
export function sendTestDesktopNotification(settings: DesktopNotifySettings, title: string = APP_NAME): boolean {
  const shown = showDesktopNotification({
    title,
    body: "Thông báo thử — tin nhắn mới sẽ hiện như thế này.",
    icon: APP_NOTIFY_ICON,
    tag: "arena-test",
    renotify: true,
    silent: true,
  });
  if (!shown) {
    toast.error("Không hiện được thông báo thử — trình duyệt đang chặn hoặc không hỗ trợ");
    return false;
  }
  if (settings.sound) playNotifySound();
  // Trình duyệt đã nhận lệnh, nhưng hệ điều hành có thể vẫn chặn (macOS/Windows tắt thông báo của Chrome,
  // chế độ Tập trung / Không làm phiền) — khi đó không có lỗi nào. Chờ sự kiện "show" để biết popup có hiện thật không.
  let settled = false;
  const settle = (): boolean => {
    if (settled) return false;
    settled = true;
    window.clearTimeout(timer);
    return true;
  };
  const timer = window.setTimeout(() => {
    if (settle()) toast.warning("Trình duyệt đã gửi nhưng không thấy popup hiện ra", osHelpToast());
  }, OS_SHOW_TIMEOUT_MS);
  shown.addEventListener("show", () => {
    // "show" chỉ nghĩa là trình duyệt đã chuyển cho hệ điều hành — máy vẫn có thể giấu popup.
    if (settle()) toast.success("Đã gửi thông báo thử ra máy", { ...osHelpToast(), description: "Không thấy popup ở góc màn hình? " + osNotificationHint() });
  });
  shown.addEventListener("error", () => {
    if (settle()) toast.error("Hệ điều hành từ chối hiện thông báo", osHelpToast());
  });
  return true;
}

/** Popup phải hiện trong khoảng này, quá thì coi như hệ điều hành chặn. */
const OS_SHOW_TIMEOUT_MS = 4000;

/** Toast kèm các bước bật ở cấp hệ điều hành + nút mở thẳng Cài đặt Thông báo của máy. */
function osHelpToast(): { description: string; duration: number; action?: { label: string; onClick: () => void } } {
  const base = { description: osNotificationHint(), duration: 15000 };
  if (!osNotificationSettingsUrl()) return base;
  return { ...base, action: { label: "Mở Cài đặt", onClick: () => void openOsNotificationSettings() } };
}

/** The "turn on notifications" banner was put off ("Để sau") within the last 7 days. Server render: snoozed (hidden). */
export function useBannerSnoozed(userId: string | null): boolean {
  return useSyncExternalStore(
    subscribeDesktopNotifyStore,
    () => !userId || isBannerSnoozed(userId),
    () => true,
  );
}
