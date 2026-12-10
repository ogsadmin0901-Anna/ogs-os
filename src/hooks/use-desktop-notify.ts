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
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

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
  const t = useTranslations("hooks.useDesktopNotify");
  const [, update] = useDesktopNotifySettings(userId);
  return useCallback(async () => {
    const result = await requestDesktopPermission();
    if (result === "granted") {
      update({ enabled: true });
      toast.success(t("daBatThongBaoTren"));
    } else if (result === "denied") {
      // Đã chặn thì trang web không được tự mở lại (chính sách trình duyệt) — chỉ ra đúng chỗ bấm.
      toast.error(t("trinhDuyetDangChanThong"), {
        description: t("bamBieuTuongOKhoa"),
        duration: 15000,
      });
    } else if (result === "default") {
      // Chrome "chế độ yên lặng" tự ẩn hộp hỏi quyền → chỉ còn biểu tượng chuông gạch chéo trên thanh địa chỉ.
      toast.warning(t("trinhDuyetDaAnHop"), {
        description: t("bamBieuTuongChuongO"),
        duration: 15000,
      });
    } else if (result === "unsupported") {
      toast.error(t("trinhDuyetNayKhongHo"));
    }
    return result;
  }, [t, update]);
}

/** "Gửi thử": a sample popup from this tab (user gesture → the ping may play). `title` = tên app đang hiển thị (useBranding). */
export function sendTestDesktopNotification(t: Translate, settings: DesktopNotifySettings, title: string = APP_NAME): boolean {
  const shown = showDesktopNotification({
    title,
    body: t("thongBaoThuTinNhan"),
    icon: APP_NOTIFY_ICON,
    tag: "arena-test",
    renotify: true,
    silent: true,
  });
  if (!shown) {
    toast.error(t("khongHienDuocThongBao"));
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
    if (settle()) toast.warning(t("trinhDuyetDaGuiNhung"), osHelpToast(t));
  }, OS_SHOW_TIMEOUT_MS);
  shown.addEventListener("show", () => {
    // "show" chỉ nghĩa là trình duyệt đã chuyển cho hệ điều hành — máy vẫn có thể giấu popup.
    if (settle()) toast.success(t("daGuiThongBaoThu"), { ...osHelpToast(t), description: t("khongThayPopupOGoc") + osNotificationHint() });
  });
  shown.addEventListener("error", () => {
    if (settle()) toast.error(t("heDieuHanhTuChoi"), osHelpToast(t));
  });
  return true;
}

/** Popup phải hiện trong khoảng này, quá thì coi như hệ điều hành chặn. */
const OS_SHOW_TIMEOUT_MS = 4000;

/** Toast kèm các bước bật ở cấp hệ điều hành + nút mở thẳng Cài đặt Thông báo của máy. */
function osHelpToast(t: Translate): { description: string; duration: number; action?: { label: string; onClick: () => void } } {
  const base = { description: osNotificationHint(), duration: 15000 };
  if (!osNotificationSettingsUrl()) return base;
  return { ...base, action: { label: t("moCaiDat"), onClick: () => void openOsNotificationSettings() } };
}

/** The "turn on notifications" banner was put off ("Để sau") within the last 7 days. Server render: snoozed (hidden). */
export function useBannerSnoozed(userId: string | null): boolean {
  return useSyncExternalStore(
    subscribeDesktopNotifyStore,
    () => !userId || isBannerSnoozed(userId),
    () => true,
  );
}
