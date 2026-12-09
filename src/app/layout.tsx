import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { LocaleProvider } from "@/components/locale-provider";
import { MediaOriginProvider } from "@/components/rich-text/media-origin";
import { BrandingProvider } from "@/components/branding/branding-provider";
import { getBranding } from "@/lib/branding";
import "./globals.css";

// Fonts are exposed as CSS variables on <html>; globals.css (@theme) maps them
// to Tailwind's `font-sans` / `font-mono`, each with a system fallback stack.
// Inter có đủ dấu tiếng Việt (subset "vietnamese") — font của Mockup V3 (OGS-71).
const fontSans = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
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
  const { appName, logoUrl } = await getBranding();
  return {
    title: appName,
    description: "Business Operating System",
    icons: logoUrl
      ? { icon: [{ url: logoUrl }] }
      : { icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon.png", type: "image/png" }] },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const branding = await getBranding();
  return (
    <html
      lang="en"
      // Màu chủ đạo (globals.css: [data-theme] → --brand-*; thang blue-* + primary / ring trỏ vào đó).
      data-theme={branding.themeColor}
      className={`${fontSans.variable} ${fontMono.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <LocaleProvider>
          <BrandingProvider value={branding}>
            {/* Origin R2 (đọc lúc chạy) để ô soạn thảo chỉ giữ ảnh / video trên R2 của app — xem lib/rich-media. */}
            <MediaOriginProvider origin={process.env.R2_PUBLIC_URL ?? ""}>
              {children}
            </MediaOriginProvider>
          </BrandingProvider>
          <Toaster />
        </LocaleProvider>
      </body>
    </html>
  );
}
