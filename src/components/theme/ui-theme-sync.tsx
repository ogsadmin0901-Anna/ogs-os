"use client";

import { useEffect } from "react";
import { UI_THEME_ATTR, type UiTheme } from "@/lib/ui-theme-model";

/**
 * Giữ <html data-ui-theme> đúng khi chuyển trang trong app mà layout gốc không tải lại (OGS-184): đăng nhập xong vào app, đăng xuất về
 * màn đăng nhập. Lần tải trang đầu server đã gắn đúng theme (layout gốc) — component này chỉ sửa khi khác, không gây nháy.
 */
export function UiThemeSync({ theme }: { theme: UiTheme }) {
  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute(UI_THEME_ATTR) !== theme) root.setAttribute(UI_THEME_ATTR, theme);
  }, [theme]);
  return null;
}
