import "server-only";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import type { UploadRouteSpec } from "@/lib/upload-route";
import { isAdminUser } from "@/lib/rbac/can";
import {
  APPEARANCE_ADMIN_ONLY,
  LOGO_FOLDER,
  LOGO_MAX_BYTES,
  LOGO_UPLOAD_TYPES,
  svgLogoError,
} from "@/lib/branding-model";

// /api/upload-app-logo (OGS-9): logo ứng dụng → R2 `app-logo/<ms>.<png|svg>`. Chỉ admin hệ thống. PNG kiểm magic bytes (upload-route);
// SVG phải là ảnh SVG không có mã chạy (svgLogoError) và luôn trả kèm Content-Disposition: attachment (upload-route) — mở thẳng link
// không chạy được như trang web.

/** Giá trị field `target` của form (chỉ có 1 bộ cài đặt chung). */
export const APP_LOGO_TARGET = "app";

async function authorizeAdmin(session: AuthSession, target: string): Promise<string> {
  if (!(await isAdminUser(session.user.id))) throw new ActionError(APPEARANCE_ADMIN_ONLY);
  if (target !== APP_LOGO_TARGET) throw new ActionError("Dữ liệu upload không hợp lệ");
  return APP_LOGO_TARGET;
}

function validateLogo(buffer: Buffer): void {
  // PNG đã kiểm magic bytes; còn lại chỉ có SVG (văn bản).
  if (buffer.subarray(0, 4).toString("latin1") === "\x89PNG") return;
  const error = svgLogoError(buffer.toString("utf8"));
  if (error) throw new ActionError(error);
}

export const APP_LOGO_UPLOAD_SPEC: UploadRouteSpec = {
  entityField: "target",
  authorize: authorizeAdmin,
  objectKey: (_target, safeName) => `${LOGO_FOLDER}/${Date.now()}.${safeName.slice(safeName.lastIndexOf(".") + 1).toLowerCase()}`,
  allowedTypes: LOGO_UPLOAD_TYPES,
  maxBytes: LOGO_MAX_BYTES,
  validateFile: validateLogo,
};
