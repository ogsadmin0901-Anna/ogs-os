/**
 * Bật thông báo ở cấp hệ điều hành. Trình duyệt cho phép chưa đủ: macOS/Windows còn phải cho phép chính
 * trình duyệt (Chrome, Edge…) hiện popup, giống như Facebook trên web. Trang web không tự bật được chỗ này,
 * nhưng mở thẳng được trang Cài đặt Thông báo của máy bằng một cú bấm (macOS/Windows sẽ hỏi xác nhận).
 */

export type OsKind = "mac" | "windows" | "other";

interface BrowserInfo {
  name: string;
  /** Bundle id trên macOS — mở thẳng mục của trình duyệt đó trong Cài đặt Thông báo. */
  macBundleId: string;
}

const BROWSERS: Record<"edge" | "firefox" | "chrome" | "safari", BrowserInfo> = {
  edge: { name: "Microsoft Edge", macBundleId: "com.microsoft.edgemac" },
  firefox: { name: "Firefox", macBundleId: "org.mozilla.firefox" },
  chrome: { name: "Google Chrome", macBundleId: "com.google.Chrome" },
  safari: { name: "Safari", macBundleId: "com.apple.Safari" },
};

function userAgent(): string {
  return typeof navigator === "undefined" ? "" : navigator.userAgent;
}

export function detectOs(): OsKind {
  const ua = userAgent();
  if (/iPhone|iPad|iPod/.test(ua)) return "other";
  if (/Mac OS X|Macintosh/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  return "other";
}

/** Tên trình duyệt đang dùng ("Google Chrome"…) — chuỗi ổn định, dùng được làm snapshot của useSyncExternalStore. */
export function detectBrowserName(): string {
  return detectBrowser().name;
}

function detectBrowser(): BrowserInfo {
  const ua = userAgent();
  if (/Edg\//.test(ua)) return BROWSERS.edge;
  if (/Firefox\//.test(ua)) return BROWSERS.firefox;
  if (/Chrome\//.test(ua)) return BROWSERS.chrome;
  return BROWSERS.safari;
}

/** Link mở trang Cài đặt Thông báo của máy, hoặc null nếu hệ điều hành không có. */
export function osNotificationSettingsUrl(): string | null {
  const os = detectOs();
  if (os === "mac") {
    return `x-apple.systempreferences:com.apple.preference.notifications?id=${detectBrowser().macBundleId}`;
  }
  if (os === "windows") return "ms-settings:notifications";
  return null;
}

/** Mở Cài đặt Thông báo của máy (phải gọi trong lúc người dùng bấm). Trả về false nếu không có. */
export function openOsNotificationSettings(): boolean {
  const url = osNotificationSettingsUrl();
  if (!url) return false;
  window.location.href = url;
  return true;
}

/** Các bước bật popup cho trình duyệt đang dùng, theo hệ điều hành. */
export function osNotificationSteps(): { os: OsKind; browser: string; steps: string[] } {
  const os = detectOs();
  const browser = detectBrowser().name;
  if (os === "mac") {
    return {
      os,
      browser,
      steps: [
        // Chrome / Edge trên Mac đẩy thông báo web qua tiến trình phụ riêng ("… Helper (Alerts)") — phải bật cả mục đó.
        browser === "Google Chrome" || browser === "Microsoft Edge"
          ? `Cài đặt hệ thống → Thông báo: bật CẢ “${browser}” LẪN “${browser} Helper (Alerts)” (mục Helper hay bị tắt).`
          : `Cài đặt hệ thống → Thông báo → ${browser}.`,
        "Bật “Cho phép thông báo”, chọn kiểu “Biểu ngữ” (tự ẩn) hoặc “Cảnh báo” (giữ đến khi bấm).",
        "Tắt chế độ Tập trung / Không làm phiền ở Trung tâm điều khiển (biểu tượng hai công tắc góc trên phải).",
      ],
    };
  }
  if (os === "windows") {
    return {
      os,
      browser,
      steps: [
        "Cài đặt → Hệ thống → Thông báo: bật “Thông báo”.",
        `Trong danh sách ứng dụng, bật ${browser} và “Hiện biểu ngữ thông báo”.`,
        "Tắt “Không làm phiền” (Windows 11) / “Focus assist” (Windows 10).",
      ],
    };
  }
  return {
    os,
    browser,
    steps: [`Mở cài đặt thông báo của hệ điều hành, cho phép ${browser} và tắt chế độ Không làm phiền.`],
  };
}

/** Một dòng tóm tắt, dùng cho toast. */
export function osNotificationHint(): string {
  return osNotificationSteps().steps.join(" ");
}
