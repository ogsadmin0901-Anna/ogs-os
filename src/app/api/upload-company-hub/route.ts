import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { hubFileObjectKey } from "@/lib/company-hub/hub-files";
import { getHubT } from "@/lib/company-hub/hub-locale";
import { createPendingHubFile } from "@/lib/company-hub/hub-store";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";

// Tải file đính kèm Company Hub (OGS-99) → R2 (form: file + draft = "draft"). Chỉ companyHub.manage. Dùng được cả khi dòng CHƯA tạo
// (form Thêm): route ghi 1 dòng hub_file chưa gắn dòng nào (người tải = người gọi); lưu form mới gắn vào dòng (hub-store syncFiles).
// Cùng giới hạn loại / dung lượng / tần suất như đính kèm task. Khoá: company-hub/<userId>/<ms>-<32 hex>-<tên> (lib/company-hub/hub-files).
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "draft",
    authorize: async (session, draft) => {
      if (draft !== "draft") throw new ActionError((await getHubT()).t("errors.invalid"));
      const viewer = await hubViewerOf(session.user.id);
      if (!viewer.canManage) throw new ActionError((await getHubT()).t("errors.forbidden"));
      return session.user.id;
    },
    objectKey: (userId, safeName) => hubFileObjectKey(userId, safeName),
    allowedTypes: ATTACHMENT_TYPES,
    afterUpload: async (session, _userId, result) => {
      await createPendingHubFile(db, await hubViewerOf(session.user.id), result);
    },
  });
}
