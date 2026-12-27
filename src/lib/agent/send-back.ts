import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { codeApprovalOwners } from "@/lib/agent/code-review";
import { canApproveCode } from "@/lib/agent/code-review-rule";
import { htmlToText } from "@/lib/agent/markdown";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { directRoleOf, isDevRole } from "@/lib/agent/direct-work-model";
import type { AgentRole } from "@/lib/agent/pending";
import { approverIdsOf, parseSendBackBody, sendBackBlock, sendBackCallerBlock } from "@/lib/agent/send-back-model";
import { DONE_REOPEN_MESSAGE } from "@/lib/agent/done-guard-model";
import { workflowForRef } from "@/lib/agent/workflow";
import { advanceRoleOf, stepBotOf } from "@/lib/agent/workflow-flow-model";
import { aiStateEnteredAt, editableRef, lockRef, logActivity, readAiState, readAiStep, resolveTaskRef, writeAiState, writeAiStep } from "@/lib/agent/task-ref";
import { commentScope, type TaskRef } from "@/lib/agent/task-ref-model";

// OGS-314: việc đã Xong (status DONE) → KHÔNG mở lại, trả 409 DONE_REOPEN_MESSAGE (chỉ người mở lại bằng tay: "Yêu cầu sửa tiếp", bỏ tick).
// POST /api/agent/v1/tasks/KEY-12/send-back { commentId } — Agent PO trả Dev sửa tiếp theo bình luận THƯỜNG của người ở "Chờ duyệt code" /
// "Xong" (kể cả việc người đã đóng tay), hoặc agent kiểm cuối lượt kiểm (Review / UI-UX / Tester / bước agent tự thêm) thấy người yêu cầu
// sửa: cùng kết quả nút Góp ý / Yêu cầu sửa tiếp (src/actions/code-review.ts) — về ai:dang-code, việc
// DONE mở lại Đang làm, lịch sử ghi tên NGƯỜI viết bình luận (không thêm bình luận: bình luận của người chính là góp ý Dev đọc). Người
// viết không bấm được nút (canApproveCode) → không đổi gì, trả { sent: false, approvers } để bot @nhắc người bấm được. Bot gọi phải là bot
// làm bước (sendBackCallerBlock — 403); người viết còn làm việc; mỗi bình luận dùng được 1 lần (phải mới hơn lúc vào bước). Luật:
// send-back-model.ts.

/** Field lịch sử việc khi đổi trạng thái AI (như transitionTask / code-review.ts). */
const AI_STATE_FIELD = "aiState";

/**
 * Việc DONE mở lại Đang làm (nút "Yêu cầu sửa tiếp" của NGƯỜI — OGS-314: agent không gọi hàm này nữa, máy không mở lại việc Xong) + lịch sử "status" như người
 * kéo thẻ. Work item + 1 lần mở lại (reopenCount); subtask (không có reopenCount) → % về null (tính lại theo trạng thái). Không DONE →
 * không đổi. Trả true khi đã mở lại.
 */
export async function reopenDoneItem(tx: Prisma.TransactionClient, ref: TaskRef, userId: string): Promise<boolean> {
  const where = { id: ref.id, status: "DONE" } as const;
  const { count } =
    ref.kind === "subtask"
      ? await tx.subtask.updateMany({ where, data: { status: "IN_PROGRESS", progress: null } })
      : await tx.workItem.updateMany({ where, data: { status: "IN_PROGRESS", reopenCount: { increment: 1 } } });
  if (count === 0) return false;
  await logActivity(tx, ref, userId, "status", "DONE", "IN_PROGRESS");
  return true;
}

/** Trạng thái việc / subtask (đọc trong giao dịch đã khoá dòng). */
export async function readWorkStatus(tx: Prisma.TransactionClient, ref: TaskRef): Promise<string> {
  const row =
    ref.kind === "subtask"
      ? await tx.subtask.findUniqueOrThrow({ where: { id: ref.id }, select: { status: true } })
      : await tx.workItem.findUniqueOrThrow({ where: { id: ref.id }, select: { status: true } });
  return row.status;
}

interface Person {
  username: string;
  name: string;
}

export type SendBackResult =
  | { code: string; sent: true; from: AiState; to: AiState; status: string; reopened: boolean; author: Person }
  | { code: string; sent: false; reason: "not-approver"; author: Person; approvers: Person[] };

/** Work item luật duyệt tính trên (subtask → việc cha) + id subtask. */
async function approvalItemOf(ref: TaskRef): Promise<{ item: { id: string; reporterId: string | null }; subtaskId?: string }> {
  const itemId = ref.kind === "subtask" ? ref.parentId : ref.id;
  const row = await db.workItem.findUnique({ where: { id: itemId }, select: { id: true, reporterId: true } });
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  return { item: row, ...(ref.kind === "subtask" && { subtaskId: ref.id }) };
}

