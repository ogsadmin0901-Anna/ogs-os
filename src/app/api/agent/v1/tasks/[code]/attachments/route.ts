import { revalidatePath } from "next/cache";
import { agentRoute, AgentApiError } from "@/lib/agent/api";
import { editableRef, resolveTaskRef } from "@/lib/agent/task-ref";
import { assertWorkItemAccess } from "@/lib/authz";
import { db } from "@/lib/db";
import { ATTACHMENT_TYPES, entityObjectKey, handleUpload, type UploadResult } from "@/lib/upload-route";

// POST /api/agent/v1/tasks/KEY-12/attachments (multipart: file) — bot gắn file vào task, vd video quay màn hình máy ảo lúc test
// (bot Android). Cùng luật với /api/upload-work-item: quyền SỬA task, ≤ 25 MB (video lớn hơn → …/attachments/video-upload), đuôi trong allow-list, lưu R2 `tasks/<id>-<ms>-<tên>`,
// tạo dòng Attachment (người tải lên = bot). Video mp4 / mov / webm đúng định dạng phát được ngay trên trình duyệt.
// Trả { data: { fileUrl, fileName, fileSize, mimeType } } — bot dán fileUrl vào bình luận cho người tạo US xem.
// Mã subtask: file lưu vào việc cha (bảng attachment không có subtask); quyền = sửa được subtask (sửa việc cha, hoặc subtask của mình).
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const ref = await resolveTaskRef(session, params.code);
  const res = await handleUpload(request, {
    entityField: "workItemId",
    entityId: ref.kind === "subtask" ? ref.parentId : ref.id,
    authorize: async (s, id) => {
      if (ref.kind === "workItem") return (await assertWorkItemAccess(s, id, "edit")).id;
      await editableRef(s, ref);
      return ref.parentId;
    },
    objectKey: entityObjectKey("workItem"),
    allowedTypes: ATTACHMENT_TYPES,
    inlineVideo: true,
    afterUpload: async (s, id, file) => {
      await db.attachment.create({
        data: {
          workItemId: id,
          fileName: file.fileName,
          fileUrl: file.fileUrl,
          fileSize: file.fileSize,
          mimeType: file.mimeType,
          uploadedById: s.user.id,
        },
      });
    },
  });
  const body = (await res.json()) as UploadResult & { error?: string };
  if (!res.ok) throw new AgentApiError(res.status, body.error ?? "Tải file lỗi");
  revalidatePath("/spaces");
  return { fileUrl: body.fileUrl, fileName: body.fileName, fileSize: body.fileSize, mimeType: body.mimeType };
});
