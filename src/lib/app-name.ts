import { resolveAppName } from "@/lib/branding-model";

/**
 * Tên phần mềm theo cấu hình máy chủ (NEXT_PUBLIC_APP_NAME), trống → "OGS OS". KHÔNG gồm tên admin đặt trong Cài đặt giao diện (OGS-9):
 * chỗ hiển thị cho người dùng (menu, đăng nhập, tab, thông báo) lấy tên đã chốt từ getBranding() (server) / useBranding() (client).
 */
export const APP_NAME = resolveAppName(null, process.env.NEXT_PUBLIC_APP_NAME);
