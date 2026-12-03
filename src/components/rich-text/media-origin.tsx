"use client";

import { createContext, useContext, type ReactNode } from "react";

// Origin công khai của R2 (R2_PUBLIC_URL, đọc ở server lúc chạy — không inline lúc build) cho RichTextEditor:
// <img> / <video> chỉ được giữ khi src nằm dưới origin này. Thiếu provider → "" → mọi ảnh / video bị lọc (an toàn).
const MediaOriginContext = createContext("");

export function MediaOriginProvider({ origin, children }: { origin: string; children: ReactNode }) {
  return <MediaOriginContext.Provider value={origin}>{children}</MediaOriginContext.Provider>;
}

export function useMediaOrigin(): string {
  return useContext(MediaOriginContext);
}
