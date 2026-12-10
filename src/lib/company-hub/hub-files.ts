import "server-only";
import { randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2, R2_BUCKET } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { rfc5987 } from "@/lib/upload-route";
import { isHubFileViewable } from "@/lib/company-hub/hub-model";

// File đính kèm Company Hub trên R2 (OGS-99). Tải lên: /api/upload-company-hub (cơ chế handleUpload như đính kèm task — cùng giới hạn
// cỡ / loại file). Khoá `company-hub/<người tải>/<ms>-<32 hex ngẫu nhiên>-<tên an toàn>` — không đoán được dù bucket có domain công
// khai; app KHÔNG trả URL công khai / khoá xuống trình duyệt: xem / tải qua /api/company-hub/files/<id> (kiểm quyền xem dòng cha rồi
// ký link GET 5 phút). Server-only.

const FOLDER = "company-hub";
const VIEW_URL_TTL_SECONDS = 5 * 60;

export function hubFileObjectKey(userId: string, safeName: string): string {
  return `${FOLDER}/${userId}/${Date.now()}-${randomBytes(16).toString("hex")}-${safeName}`;
}

/** Xoá object trên R2 (chỉ khoá trong thư mục company-hub/). Lỗi chỉ ghi log — dòng DB đã xoá nên file không còn xem được qua app. */
export async function deleteHubObjects(keys: readonly string[]): Promise<void> {
  for (const key of new Set(keys)) {
    if (!key.startsWith(`${FOLDER}/`)) continue;
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err: unknown) => {
      console.error("[company-hub] không xoá được file", key, err);
    });
  }
}

/** Link GET ngắn hạn (gọi SAU khi đã kiểm quyền). Ảnh / PDF mở xem ngay (inline) trừ khi `download`; loại khác luôn tải về. */
export async function presignHubFile(file: { fileKey: string; fileName: string; mimeType: string }, download: boolean): Promise<string> {
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const inline = !download && isHubFileViewable(file.mimeType);
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET,
    Key: file.fileKey,
    ResponseContentDisposition: inline ? "inline" : `attachment; filename="${ascii}"; filename*=UTF-8''${rfc5987(file.fileName)}`,
    ResponseCacheControl: "private, no-store",
  });
  return getSignedUrl(r2Presigner, command, { expiresIn: VIEW_URL_TTL_SECONDS });
}
