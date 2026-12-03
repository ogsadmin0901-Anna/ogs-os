import { revalidatePath } from "next/cache";
import { agentRoute } from "@/lib/agent/api";
import { sendPendingDemo } from "@/lib/agent/demo";

// POST /api/agent/v1/tasks/KEY-12/demo/send-pending (body bỏ trống) — quy trình KHÔNG có Tester: gửi demo Dev đã lưu chờ (…/demo
// { defer: true }) khi Review duyệt code ĐẠT (bot Review gọi) hoặc Dev gộp code xong nếu quy trình không có Review (bot Dev gọi). Cùng
// quyền (bot SỬA được việc), cùng chọn group + thay video trong tin demo cũ + chép video + thành viên tạm như …/demo; gửi xong xoá bản chờ.
// Trả { channel: { id, name }, messageId, replaced }. 404 "Không có demo chờ gửi" (đã gửi / chưa quay → bỏ qua im lặng); 404 + lý do khi
// bản chờ quá 3 ngày hoặc video không còn (bản chờ bị xoá); 409 khi không có group (bản chờ bị xoá).
// Server: lib/agent/demo.ts; luật: lib/agent/demo-model.ts.
export const POST = agentRoute<{ code: string }>(async ({ session, params }) => {
  const posted = await sendPendingDemo(session, params.code);
  revalidatePath("/spaces");
  return posted;
});