/** Người (đang làm việc) theo id, giữ thứ tự. */
async function peopleOf(ids: readonly string[]): Promise<Person[]> {
  if (ids.length === 0) return [];
  const rows = await db.user.findMany({
    where: { id: { in: [...ids] }, locked: false, agentTokens: { none: {} } },
    select: { id: true, username: true, name: true },
  });
  return ids.flatMap((id) => rows.filter((r) => r.id === id).map((r) => ({ username: r.username, name: r.name })));
}

/** Vai của bot theo hồ sơ vai (agent_role_profile) — bot chưa báo hồ sơ nào → []. */
async function callerRoles(tx: Prisma.TransactionClient, botId: string): Promise<AgentRole[]> {
  const profiles = await tx.agentRoleProfile.findMany({ where: { userId: botId }, select: { role: true } });
  return profiles.flatMap((p) => {
    const role = isDevRole(p.role) ? "dev" : directRoleOf(p.role);
    return role ? [role] : [];
  });
}

export async function sendBackFromComment(
  session: AuthzSession,
  code: string,
  body: Record<string, unknown>,
  opts: { canPlan: boolean },
): Promise<SendBackResult> {
  const parsed = parseSendBackBody(body);
  if ("error" in parsed) throw new AgentApiError(400, parsed.error);
  const found = await resolveTaskRef(session, code);
  const { spaceId } = await editableRef(session, found);
  const ref: TaskRef = { ...found, spaceId };
  const comment = await db.comment.findFirst({
    where: { id: parsed.commentId, ...commentScope(ref) },
    select: {
      content: true,
      createdAt: true,
      author: { select: { id: true, username: true, name: true, role: true, locked: true, agentTokens: { select: { id: true }, take: 1 } } },
    },
  });
  const { item, subtaskId } = await approvalItemOf(ref);
  const owners = await codeApprovalOwners(item, subtaskId);
  const author: Person | null = comment ? { username: comment.author.username, name: comment.author.name } : null;
  // Người viết bấm được nút không (cùng luật Duyệt code / Góp ý / Yêu cầu sửa tiếp; bot không bao giờ).
  const allowed =
    !!comment &&
    canApproveCode({ ...owners, userId: comment.author.id, isSystemAdmin: comment.author.role === "ADMIN", isBot: comment.author.agentTokens.length > 0 });

  const result = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await lockRef(tx, ref);
    const [current, enteredAt, pointer] = await Promise.all([readAiState(tx, ref), aiStateEnteredAt(tx, ref), readAiStep(tx, ref)]);
    const block = sendBackBlock({
      state: current,
      comment: comment && {
        authorIsBot: comment.author.agentTokens.length > 0,
        authorLocked: comment.author.locked,
        text: htmlToText(comment.content),
        createdAt: comment.createdAt,
      },
      enteredAt,
    });
    if (block) throw new AgentApiError(block.status, block.message);
    // Bot gọi phải là bot làm bước này (PO ở Chờ duyệt code / Xong; đúng vai + đúng bot được giao ở bước kiểm) — không "mượn tay" bình luận người duyệt.
    if (current) {
      const wf = await workflowForRef(tx, ref);
      const denied = sendBackCallerBlock(
        current,
        { callerId: session.user.id, roles: await callerRoles(tx, session.user.id), canPlan: opts.canPlan },
        { stepRole: advanceRoleOf(wf, current, pointer), stepBotId: stepBotOf(wf, current, pointer) },
      );
      if (denied) throw new AgentApiError(403, denied);
    }
    // OGS-314: việc đã Xong → agent không mở lại (kể cả người duyệt viết góp ý): không đổi gì, 409 — PO trả lời trên việc, nhờ người bấm
    // "Yêu cầu sửa tiếp" hoặc bỏ tick. Việc đang Chờ duyệt code (chưa Xong) vẫn trả Dev như cũ.
    const before = await readWorkStatus(tx, ref);
    if (before === "DONE") throw new AgentApiError(409, DONE_REOPEN_MESSAGE);
    if (!allowed || !comment || !current) return null;
    const actorId = comment.author.id;
    // Như nút: bỏ con trỏ bước tự thêm, về Đang code, lịch sử ghi tên người viết bình luận. Việc Xong đã chặn ở trên → không mở lại.
    await writeAiStep(tx, ref, actorId, pointer, null);
    await writeAiState(tx, ref, AI_STATES.CODING);
    await logActivity(tx, ref, actorId, AI_STATE_FIELD, current, AI_STATES.CODING);
    return { from: current, status: before, reopened: false };
  });
  if (!author) throw new AgentApiError(400, "Không thấy bình luận này trên việc");
  if (!result) return { code, sent: false, reason: "not-approver", author, approvers: await peopleOf(approverIdsOf(owners)) };
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return { code, sent: true, from: result.from, to: AI_STATES.CODING, status: result.status, reopened: result.reopened, author };
}
