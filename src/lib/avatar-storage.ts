import "server-only";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { invalidateCache } from "@/lib/cache";

// Ảnh đại diện trên R2: `avatars/<userId>-<ms>.<webp|jpg>` (client nén 512×512 WebP; JPEG khi trình duyệt không mã hoá
// được WebP). Chỉ xoá object nằm đúng tiền tố của CHÍNH user đó — URL trong DB không bao giờ làm xoá file của người khác.

const AVATAR_FOLDER = "avatars";

/** Allow-list đuôi → Content-Type cho /api/upload-avatar (đều có kiểm magic bytes trong upload-route). */
export const AVATAR_UPLOAD_TYPES: Readonly<Record<string, string>> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

/** objectKey cho handleUpload: `avatars/<userId>-<ms>.<đuôi>` (bỏ tên file gốc). */
export function avatarObjectKey(userId: string, safeName: string): string {
  const ext = safeName.slice(safeName.lastIndexOf(".") + 1).toLowerCase();
  return `${AVATAR_FOLDER}/${userId}-${Date.now()}.${ext}`;
}

/** Key R2 nếu `url` là ảnh đại diện do /api/upload-avatar tạo cho ĐÚNG user này, ngược lại null. */
export function ownedAvatarKey(userId: string, url: string | null | undefined): string | null {
  if (!url) return null;
  const base = `${R2_PUBLIC_URL}/`;
  if (!url.startsWith(base)) return null;
  const key = url.slice(base.length);
  const prefix = `${AVATAR_FOLDER}/${userId}-`;
  return key.startsWith(prefix) && /^\d+\.(?:webp|jpe?g)$/.test(key.slice(prefix.length)) ? key : null;
}

/** Xoá ảnh cũ (best-effort: lỗi R2 chỉ ghi log, không làm hỏng thao tác chính). */
export async function deleteAvatarObject(key: string | null): Promise<void> {
  if (!key) return;
  try {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (err) {
    console.error("[avatar] xoá ảnh cũ trên R2 thất bại:", key, err);
  }
}

/** Cache Redis có kèm avatar (thành viên space, danh sách online) → làm mới ngay sau khi đổi ảnh. */
export async function invalidateAvatarCaches(): Promise<void> {
  await Promise.all([invalidateCache("spaceMembers:"), invalidateCache("users:online")]);
}
