import type { NextRequest } from "next/server";
import { handleUpload } from "@/lib/upload-route";
import { AVATAR_UPLOAD_SPEC } from "@/lib/avatar-upload";

// Ảnh đại diện (form: file + userId) → R2 `avatars/<userId>-<ms>.webp`, lưu User.avatarUrl, xoá ảnh cũ của chính user đó.
// Chỉ đổi ảnh của CHÍNH mình (trang /profile) — quản lý user chưa cần đổi ảnh hộ nên không mở cho ADMIN.
// Client đã cắt vuông + nén 512×512 (≤ 2MB); server vẫn kiểm: phiên còn hiệu lực (401), rate limit (429),
// dung lượng ≤ 2MB (413), đuôi webp/jpg + đúng magic bytes (415). Logic: src/lib/avatar-upload.ts.

export async function POST(req: NextRequest) {
  return handleUpload(req, AVATAR_UPLOAD_SPEC);
}
