"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import {
  DEFAULT_APP_NAME,
  DEFAULT_LOGO_MARK,
  DEFAULT_THEME_COLOR,
  type Branding,
} from "@/lib/branding-model";

// Tên / logo / màu chủ đạo (OGS-9) cho client component. Layout gốc đọc ở server (getBranding) rồi truyền xuống.
// Thiếu provider → mặc định (OGS OS, logo gốc, xanh lá).
const BrandingContext = createContext<Branding>({ appName: DEFAULT_APP_NAME, logoUrl: null, themeColor: DEFAULT_THEME_COLOR });

export function BrandingProvider({ value, children }: { value: Branding; children: ReactNode }) {
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): Branding {
  return useContext(BrandingContext);
}

/**
 * Logo vuông (ô 28px mặc định). `src` = logo tải lên; null / ảnh lỗi (file R2 bị xoá…) → logo gốc.
 * Dùng <img> thường: logo nằm trên R2 (domain theo env) nên không qua next/image.
 */
export function BrandMark({
  src,
  size = 28,
  className = "",
  priority = false,
}: {
  src: string | null;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const url = src && src !== failedSrc ? src : DEFAULT_LOGO_MARK;
  // OGS-116: ảnh SSR có thể lỗi TRƯỚC khi React gắn onError (lúc hydrate) → không bao giờ đổi sang logo gốc, trình duyệt
  // hiện icon "?". Khi gắn vào DOM, ảnh đã tải xong mà không có kích thước = lỗi → dùng logo gốc.
  const checkLoaded = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && src && url === src && img.complete && img.naturalWidth === 0) setFailedSrc(src);
    },
    [src, url],
  );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- logo R2 (domain theo env) hoặc ảnh gốc trong /public; ô cố định 28px.
    <img
      ref={checkLoaded}
      src={url}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain ${className}`}
      fetchPriority={priority ? "high" : undefined}
      onError={() => {
        if (src && url === src) setFailedSrc(src);
      }}
    />
  );
}
