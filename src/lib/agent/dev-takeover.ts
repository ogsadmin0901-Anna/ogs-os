import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { devBotIdsAmong } from "@/lib/agent/assignment-history";
import { takeoverBlockReason } from "@/lib/agent/dev-takeover-model";
import { lockRef, logActivity, readAiState, resolveTaskRef, type TaskRef } from "@/lib/agent/task-ref";
import { isHeldByPlan, toPlanItemState } from "@/lib/projects/plan-item";

// "Điều phối Agent Dev": bot Dev RẢNH nhận thay việc CHƯA bắt đầu (chưa có trạng thái AI, hoặc ai:spec-san-sang chờ Dev nhận; chưa
// Xong; không bị plan giữ) đang giao cho 1 bot Dev BẬN. Chạy cho work item lẫn subtask (resolveTaskRef). Khoá dòng việc trong transaction: 2 bot rảnh cùng nhận → bot sau thấy người
// làm đã đổi → 409. Lịch sử: 1 dòng "assigneeId" (cũ = bot bận, mới = bot gọi, người ghi = bot gọi) — "ai đã giao" lần theo dòng này
// về người giao thật (assignment-chain.ts).

/**
 * Không thấy việc → 409 (KHÔNG 404): bộ chạy coi 404 / 405 là "OS không có route takeover" và tắt tính năng 1 giờ. Lỗi mã sai (400)
 * giữ nguyên.
 */
const GONE = "Không thấy việc này (đã xoá hoặc bot không xem được) — bỏ qua, không nhận thay";

async function resolveForTakeover(session: AuthzSession, code: string): Promise<TaskRef> {
  try {
    return await resolveTaskRef(session, code);
  } catch (err) {
    if (err instanceof AgentApiError && err.status === 404) throw new AgentApiError(409, GONE);
    throw err;
  }
}

export async function takeoverTask(session: AuthzSession, code: string, fromUsername: string) {
  const ref = await resolveForTakeover(session, code);
  const callerId = session.user.id;
  const [from, caller] = await Promise.all([
    db.user.findUnique({ where: { username: fromUsername.trim() }, select: { id: true, username: true } }),
    db.user.findUnique({ where: { id: callerId }, select: { username: true } }),
  ]);
  const devBots = await devBotIdsAmong(db, [callerId, ...(from ? [from.id] : [])]);

  return db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const row =
      ref.kind === "subtask"
        ? await tx.subtask.findUnique({ where: { id: ref.id }, select: { assigneeId: true, status: true } })
        : await tx.workItem.findUnique({ where: { id: ref.id }, select: { assigneeId: true, status: true } });
    if (!row) throw new AgentApiError(409, GONE);
    const aiState = await readAiState(tx, ref);
    // Luật giữ của plan (việc PO đề xuất chưa duyệt): của chính việc + Epic cha; subtask theo việc cha. Đã có spec (đã duyệt) thì thôi.
    const plan = await tx.workItem.findUnique({
      where: { id: ref.kind === "subtask" ? ref.parentId : ref.id },
      select: { planState: true, parent: { select: { planState: true } } },
    });
    const heldByPlan =
      aiState === null && isHeldByPlan({ planState: toPlanItemState(plan?.planState), parentPlanState: toPlanItemState(plan?.parent?.planState) });
    const block = takeoverBlockReason(
      {
        callerIsDev: devBots.has(callerId),
        callerId,
        from: from && { id: from.id, isDev: devBots.has(from.id) },
        assigneeId: row.assigneeId,
        aiState,
        status: row.status,
        heldByPlan,
      },
      fromUsername,
    );
    if (block) throw new AgentApiError(block.status, block.message);
    if (ref.kind === "subtask") await tx.subtask.update({ where: { id: ref.id }, data: { assigneeId: callerId } });
    else await tx.workItem.update({ where: { id: ref.id }, data: { assigneeId: callerId } });
    await logActivity(tx, ref, callerId, "assigneeId", row.assigneeId, callerId);
    return { code, assignee: caller?.username ?? null, from: from?.username ?? fromUsername };
  });
}
