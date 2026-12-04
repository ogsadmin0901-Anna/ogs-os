import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { cached, invalidateCache } from "@/lib/cache";
import { resolveBranding, type AppSettingRow, type Branding } from "@/lib/branding-model";

// Cài đặt giao diện (OGS-9) phía server: tên, logo, màu chủ đạo của cả web. Layout gốc đọc mỗi request (cache Redis 5 phút,
// xoá cache khi admin lưu — src/actions/app-settings.ts). Chưa có dòng / DB hay Redis lỗi → mặc định, không làm hỏng trang.

export const APP_SETTING_ID = "app";
const CACHE_KEY = "appSetting:v1";
const CACHE_TTL_SECONDS = 300;

async function loadRow(): Promise<AppSettingRow | null> {
  return db.appSetting.findUnique({
    where: { id: APP_SETTING_ID },
    select: { appName: true, logoUrl: true, themeColor: true },
  });
}

/** Cài đặt giao diện hiệu lực (1 lần / request). Gọi ở server component / generateMetadata. */
export const getBranding = cache(async (): Promise<Branding> => {
  // Đọc theo request (không đóng băng lúc build): trang tĩnh sẽ giữ mãi tên / màu lúc build.
  await connection();
  let row: AppSettingRow | null = null;
  try {
    row = await cached(CACHE_KEY, CACHE_TTL_SECONDS, loadRow);
  } catch (err) {
    console.error("[branding] đọc cài đặt giao diện thất bại — dùng mặc định:", err);
  }
  return resolveBranding(row, process.env.NEXT_PUBLIC_APP_NAME);
});

/** Xoá cache sau khi lưu cài đặt (mọi instance dùng chung Redis). */
export async function invalidateBranding(): Promise<void> {
  await invalidateCache(CACHE_KEY);
}
