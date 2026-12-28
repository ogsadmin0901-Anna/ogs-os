"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { isAppLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/locale";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { hash, compare } from "bcryptjs";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { profileUpdateSchema, type ProfileUpdateInput } from "@/lib/user-profile";
import { deleteAvatarObject, invalidateAvatarCaches, ownedAvatarKey } from "@/lib/avatar-storage";
import { revokeAllUserGrants } from "@/lib/mcp/oauth";
import { isUiTheme } from "@/lib/ui-theme-model";
import { PASSWORD_MSG } from "@/lib/users/password-reset-model";

// Hồ sơ của CHÍNH người đăng nhập. Ảnh đại diện tải lên qua /api/upload-avatar (route lưu luôn avatarUrl);
// ở đây chỉ có xoá ảnh. Field hồ sơ đi qua whitelist strict (profileUpdateSchema) — không đổi được role / username.

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Nhập mật khẩu hiện tại").max(200),
  newPassword: z.string().min(6, "Mật khẩu mới tối thiểu 6 ký tự").max(200, "Mật khẩu mới tối đa 200 ký tự"),
});

const PROFILE_SELECT = {
  id: true,
  name: true,
  username: true,
  role: true,
  avatarUrl: true,
  phone: true,
  jobTitle: true,
  contactEmail: true,
  locale: true,
  uiTheme: true,
} as const;

export async function getProfile() {
  const session = await requireAuth();
  return db.user.findUnique({ where: { id: session.user.id }, select: PROFILE_SELECT });
}

export async function updateProfile(data: ProfileUpdateInput) {
  const session = await requireAuth();
  const input = parseInput(profileUpdateSchema, data);

  const user = await db.user.update({ where: { id: session.user.id }, data: input, select: PROFILE_SELECT });
  // Tên hiện trong danh sách thành viên / online (cache Redis) → làm mới luôn.
  await invalidateAvatarCaches();
  revalidatePath("/", "layout");
  return user;
}

/** Gỡ ảnh đại diện (về avatar chữ cái) + xoá object R2 nếu là ảnh do chính user này tải lên. */
export async function removeAvatar() {
  const session = await requireAuth();
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true } });
  if (!user) throw new ActionError("Tài khoản không tồn tại");
  if (!user.avatarUrl) return;

  await db.user.update({ where: { id: session.user.id }, data: { avatarUrl: null } });
  await deleteAvatarObject(ownedAvatarKey(session.user.id, user.avatarUrl));
  await invalidateAvatarCaches();
  revalidatePath("/", "layout");
}

/**
 * Tự đổi mật khẩu (/profile và màn buộc đổi /change-password — OGS-236). Đổi thành công → tắt cờ "phải đổi mật khẩu". Đang phải đổi
 * (mật khẩu hiện tại là mật khẩu tạm Admin đặt) thì mật khẩu mới phải khác mật khẩu tạm.
 */
export async function changePassword(data: { currentPassword: string; newPassword: string }) {
  // Người đang phải đổi mật khẩu vẫn gọi được action này (mọi action khác chuyển về /change-password).
  const session = await requireAuth({ allowMustChangePassword: true });
  const input = parseInput(changePasswordSchema, data);

  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { password: true, mustChangePassword: true } });
  if (!user) throw new ActionError("Tài khoản không tồn tại");

  const isValid = await compare(input.currentPassword, user.password);
  if (!isValid) throw new ActionError("Mật khẩu hiện tại không đúng");
  if (user.mustChangePassword && input.newPassword === input.currentPassword) throw new ActionError(PASSWORD_MSG.sameAsTemp);

  const hashedPassword = await hash(input.newPassword, 12);
  await db.user.update({
    where: { id: session.user.id },
    data: { password: hashedPassword, mustChangePassword: false },
  });
  // Đổi mật khẩu = cắt mọi ứng dụng đã kết nối (connector Claude — docs/MCP.md); muốn dùng tiếp thì bấm Kết nối lại.
  await revokeAllUserGrants(session.user.id).catch((err: unknown) => console.error("[profile] không ngắt được kết nối ứng dụng", err));
}

/**
 * Đổi ngôn ngữ giao diện của CHÍNH mình (OGS-73, mở lại ở OGS-373): lưu hồ sơ (đăng nhập máy khác vẫn giữ) + cookie trên máy này cho
 * khớp (trang đăng nhập), rồi làm mới mọi trang để chữ đổi ngay — không đăng xuất. Giá trị lạ → lỗi, giữ ngôn ngữ cũ.
 * Đây là chỗ DUY NHẤT ghi User.locale theo ý người dùng — không chép cookie vào hồ sơ ở bất cứ đâu khác.
 */
export async function setMyLocale(locale: string) {
  const session = await requireAuth();
  if (!isAppLocale(locale)) throw new ActionError("Ngôn ngữ không hợp lệ");
  await db.user.update({ where: { id: session.user.id }, data: { locale } });
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" });
  revalidatePath("/", "layout");
  return { locale };
}

/**
 * Đổi theme giao diện của CHÍNH mình (OGS-184): Sáng | Tối | Thanh trên xanh — lưu hồ sơ (đăng nhập máy khác vẫn giữ). Màn hình đã đổi
 * theme ngay trước khi gọi (ThemeCard); ở đây chỉ lưu rồi làm mới layout để lần tải sau server gắn đúng theme. Giá trị lạ → lỗi
 * (tương đương 422), giữ theme cũ.
 */
export async function setMyUiTheme(theme: string) {
  const session = await requireAuth();
  if (!isUiTheme(theme)) throw new ActionError("Giao diện không hợp lệ — chọn lại 1 trong 3 lựa chọn");
  await db.user.update({ where: { id: session.user.id }, data: { uiTheme: theme } });
  revalidatePath("/", "layout");
  return { uiTheme: theme };
}
