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
 * Logo vuông (ô 28px mặc định). `src` = logo tải lên; null / ảnh lỗi (file R2 bị xoá…) → logo OGS chính thức (/brand/ogs-mark.png).
 * Logo chính thức cũng không tải được (mạng chập chờn, file thiếu khi phát hành…) → ô chữ "OGS" — không bao giờ hiện icon ảnh lỗi "?"
 * (OGS-146, bình luận 11/12: menu mobile + sidebar hiện "?").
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
  // Các URL đã lỗi trong lần hiển thị này (logo tải lên, rồi logo chính thức).
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const url = src && !failed.has(src) ? src : !failed.has(DEFAULT_LOGO_MARK) ? DEFAULT_LOGO_MARK : null;
  const markFailed = useCallback((bad: string) => setFailed((prev) => (prev.has(bad) ? prev : new Set(prev).add(bad))), []);
  // OGS-116: ảnh SSR có thể lỗi TRƯỚC khi React gắn onError (lúc hydrate) → khi gắn vào DOM, ảnh đã tải xong mà không có kích thước
  // = lỗi → chuyển sang bước dự phòng kế tiếp.
  const checkLoaded = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && url && img.complete && img.naturalWidth === 0) markFailed(url);
    },
    [url, markFailed],
  );
  if (!url) {
    return (
      <span
        aria-hidden
        style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.34)) }}
        className={`flex shrink-0 items-center justify-center rounded-md bg-os-primary font-bold leading-none text-white ${className}`}
      >
        OGS
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- logo R2 (domain theo env) hoặc ảnh gốc trong /public; ô cố định 28px.
    <img
      key={url}
      ref={checkLoaded}
      src={url}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain ${className}`}
      fetchPriority={priority ? "high" : undefined}
      onError={() => markFailed(url)}
    />
  );
}
