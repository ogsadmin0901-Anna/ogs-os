import type { NextRequest } from "next/server";
import { ActionError } from "@/lib/action-error";
import { handleUpload } from "@/lib/upload-route";
import { EVIDENCE_TYPES } from "@/lib/attendance/attendance-correction-model";
import { authorizeEvidenceUpload, evidenceObjectKey, recordEvidence } from "@/lib/attendance/attendance-evidence-server";

// Tải file bằng chứng chấm công (OGS-423) → R2 (form: file + scope = "attendance"). Chỉ ảnh jpg / png hoặc PDF (đuôi + nội dung file được
// kiểm — sai → 415, không lưu). Người có hồ sơ nhân viên; key ngẫu nhiên attendance-evidence/<userId>/… (lib/attendance/attendance-evidence-
// server). Trả { key, fileName, fileSize, … } — gửi `key` kèm phiếu OT / đề nghị chỉnh công để gắn (tối đa 5 file / phiếu). Xem:
// /api/v1/attendance/evidence/<id>.
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "scope",
    authorize: async (session, scope) => {
      if (scope !== "attendance") throw new ActionError("scope");
      return authorizeEvidenceUpload(session.user.id);
    },
    objectKey: (userId, safeName) => evidenceObjectKey(userId, safeName),
    allowedTypes: EVIDENCE_TYPES,
    afterUpload: (_session, userId, result) => recordEvidence(userId, result),
  });
}
