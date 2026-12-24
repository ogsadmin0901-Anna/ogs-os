import type { NextRequest } from "next/server";
import { handleUpload } from "@/lib/upload-route";
import { assertCanAddBrandLogo } from "@/lib/crm/clients-screen-server";
import { brandLogoKeyPrefix } from "@/lib/crm/clients-create-model";

// Logo nhãn ở màn Tạo Nhãn hàng (W19 — OGS-247) → R2 (form: file + customerId). Chỉ CEO / Commercial Manager, khách cha trong phạm vi xem.
// Ảnh PNG / JPG / WebP ≤ 2 MB. Key: brand-logos/<customerId>-<ms>-<tên> — action tạo nhãn chỉ nhận logo đúng tiền tố của khách cha
// (cleanBrandLogoUrl). Route chỉ tải file lên và trả URL; lưu vào nhãn khi bấm "Lưu nhãn".
const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as const;

export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "customerId",
    authorize: assertCanAddBrandLogo,
    objectKey: (customerId, safeName) => `${brandLogoKeyPrefix(customerId)}${Date.now()}-${safeName}`,
    allowedTypes: LOGO_TYPES,
    maxBytes: 2 * 1024 * 1024,
  });
}
