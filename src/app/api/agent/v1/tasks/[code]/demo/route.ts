import { revalidatePath } from "next/cache";
import { agentRoute, readJson } from "@/lib/agent/api";
import { dropPendingDemo, postTaskDemo } from "@/lib/agent/demo";

// POST /api/agent/v1/tasks/KEY-12/demo { attachmentId, summary } — bot Tester gửi video demo (sau khi Tester ĐẠT) vào group chat của sản
// phẩm. attachmentId = id file video đã gắn vào việc (…/attachments/video-upload rồi video-complete — trả về `id`); summary ≤ 600 ký
// tự chữ thường (1–3 câu làm được gì, bỏ trống được). OS chọn group theo bảng ghép (Users → Agent AI → Group nhận demo), tự thêm bot
// vào group, đăng tin + video, rồi bình luận trên việc. Group đã có tin demo của việc → THAY video trong tin đó (không gửi tin thứ 2).
// Trả { channel: { id, name }, messageId, replaced }. 409 + lý do khi không có group nào khớp. Luật: lib/agent/demo-model.ts; server:
// lib/agent/demo.ts.
// `defer: true` (quy trình không có Tester — Dev quay thay): cùng kiểm (quyền sửa việc, video của chính việc, tải lên ≤ 3 ngày) nhưng
// CHƯA gửi — lưu / thay "demo chờ gửi" của việc, trả { deferred: true }. Gửi sau bằng …/demo/send-pending.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const result = await postTaskDemo(session, params.code, await readJson(request));
  if (!("deferred" in result)) revalidatePath("/spaces");
  return result;
});

// DELETE /api/agent/v1/tasks/KEY-12/demo — bỏ "demo chờ gửi" của việc (Dev vừa sửa theo góp ý mới → video đã quay là bản cũ). Cùng quyền
// (bot sửa được việc). Trả { dropped: boolean } (false = không có bản chờ).
export const DELETE = agentRoute<{ code: string }>(async ({ session, params }) => dropPendingDemo(session, params.code));
