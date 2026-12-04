import type { NextRequest } from "next/server";
import { ActionError } from "@/lib/action-error";
import { FEEDBACK_UPLOAD_DRAFT } from "@/lib/rich-media";
import { ATTACHMENT_TYPES, handleUpload } from "@/lib/upload-route";

// Upload ảnh / tệp dán vào mô tả phản hồi (bảng Feedback — OGS-8) → R2 (form: file + draft = "draft"), trả metadata để trình soạn thảo
// chèn vào nội dung. Dùng được lúc phản hồi CHƯA tạo (nút tròn góc màn hình, nút Add) và khi sửa trên bảng → không gắn thực thể nào:
// chỉ cần đăng nhập (kể cả người ngoài space — gửi phản hồi không cần là thành viên). Cùng giới hạn loại / dung lượng / tần suất như
// đính kèm việc. Key: feedback/<userId>/<ms>-<tên>. Bấm Hủy sau khi dán → file bị bỏ lại trên kho (chấp nhận — spec OGS-8).
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "draft",
    authorize: async (session, draft) => {
      if (draft !== FEEDBACK_UPLOAD_DRAFT) throw new ActionError("Dữ liệu upload không hợp lệ");
      return session.user.id;
    },
    objectKey: (userId, safeName) => `feedback/${userId}/${Date.now()}-${safeName}`,
    allowedTypes: ATTACHMENT_TYPES,
  });
}
