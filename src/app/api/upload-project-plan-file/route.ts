import { NextResponse, type NextRequest } from "next/server";
import { ActionError } from "@/lib/action-error";
import { ATTACHMENT_TYPES, entityObjectKey, handleUpload } from "@/lib/upload-route";
import { PLAN_FILE_MAX_BYTES, PlanFileError, xlsxToText } from "@/lib/projects/plan-file";
import { storePlanFile } from "@/lib/projects/plan-file-store";
import { assertCanEditProject } from "@/lib/projects/project-access";

const XLSX_MIME = ATTACHMENT_TYPES.xlsx;

// Tải File plan (.xlsx, ≤ 10 MB) của dự án → R2 (form: file + projectId). Quyền sửa dự án. Đọc file ra chữ ngay lúc tải
// (hỏng → 400) và lưu chữ + tóm tắt sheet vào DB — API agent đọc từ đó, không đọc lại file. Query `?replan=1` = người
// đồng ý "Lên plan lại": plan đang chờ duyệt / đã duyệt → can-sua kèm ghi chú. Tải file từ máy = bỏ link Google Sheets cũ.
export async function POST(req: NextRequest) {
  const replan = req.nextUrl.searchParams.get("replan") === "1";
  let parsed: ReturnType<typeof xlsxToText> | null = null;
  let replanDenied = false;
  const res = await handleUpload(req, {
    entityField: "projectId",
    authorize: async (session, projectId) => (await assertCanEditProject(session, projectId)).id,
    objectKey: entityObjectKey("project"),
    allowedTypes: { xlsx: XLSX_MIME },
    clientMimeTypes: [XLSX_MIME],
    maxBytes: PLAN_FILE_MAX_BYTES,
    validateFile: (buffer) => {
      try {
        parsed = xlsxToText(buffer);
      } catch (err) {
        if (err instanceof PlanFileError) throw new ActionError(err.message);
        console.error("[upload-project-plan-file] đọc xlsx lỗi:", err);
        throw new ActionError("Không đọc được file Excel này — kiểm tra file rồi tải lại");
      }
    },
    afterUpload: async (session, projectId, result) => {
      if (!parsed) throw new Error("thiếu nội dung file đã đọc");
      const file = { fileName: result.fileName, fileUrl: result.fileUrl, fileSize: result.fileSize, sourceUrl: null };
      ({ replanDenied } = await storePlanFile(session, projectId, file, parsed, replan));
    },
  });
  // Có file nhưng người tải không được cho lên plan lại → báo để giao diện nói rõ (plan giữ nguyên).
  if (!res.ok || !replanDenied) return res;
  return NextResponse.json({ ...(await res.json()), replanDenied: true });
}
