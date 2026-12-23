import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { PATHNAME_HEADER } from "@/lib/app-shell/request-path";
import { uiThemeForRequest, type UiTheme } from "@/lib/ui-theme-model";

// Lựa chọn giao diện của người đang đăng nhập, đọc 1 lần / request (cột trên User): ngôn ngữ (OGS-73 — src/i18n/request.ts) + theme
// (OGS-184 — layout gốc gắn <html data-ui-theme>). Chưa đăng nhập / lỗi đọc → null (dùng mặc định), không làm hỏng trang.

export interface ProfilePrefs {
  locale: string;
  uiTheme: string;
}

export const getMyProfilePrefs = cache(async (): Promise<ProfilePrefs | null> => {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!isId(userId)) return null;
    return await db.user.findUnique({ where: { id: userId }, select: { locale: true, uiTheme: true } });
  } catch {
    return null;
  }
});

/** Theme gắn vào <html> của request hiện tại — trang đăng nhập / chưa đăng nhập / giá trị lạ → Sáng (ui-theme-model.ts). */
export const getRequestUiTheme = cache(async (): Promise<UiTheme> => {
  const path = (await headers()).get(PATHNAME_HEADER);
  if (!path) return uiThemeForRequest(null, null);
  return uiThemeForRequest(path, (await getMyProfilePrefs())?.uiTheme);
});
