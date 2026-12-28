import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { MediaOriginProvider } from "@/components/rich-text/media-origin";
import { BrandingProvider } from "@/components/branding/branding-provider";
import { getBranding } from "@/lib/branding";
import { getRequestUiTheme } from "@/lib/profile-prefs";
import { PwaRegister } from "@/components/pwa/pwa-client";
import { ServerErrorLocalizer } from "@/components/i18n/server-error-localizer";
import { LocaleCookieSync } from "@/components/i18n/locale-cookie-sync";
import { getLocaleCookieToSync } from "@/i18n/request";
import { PWA_THEME_COLOR, iosSplashImages } from "@/lib/pwa/pwa-model";
import "./globals.css";

// Fonts are exposed as CSS variables on <html>; globals.css (@theme) maps them
// to Tailwind's `font-sans` / `font-mono`, each with a system fallback stack.
// Theme tối giản (OGS-183): Be Vietnam Pro 400 / 500 / 600 / 700, có subset "vietnamese" (dấu tiếng Việt). Font dự phòng (hệ thống)
// khai ở --font-sans (globals.css); display "swap" → chữ hiện ngay bằng font dự phòng khi font chưa tải xong.
const fontSans = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-be-vietnam-pro",
});

// Codes such as DH000123, PT000001, APP-1. Secondary font → not preloaded, and
// no Arial-based metric fallback: the CSS stack falls back to a native monospace.
const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  preload: false,
  adjustFontFallback: false,
});

// Tên + logo (tab trình duyệt) theo Cài đặt giao diện (OGS-9). Icon mặc định nằm ở public/ (không dùng icon file-based của
// src/app vì icon file-based luôn đè icon khai trong metadata → logo tải lên không lên tab được).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.layout");
  const { appName, logoUrl } = await getBranding();
  return {
    title: appName,
    description: t("businessOperatingSystem"),
    // PWA (OGS-74): manifest ở src/app/manifest.ts; iPhone đọc thêm các thẻ apple-* (tên app, splash nền xanh theo từng máy).
    applicationName: appName,
    appleWebApp: { capable: true, title: appName, statusBarStyle: "default", startupImage: iosSplashImages() },
    formatDetection: { telephone: false },
    icons: logoUrl
      ? { icon: [{ url: logoUrl }] }
      : { icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon.png", type: "image/png" }] },
  };
}

// viewport-fit=cover: nội dung tràn tới mép màn iPhone, khung tự chừa vùng tai thỏ / thanh home (env(safe-area-inset-*)).
export const viewport: Viewport = {
  themeColor: PWA_THEME_COLOR,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const branding = await getBranding();
  // Ngôn ngữ giao diện (OGS-73, OGS-373): hồ sơ người dùng → cookie → VI (src/i18n/request.ts); cookie khác hồ sơ → ghi lại cho khớp.
  const [locale, cookieToSync] = await Promise.all([getLocale(), getLocaleCookieToSync()]);
  // Theme theo tài khoản (OGS-184): gắn ngay khi trả trang → không nháy; màn đăng nhập / chưa đăng nhập luôn Sáng.
  const uiTheme = await getRequestUiTheme();
  return (
    <html
      lang={locale}
      // Màu chủ đạo (globals.css: [data-theme] → --brand-*; thang blue-* + primary / ring trỏ vào đó).
      data-theme={branding.themeColor}
      // Theme của người đang đăng nhập (globals.css: khối "Theme theo tài khoản") — khác data-theme (màu chủ đạo cả công ty).
      data-ui-theme={uiTheme}
      className={`${fontSans.variable} ${fontMono.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <NextIntlClientProvider>
          <BrandingProvider value={branding}>
            {/* Origin R2 (đọc lúc chạy) để ô soạn thảo chỉ giữ ảnh / video trên R2 của app — xem lib/rich-media. */}
            <MediaOriginProvider origin={process.env.R2_PUBLIC_URL ?? ""}>
              {children}
            </MediaOriginProvider>
          </BrandingProvider>
          <Toaster />
          <ServerErrorLocalizer />
          <LocaleCookieSync locale={cookieToSync} />
          <PwaRegister />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
