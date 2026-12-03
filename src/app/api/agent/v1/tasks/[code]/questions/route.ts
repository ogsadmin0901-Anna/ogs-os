import { agentRoute, readJson } from "@/lib/agent/api";
import { postTaskQuestions } from "@/lib/agent/questions";

// POST /api/agent/v1/tasks/KEY-12/questions { intro?, heading?, mention?: [username], questions: [{ title, context?, options: [..],
// recommended?: số thứ tự phương án đề xuất (0 = đầu tiên), allowOther?: true }] } — câu hỏi người BẤM CHỌN trên trang task.
// Trả lời được đăng thành bình luận của người trả lời; GET /tasks/KEY-12 trả kèm `question` (câu hỏi + đáp án đã chọn).
export const POST = agentRoute<{ code: string }>(async ({ session, request, params }) => {
  return postTaskQuestions(session, params.code, await readJson(request));
});
