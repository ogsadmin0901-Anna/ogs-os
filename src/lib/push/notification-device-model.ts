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

/**
 * Thẻ "Thông báo" hiện gì ngoài danh sách công tắc theo tài khoản (OGS-298) — cùng vai, cùng máy thì cùng giao diện:
 * - "loading": chưa đọc xong máy / chưa biết khoá → chưa hiện gì thêm (tránh hiện rồi ẩn).
 * - "full": khối máy này (dòng trạng thái + công tắc "máy này") và Giờ yên lặng như OGS-289.
 * - "installHint": 1 dòng "Cài lên Màn hình chính…" + nút Cách cài (chỉ điện thoại).
 * - "vapidHint": 1 dòng nhắc đặt khoá VAPID (chỉ CEO).
 * - "listOnly": không hiện gì thêm.
 */
export type NotificationCardView = "loading" | "full" | "installHint" | "vapidHint" | "listOnly";

export interface NotificationCardFacts {
  /** false = chưa đọc xong môi trường máy hoặc máy chủ chưa trả lời khoá. */
  ready: boolean;
  /** Máy chủ đã đặt khoá VAPID. */
  configured: boolean;
  /** Điện thoại (iPhone / iPad / Android). */
  mobile: boolean;
  ios: boolean;
  standalone: boolean;
  hasPush: boolean;
  permission: NotificationPermission | "unsupported";
  isCeo: boolean;
}

/**
 * Trình duyệt nhận được thông báo trên máy này. Điện thoại cần Web Push (popup không service worker không chạy), iPhone phải mở từ
 * Màn hình chính. Máy tính chỉ cần popup trình duyệt (OGS-289 vẫn bật popup khi không có Web Push).
 */
export function deviceSupportsNotifications(f: Pick<NotificationCardFacts, "mobile" | "ios" | "standalone" | "hasPush" | "permission">): boolean {
  if (f.ios && !f.standalone) return false;
  if (f.mobile) return f.hasPush;
  return f.hasPush || f.permission !== "unsupported";
}

/**
 * Thứ tự: đang tải → máy chủ chưa có khoá (CEO: dòng nhắc VAPID, người khác: không gì thêm — kể cả iPhone chưa cài, vì cài xong vẫn
 * chưa nhận được) → trình duyệt hỗ trợ: đủ khối → điện thoại chưa cài lên Màn hình chính: dòng cài → còn lại không gì thêm.
 */
export function notificationCardView(f: NotificationCardFacts): NotificationCardView {
  if (!f.ready) return "loading";
  if (!f.configured) return f.isCeo ? "vapidHint" : "listOnly";
  if (deviceSupportsNotifications(f)) return "full";
  // Điện thoại đã mở từ Màn hình chính mà vẫn không có Web Push (iOS cũ): chỉ đi cài cũng không giúp gì.
  if (f.mobile && !f.standalone) return "installHint";
  return "listOnly";
}

/** Hiện nút "Bật thông báo trên máy này": máy còn bật được (chưa bật, hoặc máy chủ chưa có khoá nhưng popup trình duyệt chưa bật). */
export function canEnableDevice(status: NotificationDeviceStatus, f: Pick<NotificationDeviceFacts, "permission" | "desktopEnabled">): boolean {
  if (status === "off") return true;
  return status === "notConfigured" && f.permission !== "unsupported" && !desktopOn(f);
}
