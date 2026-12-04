import type { NextRequest } from "next/server";
import { handleUpload } from "@/lib/upload-route";
import { APP_LOGO_UPLOAD_SPEC } from "@/lib/app-logo-upload";

// Logo ứng dụng (Cài đặt giao diện — OGS-9). Form: file + target=app. Chỉ admin hệ thống. PNG / SVG ≤ 1 MB → R2 `app-logo/<ms>.<đuôi>`.
// Route chỉ tải file lên và trả URL; lưu vào cài đặt khi admin bấm Lưu (saveAppearanceSettings — src/actions/app-settings.ts).

export async function POST(req: NextRequest) {
  return handleUpload(req, APP_LOGO_UPLOAD_SPEC);
}
