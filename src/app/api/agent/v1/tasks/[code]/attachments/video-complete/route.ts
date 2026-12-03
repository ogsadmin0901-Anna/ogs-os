import { revalidatePath } from "next/cache";
import { agentRoute, readJson } from "@/lib/agent/api";
import { completeTaskVideo } from "@/lib/agent/video-upload";

// POST /api/agent/v1/tasks/KEY-12/attachments/video-complete { key, fileName } — sau khi PUT xong video theo vé của …/video-upload:
// OS HEAD lại object (đúng bot, đúng loại, ≤ 500 MB) + kiểm chữ ký webm / mp4 rồi mới gắn vào việc (bảng Attachment, người tải = bot).
// Gọi lại cùng key → trả đính kèm đã có. Trả { id, fileUrl, fileName, fileSize, mimeType } — bot dán fileUrl vào bình luận (link
// .webm / .mp4 trên kho media hiện thành trình phát video — lib/agent/markdown.ts); id = attachmentId khi gửi demo (…/tasks/<mã>/demo).
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const video = await completeTaskVideo(session, params.code, await readJson(request));
  revalidatePath("/spaces");
  return video;
});
