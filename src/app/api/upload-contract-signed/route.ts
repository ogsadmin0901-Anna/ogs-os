import type { NextRequest } from "next/server";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";
import { assertCanUploadContractSigned } from "@/lib/annexes/annex-server";
import { contractSignedKeyPrefix } from "@/lib/annexes/annex-model";

// Upload file hợp đồng hai bên ký (OGS-177) → R2 (form: file + contractId). Cần quyền Finance (finance.manage) hoặc CEO.
// Key: contracts-signed/<contractId>-<ms>-<tên> — chỉ nhận file kho của ĐÚNG hợp đồng đó (cleanSignFileUrl).
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "contractId",
    authorize: assertCanUploadContractSigned,
    objectKey: (contractId, safeName) => `${contractSignedKeyPrefix(contractId)}${Date.now()}-${safeName}`,
    allowedTypes: ATTACHMENT_TYPES,
  });
}
