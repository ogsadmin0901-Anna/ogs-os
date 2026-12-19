import type { NextRequest } from "next/server";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";
import { assertCanUploadAnnexFile } from "@/lib/annexes/annex-server";
import { annexUploadKeyPrefix } from "@/lib/annexes/annex-model";

// Upload file phụ lục V6.3 (bản final + bản hai bên ký — OGS-177) → R2 (form: file + annexId). Cần quyền Finance (finance.manage) hoặc CEO.
// Key: annexes/<annexId>-<ms>-<tên> — API phụ lục chỉ nhận file kho của ĐÚNG phụ lục đó (cleanSignFileUrl).
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "annexId",
    authorize: assertCanUploadAnnexFile,
    objectKey: (annexId, safeName) => `${annexUploadKeyPrefix(annexId)}${Date.now()}-${safeName}`,
    allowedTypes: ATTACHMENT_TYPES,
  });
}
