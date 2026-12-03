import type { Metadata } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { LocaleProvider } from "@/components/locale-provider";
import { MediaOriginProvider } from "@/components/rich-text/media-origin";
import { APP_NAME } from "@/lib/app-name";
import "./globals.css";

// Fonts are exposed as CSS variables on <html>; globals.css (@theme) maps them
// to Tailwind's `font-sans` / `font-mono`, each with a system fallback stack.
const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta-sans",
});

// Codes such as DH000123, PT000001, APP-1. Secondary font → not preloaded, and
// no Arial-based metric fallback: the CSS stack falls back to a native monospace.
const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  preload: false,
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Business Operating System",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${fontSans.variable} ${fontMono.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <LocaleProvider>
          {/* Origin R2 (đọc lúc chạy) để ô soạn thảo chỉ giữ ảnh / video trên R2 của app — xem lib/rich-media. */}
          <MediaOriginProvider origin={process.env.R2_PUBLIC_URL ?? ""}>
            {children}
          </MediaOriginProvider>
          <Toaster />
        </LocaleProvider>
      </body>
    </html>
  );
}
