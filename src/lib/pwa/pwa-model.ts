// PWA của Ogs OS (OGS-74 / UX-05): manifest, ảnh splash iPhone, khi nào hiện hướng dẫn cài app. Logic thuần — dùng ở server
// (src/app/manifest.ts, src/app/layout.tsx) lẫn client (src/components/pwa/*). Service worker: public/sw.js.

/** Màu nền + thanh trạng thái của app cài lên màn hình chính (= nền sidebar / banner — Mockup V3). */
export const PWA_THEME_COLOR = "#1E3A2B";

/** Mở app từ màn hình chính → Việc của tôi ("/" chuyển hướng ở next.config.ts). */
export const PWA_START_URL = "/";

/** File tĩnh của PWA — phải mở được khi chưa đăng nhập (middleware bỏ qua). */
export const PWA_PUBLIC_FILES = [
  "manifest.webmanifest",
  "sw.js",
  "offline.html",
  "pwa-192.png",
  "pwa-512.png",
  "pwa-maskable-512.png",
  "pwa-splash",
] as const;

export interface PwaManifest {
  name: string;
  short_name: string;
  description: string;
  id: string;
  start_url: string;
  scope: string;
  display: "standalone";
  orientation: "any";
  background_color: string;
  theme_color: string;
  lang: string;
  icons: { src: string; sizes: string; type: string; purpose: "any" | "maskable" }[];
}

export function buildPwaManifest(appName: string): PwaManifest {
  const name = appName.trim() || "Ogs OS";
  return {
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trim() : name,
    description: "Hệ thống quản lý công việc, khách hàng và dự án",
    id: "/",
    start_url: PWA_START_URL,
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: PWA_THEME_COLOR,
    theme_color: PWA_THEME_COLOR,
    lang: "vi",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

// ---------- Splash iPhone ----------

/** Kích thước màn iPhone phổ biến (điểm CSS × tỉ lệ điểm ảnh). Safari chỉ hiện splash khi media khớp đúng máy. */
export const IOS_SPLASH_DEVICES: readonly { w: number; h: number; ratio: number }[] = [
  { w: 320, h: 568, ratio: 2 }, // SE 1
  { w: 375, h: 667, ratio: 2 }, // 6/7/8/SE 2-3
  { w: 414, h: 736, ratio: 3 }, // 8 Plus
  { w: 375, h: 812, ratio: 3 }, // X/XS/11 Pro/12-13 mini
  { w: 414, h: 896, ratio: 2 }, // XR/11
  { w: 414, h: 896, ratio: 3 }, // XS Max/11 Pro Max
  { w: 390, h: 844, ratio: 3 }, // 12/13/14
  { w: 428, h: 926, ratio: 3 }, // 12/13 Pro Max, 14 Plus
  { w: 393, h: 852, ratio: 3 }, // 14 Pro/15/16
  { w: 430, h: 932, ratio: 3 }, // 14 Pro Max/15 Plus/16 Plus
  { w: 402, h: 874, ratio: 3 }, // 16 Pro
  { w: 440, h: 956, ratio: 3 }, // 16 Pro Max
];

/** Ảnh splash cho từng máy (ảnh dọc) — dùng ở metadata.appleWebApp.startupImage. */
export function iosSplashImages(): { url: string; media: string }[] {
  return IOS_SPLASH_DEVICES.map(({ w, h, ratio }) => ({
    url: `/pwa-splash?w=${w * ratio}&h=${h * ratio}`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
  }));
}

/**
 * Kích thước ảnh splash được vẽ: chỉ đúng các cỡ trong IOS_SPLASH_DEVICES (route công khai — không cho ép máy chủ vẽ cỡ tuỳ ý).
 * Cỡ khác / số lạ → null (route trả 404).
 */
export function splashSize(w: string | null, h: string | null): { w: number; h: number } | null {
  if (!w || !h || !/^\d{1,4}$/.test(w) || !/^\d{1,4}$/.test(h)) return null;
  const pw = Number(w);
  const ph = Number(h);
  return IOS_SPLASH_DEVICES.some((d) => d.w * d.ratio === pw && d.h * d.ratio === ph) ? { w: pw, h: ph } : null;
}

// ---------- Hướng dẫn cài ----------

/** Trình duyệt iPhone / iPad (Safari, Chrome iOS… — đều chỉ cài được qua Chia sẻ → Thêm vào MH chính). */
export function isIos(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  // iPadOS 13+ báo mình là Mac — nhận qua màn cảm ứng.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export type InstallHint = "none" | "ios" | "prompt";

/** Ẩn hướng dẫn cài 14 ngày sau khi người dùng bấm "Để sau". */
export const INSTALL_HINT_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
export const INSTALL_HINT_STORAGE_KEY = "ogs.pwa.installHint.dismissedAt";

/**
 * Hiện gì ở khung "Cài app": đã mở như app → không hiện; Android / máy tính có sự kiện cài của trình duyệt → nút "Cài app";
 * iPhone → hướng dẫn Chia sẻ → Thêm vào MH chính. Vừa bấm "Để sau" (< 14 ngày) → không hiện.
 */
export function installHintKind(input: {
  standalone: boolean;
  ios: boolean;
  hasPrompt: boolean;
  dismissedAt: number | null;
  now: number;
}): InstallHint {
  if (input.standalone) return "none";
  if (input.dismissedAt !== null && input.now - input.dismissedAt < INSTALL_HINT_SNOOZE_MS) return "none";
  if (input.hasPrompt) return "prompt";
  if (input.ios) return "ios";
  return "none";
}
