// Dòng trạng thái máy của thẻ "Thông báo" trang Hồ sơ (OGS-289) — luật THUẦN, gộp trạng thái "Thông báo trên máy" (popup trình duyệt,
// lưu trên trình duyệt) và "Thông báo trên điện thoại" (Web Push) thành 1 dòng. Test: notification-device-model.test.ts.

export type NotificationDeviceStatus = "loading" | "needInstall" | "blocked" | "unsupported" | "notConfigured" | "on" | "off";

export interface NotificationDeviceFacts {
  /** false = chưa đọc xong môi trường máy (lần vẽ đầu / máy chủ chưa trả lời khoá). */
  ready: boolean;
  /** Máy chủ đã đặt khoá VAPID. */
  configured: boolean;
  ios: boolean;
  /** Đang mở từ biểu tượng ngoài màn hình chính. */
  standalone: boolean;
  /** Trình duyệt có service worker + PushManager + Notification. */
  hasPush: boolean;
  permission: NotificationPermission | "unsupported";
  /** Máy đã đăng ký Web Push và đăng ký thuộc người đang đăng nhập. */
  subscribed: boolean;
  /** Công tắc chung "thông báo trên máy này" (lưu trên trình duyệt). */
  desktopEnabled: boolean;
}

/** Popup trình duyệt đang chạy trên máy này (đã cho phép + công tắc chung bật). */
export const desktopOn = (f: Pick<NotificationDeviceFacts, "permission" | "desktopEnabled">): boolean =>
  f.permission === "granted" && f.desktopEnabled;

/**
 * Thứ tự: đang tải → iPhone chưa cài lên màn hình chính → trình duyệt chặn → không hỗ trợ → máy chủ chưa có khoá → đã bật / chưa bật.
 * "Đã bật" = popup trình duyệt bật và (máy có Web Push thì) đã đăng ký push.
 */
export function notificationDeviceStatus(f: NotificationDeviceFacts): NotificationDeviceStatus {
  if (!f.ready) return "loading";
  if (f.ios && !f.standalone) return "needInstall";
  if (f.permission === "denied") return "blocked";
  if (f.permission === "unsupported" && !f.hasPush) return "unsupported";
  if (!f.configured) return "notConfigured";
  return desktopOn(f) && (f.subscribed || !f.hasPush) ? "on" : "off";
}

/** Hiện nút "Bật thông báo trên máy này": máy còn bật được (chưa bật, hoặc máy chủ chưa có khoá nhưng popup trình duyệt chưa bật). */
export function canEnableDevice(status: NotificationDeviceStatus, f: Pick<NotificationDeviceFacts, "permission" | "desktopEnabled">): boolean {
  if (status === "off") return true;
  return status === "notConfigured" && f.permission !== "unsupported" && !desktopOn(f);
}
