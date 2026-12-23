import type { NextRequest } from "next/server";
import { handleUpload } from "@/lib/upload-route";
import { assertCanEditBrandBrief } from "@/lib/crm/brand-brief-server";
import { briefLogoKeyPrefix } from "@/lib/crm/brand-brief-model";

// Logo nhãn cho Theme theo Brand của Brief đề xuất (OGS-199) → R2 (form: file + brandId). Cần sửa được brief của Nhãn (CEO / Commercial
// Manager / Commercial Staff mở được khách). Ảnh PNG / JPG / WebP ≤ 2 MB. Key: brand-briefs/<brandId>-<ms>-<tên> — API brief chỉ nhận logo
// đúng tiền tố của Nhãn đó. Route chỉ tải file lên và trả URL; lưu vào brief khi người dùng bấm Lưu.
const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as const;

export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "brandId",
    authorize: assertCanEditBrandBrief,
    objectKey: (brandId, safeName) => `${briefLogoKeyPrefix(brandId)}${Date.now()}-${safeName}`,
    allowedTypes: LOGO_TYPES,
    maxBytes: 2 * 1024 * 1024,
  });
}
