import { mobileRoute } from "@/lib/mobile/api";
import { loadMe } from "@/lib/app-shell/me-server";

// GET /api/mobile/v1/me — người đang đăng nhập trên app (app gọi lúc mở để biết token còn dùng được không; 401 → về màn đăng nhập).
// OGS-166: trả thêm role (vai trò V6.3, null = người dùng cũ), permissions, menu, bottomTabs và hồ sơ (profile) — cùng model với
// GET /api/v1/me và menu web. Các trường cũ (id, name, username, avatarUrl) giữ nguyên chỗ.
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ session }) => {
  const me = await loadMe(session.user.id);
  if (!me) return null;
  const { id, name, username, avatarUrl } = me.user;
  return { id, name, username, avatarUrl, role: me.role, permissions: me.permissions, menu: me.menu, bottomTabs: me.bottomTabs, profile: me.user };
});
