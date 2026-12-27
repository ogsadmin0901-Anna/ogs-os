import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { directRoleOf } from "@/lib/agent/direct-work-model";
import { editableRef, lockRef, readAiState, readAiStep, resolveTaskRef } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { applyBotTransition, assertStepBot, notifyAfterTransition, stepRef } from "@/lib/agent/tasks";
import { workflowForRef } from "@/lib/agent/workflow";
import type { EffectiveWorkflow } from "@/lib/agent/workflow-model";
import {
  ADVANCE_FROM,
  advanceRoleOf,
  botMayLeave,
  isPointerState,
  nextTarget,
  parseAdvanceBody,
  skipComment,
  sourceStepId,
} from "@/lib/agent/workflow-flow-model";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// POST /api/agent/v1/tasks/KEY-12/advance { from, step? } — bot báo "xong bước", OS tự tính bước kế theo quy trình hiệu lực của việc
// (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 5). Dùng cho: Dev giao code (từ ai:dang-code), bot kiểm Đạt
// (review / uiux / tester / ai:cho-buoc-agent), Dev gộp xong (từ ai:dang-gop), bot gặp bước đã tắt (bỏ qua). "Chưa đạt" vẫn
// /state → ai:dang-code. Trong 1 transaction: khoá dòng, so `from` / `step` (lệch → 409), kiểm người gọi làm được bước hiện tại (vai /
// bot được giao), ghi nhãn + con trỏ ai_step + lịch sử (aiStep, aiState), bình luận bỏ người duyệt / gộp, rồi thông báo (Chờ duyệt code /
// bước người). Con trỏ chỉ tới bước không còn (dữ liệu tay) → việc sang ai:can-nguoi.

/** Bình luận khi con trỏ bước tự thêm không còn trong quy trình. */
const STALE_STEP_COMMENT = "🤖 AI · Bước việc đang đứng không còn trong quy trình — cần người chọn bước tiếp theo";

export interface AdvanceResult {
  code: string;
  from: AiState;
  to: AiState;
  /** Bước việc vừa vào (bước dựng sẵn hoặc tự thêm); null = Xong / Cần người. */
  step: { id: string; title: string; kind: "builtin" | "agent" | "human" } | null;
  status?: string;
  subtasksUpdated?: number;
  parentStatus?: string;
  /** Việc tới Xong nhưng còn repo chưa phát hành → vẫn IN PROGRESS ("Chờ phát hành"), tự Done khi phát hành. */
  releasePending?: boolean;
}

/** Bot gọi có vai làm bước không (hồ sơ vai đã báo — bot chưa báo hồ sơ nào thì không chặn, như /state). */
async function assertCallerRole(tx: Prisma.TransactionClient, wf: EffectiveWorkflow, from: AiState, pointer: string | null, botId: string): Promise<void> {
  const needed = advanceRoleOf(wf, from, pointer);
  if (!needed) return;
  const profiles = await tx.agentRoleProfile.findMany({ where: { userId: botId }, select: { role: true } });
  if (profiles.length === 0) return;
  const roles = profiles.map((p) => (p.role === "dev" ? "dev" : directRoleOf(p.role)));
  if (!roles.includes(needed)) throw new AgentApiError(409, `Bước này của Agent ${needed === "dev" ? "Dev" : needed} — bot vai khác không đưa việc đi tiếp được`);
}

export async function advanceTask(session: AuthzSession, code: string, body: Record<string, unknown>): Promise<AdvanceResult> {
  const parsed = parseAdvanceBody(body);
  if (!parsed.ok) throw new AgentApiError(400, parsed.error);
  const input = parsed.value;
  const found = await resolveTaskRef(session, code);
  const { spaceId } = await editableRef(session, found);
  const ref: TaskRef = { ...found, spaceId };
  const botId = session.user.id;

  const result = await db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const [current, pointer] = await Promise.all([readAiState(tx, ref), readAiStep(tx, ref)]);
    if (current !== input.from) throw new AgentApiError(409, `Task đã đổi trạng thái (hiện là ${current ?? "chưa có"}) — nạp lại rồi thử tiếp`);
    if (isPointerState(current) && input.step !== pointer) {
      throw new AgentApiError(409, `Việc đã sang bước khác (hiện là ${pointer ?? "không rõ"}) — nạp lại rồi thử tiếp`);
    }
    if (current === AI_STATES.HUMAN_STEP) {
      throw new AgentApiError(403, "Việc đang chờ NGƯỜI làm bước của quy trình (bấm Xong / Trả lại trên trang việc) — bot không làm bước này");
    }
    if (!ADVANCE_FROM.includes(current)) {
      throw new AgentApiError(409, `Không đi tiếp được từ "${current}" bằng /advance (chỉ ${ADVANCE_FROM.join(", ")}) — dùng /state`);
    }
    const wf = await workflowForRef(tx, ref);
    if (!botMayLeave(wf, current)) {
      throw new AgentApiError(403, 'Chỉ người duyệt code (PIC dự án / người tạo việc / admin) đưa US rời "Chờ duyệt code" — bot không duyệt code');
    }
    const src = sourceStepId(current, pointer);
    const target = src ? nextTarget(wf, src) : null;
    if (!target) {
      // Con trỏ trỏ vào bước không còn (sửa tay dữ liệu) → Cần người, giữ con trỏ để người thấy việc đứng ở đâu.
      const done = await applyBotTransition(tx, ref, botId, { from: current, to: AI_STATES.NEEDS_HUMAN, pointer, nextPointer: pointer, skipText: STALE_STEP_COMMENT });
      return { from: current, to: AI_STATES.NEEDS_HUMAN as AiState, step: null, ...done };
    }
    await assertStepBot(tx, wf, current, pointer, botId);
    await assertCallerRole(tx, wf, current, pointer, botId);
    const nextPointer = target.step && isPointerState(target.state) ? target.step.id : null;
    const skipText = skipComment(wf, current, target.state, pointer);
    const done = await applyBotTransition(tx, ref, botId, { from: current, to: target.state, pointer, nextPointer, skipText });
    return { from: current, to: target.state, step: target.step ? stepRef(target.step) : null, ...done };
  });
  // OGS-326: việc tạo từ góp ý vừa Xong → luồng trả lời góp ý + báo người gửi (sau khi lưu; gọi lặp an toàn).
  if (ref.kind === "workItem" && result.to === AI_STATES.DONE) await syncFeedbackThreadForWorkItems([ref.id], botId);
  await notifyAfterTransition(ref, botId, code, result.from, result.to);
  return { code, ...result };
}
