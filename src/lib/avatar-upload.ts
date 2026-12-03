import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import type { UploadResult, UploadRouteSpec } from "@/lib/upload-route";
import { AVATAR_MAX_BYTES } from "@/lib/user-profile";
import {
  AVATAR_UPLOAD_TYPES,
  avatarObjectKey,
  deleteAvatarObject,
  invalidateAvatarCaches,
  ownedAvatarKey,
} from "@/lib/avatar-storage";

// Đổi ảnh đại diện của CHÍNH người gọi (form: file + userId) → R2 `avatars/<userId>-<ms>.webp`, lưu User.avatarUrl, xoá ảnh cũ.
// Dùng chung: /api/upload-avatar (người đăng nhập, trang /profile) và /api/agent/v1/me/avatar (bot đổi ảnh của chính nó bằng token).
// Không mở cho ADMIN đổi hộ.

const NOT_SELF = "Bạn chỉ được đổi ảnh đại diện của chính mình";

async function authorizeSelf(session: AuthSession, userId: string): Promise<string> {
  if (userId !== session.user.id) throw new ActionError(NOT_SELF);
  return session.user.id;
}

async function saveAvatar(_session: AuthSession, userId: string, { fileUrl, key }: UploadResult): Promise<void> {
  const previous = await db.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } });
  await db.user.update({ where: { id: userId }, data: { avatarUrl: fileUrl } });
  const oldKey = ownedAvatarKey(userId, previous?.avatarUrl);
  if (oldKey && oldKey !== key) await deleteAvatarObject(oldKey);
  await invalidateAvatarCaches();
  revalidatePath("/", "layout");
}

export const AVATAR_UPLOAD_SPEC: UploadRouteSpec = {
  entityField: "userId",
  authorize: authorizeSelf,
  objectKey: avatarObjectKey,
  allowedTypes: AVATAR_UPLOAD_TYPES,
  maxBytes: AVATAR_MAX_BYTES,
  afterUpload: saveAvatar,
};
