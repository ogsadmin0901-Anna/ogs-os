// OGS-314 — việc đã Xong (DONE) chỉ NGƯỜI mở lại bằng tay (bỏ tick, Hoàn tác, sửa trạng thái trên Ogs OS, nút "Yêu cầu sửa tiếp"). Agent, API
// cho agent, MCP, job nền / automation KHÔNG được đổi việc Xong về trạng thái mở. THUẦN — test: done-guard-model.test.ts.
// Không chặn bên trong reopenDoneItem (src/lib/agent/send-back.ts) vì nút "Yêu cầu sửa tiếp" của người (src/actions/code-review.ts) cũng gọi
// hàm đó — chặn ở từng chỗ máy gọi: send-back.ts (PO trả Dev theo bình luận), tasks.ts applyBotTransition (làm tiếp sau "Cần người"),
// PATCH /api/agent/v1/tasks/<mã> (task-write.ts), công cụ MCP update_task (src/lib/mcp/tools.ts), automation set_status
// (src/lib/enterprise-engine.ts).

/** Trạng thái "mở" = chưa đóng (không phải Xong / Hủy). */
export function isOpenWorkStatus(status: string | null | undefined): boolean {
  return !!status && status !== "DONE" && status !== "CANCELLED";
}

/** Đổi `from` → `to` có phải mở lại việc Xong không. */
export function isDoneReopen(from: string | null | undefined, to: string | null | undefined): boolean {
  return from === "DONE" && isOpenWorkStatus(to);
}

/** Câu báo khi máy (agent / API / MCP) định mở lại việc Xong — nói rõ người phải làm gì. */
export const DONE_REOPEN_MESSAGE =
  'Việc đã Xong — agent / API / MCP không được mở lại việc đã Xong (chỉ người mở lại bằng tay). Trả lời trên việc và nhờ người phụ trách bấm "Yêu cầu sửa tiếp" hoặc bỏ tick trên Ogs OS.';

/** Lý do chặn (409) khi máy đổi `from` → `to`; null = được. */
export function doneReopenBlock(from: string | null | undefined, to: string | null | undefined): string | null {
  return isDoneReopen(from, to) ? DONE_REOPEN_MESSAGE : null;
}
