"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { WORK_ITEM_NOT_FOUND } from "@/lib/work-item-access";
import { AGENT_START_ACTIVITY_FIELD, AgentStartInputError, agentStartActivityValue, parseAgentStartAt } from "@/lib/agent/agent-start-model";

// Ô "Agent bắt đầu từ" trong Details của panel việc (lib/agent/agent-start-model.ts). Xem được việc → thấy; đổi = quyền sửa việc như các ô
// khác (assertWorkItemAccess "edit"). Bot không đổi được (tên hàm có "Agent" → bị chặn ở cổng chức năng OS cho bot — os-actions-model.ts).

/** Giờ hẹn hiện tại (ISO; null = agent làm ngay). */
export async function getWorkItemAgentStartAt(workItemId: string): Promise<{ agentStartAt: string | null }> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const item = await db.workItem.findUnique({ where: { id: target.id }, select: { agentStartAt: true } });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return { agentStartAt: item.agentStartAt?.toISOString() ?? null };
}

/** Lưu giờ hẹn (ISO; "" / null = bỏ hẹn). Có đổi → ghi lịch sử việc. Trả giá trị đã lưu. */
export async function setWorkItemAgentStartAt(workItemId: string, value: unknown): Promise<{ agentStartAt: string | null }> {
  const session = await requireAuth();
  let next: Date | null;
  try {
    next = parseAgentStartAt(value);
  } catch (err) {
    if (err instanceof AgentStartInputError) throw new ActionError(err.message);
    throw err;
  }
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { agentStartAt: true } });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const saved = next?.toISOString() ?? null;
  if ((current.agentStartAt?.toISOString() ?? null) === saved) return { agentStartAt: saved };
  await db.workItem.update({ where: { id: target.id }, data: { agentStartAt: next } });
  await db.taskActivity
    .create({
      data: {
        workItemId: target.id,
        userId: session.user.id,
        field: AGENT_START_ACTIVITY_FIELD,
        oldValue: agentStartActivityValue(current.agentStartAt),
        newValue: agentStartActivityValue(next),
      },
    })
    .catch((err: unknown) => console.error("[agent-start] không ghi được lịch sử việc:", target.id, err));
  return { agentStartAt: saved };
}
