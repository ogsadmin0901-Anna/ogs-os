import type { NextRequest } from "next/server";
import { mobileRoute } from "@/lib/mobile/api";
import { removeMobileAvatar } from "@/lib/mobile/profile";
import { AVATAR_UPLOAD_SPEC } from "@/lib/avatar-upload";
import { handleUpload } from "@/lib/upload-route";

// POST /api/mobile/v1/me/avatar — tải ảnh đại diện (multipart: file + userId, ≤ 2MB, webp/jpg). Middleware chặn
// /api/upload-avatar với token app nên app dùng route này; handleUpload truyền req cho getActiveRouteSession (nhận Bearer).
// Thành công: 200 { fileUrl, key, fileName, fileSize, mimeType }; lỗi: { error } (401/413/415/429...).
// DELETE /api/mobile/v1/me/avatar — gỡ ảnh đại diện.
export const dynamic = "force-dynamic";

export const POST = (req: NextRequest) => handleUpload(req, AVATAR_UPLOAD_SPEC);

export const DELETE = mobileRoute(async () => removeMobileAvatar());
