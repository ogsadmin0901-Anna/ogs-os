import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { takeoverTask } from "@/lib/agent/dev-takeover";

// POST /api/agent/v1/tasks/KEY-12/takeover { from: "<username bot Dev đang được giao>" } — bot Dev RẢNH nhận thay việc CHƯA bắt đầu
// (chưa có trạng thái AI, chưa Xong) đang giao cho bot Dev BẬN `from`. Work item lẫn subtask. Bot gọi / `from` không phải bot Dev →
// 403; người làm hiện tại khác `from` (bot khác đã nhận thay / người đổi), việc đã bắt đầu / đã Xong, không thấy việc → 409 (không
// 404: bộ chạy hiểu 404 / 405 là OS chưa có route này). Trả { code, assignee, from }.
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  return takeoverTask(session, params.code, requireString(body, "from"));
});
