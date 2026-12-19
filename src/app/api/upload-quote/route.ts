import type { NextRequest } from "next/server";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";
import { assertCanUploadQuoteFile } from "@/lib/quotes/quote-server";
import { quoteUploadKeyPrefix } from "@/lib/quotes/quote-model";

// Upload file báo giá / file bằng chứng khách xác nhận (OGS-176) → R2 (form: file + brandId). Cần được soạn báo giá (CEO, Quản lý, Nhân viên
// của nhóm khách) hoặc lưu xác nhận (CEO, Quản lý) cho khách của nhãn. Key: quotes/<brandId>-<ms>-<tên> — API báo giá chỉ nhận file kho
// của ĐÚNG nhãn đó (cleanQuoteFileUrl).
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "brandId",
    authorize: assertCanUploadQuoteFile,
    objectKey: (brandId, safeName) => `${quoteUploadKeyPrefix(brandId)}${Date.now()}-${safeName}`,
    allowedTypes: ATTACHMENT_TYPES,
  });
}
