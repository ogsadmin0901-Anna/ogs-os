import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { getUserGrants } from "@/lib/rbac/can";
import { canManageHr } from "@/lib/hr/people-nav-model";
import { attachContractFile, contractObjectKey } from "@/lib/hr/contract-files";
import { DAILY_REPORT_TYPES, handleUpload } from "@/lib/upload-route";
import { getTranslations } from "next-intl/server";

// Tải file đính kèm hợp đồng NV (OGS-13) → R2 (form: file + contractId). Chỉ hr.manage (vai V6.3 cần thêm people.view — OGS-204).
// Key ngẫu nhiên trong hr-contracts/ (lib/hr/contract-files); route lưu luôn vào hợp đồng (thay file cũ) + ghi lịch sử. Xem / tải:
// /api/hr/contracts/<id>/file.
export async function POST(req: NextRequest) {
  const tlHrMsg = await getTranslations("common.hrMsg");
  return handleUpload(req, {
    entityField: "contractId",
    authorize: async (session, contractId) => {
      if (!canManageHr(await getUserGrants(session.user.id))) throw new ActionError(tlHrMsg("forbidden"));
      const id = assertId(contractId, "Mã hợp đồng");
      const contract = await db.employeeContract.findUnique({ where: { id }, select: { id: true } });
      if (!contract) throw new ActionError("Không tìm thấy hợp đồng");
      return contract.id;
    },
    objectKey: (contractId, safeName) => contractObjectKey(contractId, safeName),
    // Ảnh scan, PDF, Word / Excel, zip — như đính kèm báo cáo ngày.
    allowedTypes: DAILY_REPORT_TYPES,
    afterUpload: (session, contractId, result) => attachContractFile(session.user.id, contractId, result),
  });
}
