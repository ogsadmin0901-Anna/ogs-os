import "server-only";
import { randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { r2, R2_BUCKET } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { rfc5987, type UploadResult } from "@/lib/upload-route";
import { contractText } from "@/lib/hr/hr-model";

// File đính kèm hợp đồng NV (OGS-13) — dữ liệu nhạy cảm. Tải lên qua cơ chế upload sẵn có (handleUpload — /api/upload-hr-contract,
// chỉ hr.manage). Key: `hr-contracts/<contractId>/<ms>-<32 hex ngẫu nhiên>-<tên an toàn>` — 128 bit ngẫu nhiên nên không đoán
// được dù bucket có domain công khai. App KHÔNG lưu / trả URL công khai: xem / tải qua /api/hr/contracts/<id>/file (kiểm quyền
// hr.manage hoặc chính chủ rồi ký URL GET ngắn hạn). Server-only.

const FOLDER = "hr-contracts";
const VIEW_URL_TTL_SECONDS = 5 * 60;
const KEY_TAIL_RE = /^\d{13}-[0-9a-f]{32}-[A-Za-z0-9._-]{1,120}$/;

export function contractObjectKey(contractId: string, safeName: string): string {
  return `${FOLDER}/${contractId}/${Date.now()}-${randomBytes(16).toString("hex")}-${safeName}`;
}

/** Key là file hợp đồng của ĐÚNG hợp đồng này (đúng dạng contractObjectKey sinh). */
export function isContractObjectKey(contractId: string, key: string | null | undefined): key is string {
  const prefix = `${FOLDER}/${contractId}/`;
  return !!key && key.startsWith(prefix) && KEY_TAIL_RE.test(key.slice(prefix.length));
}

/** Xoá object hợp đồng trên R2 (chỉ key đúng thư mục hr-contracts/). Lỗi chỉ ghi log. */
export async function deleteContractObject(key: string | null | undefined): Promise<void> {
  if (!key || !key.startsWith(`${FOLDER}/`)) return;
  await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err: unknown) => {
    console.error("[hr] không xoá được file hợp đồng", key, err);
  });
}

/** Sau khi tải file lên R2: gắn vào hợp đồng (thay file cũ), ghi lịch sử. Hợp đồng không còn → ActionError (route xoá object). */
export async function attachContractFile(actorUserId: string, contractId: string, file: UploadResult): Promise<void> {
  const previousKey = await db.$transaction(async (tx) => {
    const current = await tx.employeeContract.findUnique({ where: { id: contractId } });
    if (!current) throw new ActionError("Không tìm thấy hợp đồng");
    const updated = await tx.employeeContract.update({
      where: { id: contractId },
      data: { fileKey: file.key, fileName: file.fileName, fileSize: file.fileSize },
    });
    await tx.employeeHistory.create({
      data: {
        employeeId: current.employeeId,
        actorUserId,
        field: "Hợp đồng",
        oldValue: contractText(current),
        newValue: contractText(updated),
        isSensitive: true,
      },
    });
    return current.fileKey;
  });
  if (previousKey && previousKey !== file.key) await deleteContractObject(previousKey);
}

/** URL GET ngắn hạn để tải file hợp đồng (gọi SAU khi đã kiểm quyền). */
export async function presignContractFile(file: { key: string; fileName: string }): Promise<string> {
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET,
    Key: file.key,
    ResponseContentDisposition: `attachment; filename="${ascii}"; filename*=UTF-8''${rfc5987(file.fileName)}`,
    ResponseCacheControl: "private, no-store",
  });
  return getSignedUrl(r2Presigner, command, { expiresIn: VIEW_URL_TTL_SECONDS });
}
