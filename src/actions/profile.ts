"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { hash, compare } from "bcryptjs";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { profileUpdateSchema, type ProfileUpdateInput } from "@/lib/user-profile";
import { deleteAvatarObject, invalidateAvatarCaches, ownedAvatarKey } from "@/lib/avatar-storage";
import { revokeAllUserGrants } from "@/lib/mcp/oauth";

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

export async function changePassword(data: { currentPassword: string; newPassword: string }) {
  const session = await requireAuth();
  const input = parseInput(changePasswordSchema, data);

  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { password: true } });
  if (!user) throw new ActionError("Tài khoản không tồn tại");

  const isValid = await compare(input.currentPassword, user.password);
  if (!isValid) throw new ActionError("Mật khẩu hiện tại không đúng");

  const hashedPassword = await hash(input.newPassword, 12);
  await db.user.update({
    where: { id: session.user.id },
    data: { password: hashedPassword },
  });
  // Đổi mật khẩu = cắt mọi ứng dụng đã kết nối (connector Claude — docs/MCP.md); muốn dùng tiếp thì bấm Kết nối lại.
  await revokeAllUserGrants(session.user.id).catch((err: unknown) => console.error("[profile] không ngắt được kết nối ứng dụng", err));
}
