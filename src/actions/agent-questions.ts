"use server";

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId, assertWorkItemAccess, canAccessSpace, spaceDeniedMessage } from "@/lib/authz";
import { addComment } from "@/actions/comments";
import { answersToHtml, parseAnswers, readStoredPayload } from "@/lib/agent/question-format";

// Người trả lời bộ câu hỏi có lựa chọn của bot AI (AgentQuestion — lib/agent/questions.ts) bằng cách bấm chọn trên trang task.
// Quyền: xem được task + "comment.create" của space (như viết bình luận). Trả lời 1 lần: lưu đáp án + đăng 1 bình luận của chính
// người trả lời (AI đọc bình luận đó; người theo dõi nhận thông báo như bình luận thường). Muốn đổi ý → viết bình luận.
// Câu hỏi trên bình luận subtask (subtask giao thẳng cho bot): quyền theo việc cha, câu trả lời đăng vào chính subtask đó.

const ANSWER_HEADING = "Trả lời câu hỏi của AI";

export async function answerAgentQuestion(questionId: string, answers: unknown) {
  const session = await requireAuth();
  const id = assertId(questionId, "Mã câu hỏi");
  const question = await db.agentQuestion.findUnique({
    where: { id },
    select: {
      id: true,
      payload: true,
      answeredAt: true,
      comment: { select: { workItemId: true, subtaskId: true, subtask: { select: { workItemId: true } } } },
    },
  });
  const subtaskId = question?.comment.subtaskId ?? null;
  const workItemId = question?.comment.workItemId ?? question?.comment.subtask?.workItemId;
  if (!question || !workItemId) throw new ActionError("Câu hỏi không tồn tại hoặc đã bị xoá");
  const item = await assertWorkItemAccess(session, workItemId, "read");
  if (item.spaceId && !(await canAccessSpace(session, item.spaceId, "comment.create"))) {
    throw new ActionError(spaceDeniedMessage("comment.create"));
  }
  if (question.answeredAt) throw new ActionError("Câu hỏi này đã có người trả lời — muốn đổi ý thì viết bình luận");

  const payload = readStoredPayload(question.payload);
  if (!payload) throw new ActionError("Dữ liệu câu hỏi bị hỏng — trả lời bằng bình luận");
  let parsed;
  try {
    parsed = parseAnswers(payload, answers);
  } catch (err) {
    throw new ActionError(err instanceof Error ? err.message : "Câu trả lời không hợp lệ");
  }

  // Khoá "trả lời 1 lần": 2 người bấm cùng lúc → chỉ 1 người ghi được.
  const claimed = await db.agentQuestion.updateMany({
    where: { id: question.id, answeredAt: null },
    data: { answers: parsed as unknown as Prisma.InputJsonValue, answeredById: session.user.id, answeredAt: new Date() },
  });
  if (claimed.count === 0) throw new ActionError("Câu hỏi này vừa có người trả lời — tải lại trang để xem");

  try {
    await addComment({ content: answersToHtml(payload, parsed, ANSWER_HEADING), ...(subtaskId ? { subtaskId } : { workItemId }) });
  } catch (err) {
    // Không đăng được bình luận (vd mất quyền giữa chừng) → nhả khoá để trả lời lại được, không mất câu trả lời "ngầm".
    await db.agentQuestion.update({ where: { id: question.id }, data: { answers: Prisma.DbNull, answeredById: null, answeredAt: null } });
    throw err;
  }
  return { answeredAt: new Date().toISOString() };
}
