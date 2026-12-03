"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { WORK_ITEM_NOT_FOUND } from "@/lib/work-item-access";
import {
  AGENT_GUIDE_ACTIVITY_FIELD,
  AgentGuideInputError,
  agentGuideActivityValue,
  parseAgentGuide,
} from "@/lib/agent/agent-guide-model";

// Ô "Hướng dẫn chi tiết cho Agent" trong panel việc (lib/agent/agent-guide-model.ts). Quyền (docs/AUTHZ.md): xem được việc → đọc; sửa = đúng
// quyền sửa việc như Mô tả (assertWorkItemAccess "edit"). API agent KHÔNG có đường ghi ô này (bot chỉ đọc — GET /tasks/KEY-12 agentGuide).

/** Hướng dẫn hiện tại của việc (HTML, null = chưa có). */
export async function getWorkItemAgentGuide(workItemId: string): Promise<{ agentGuide: string | null }> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const item = await db.workItem.findUnique({ where: { id: target.id }, select: { agentGuide: true } });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return { agentGuide: item.agentGuide };
}

/** Lưu hướng dẫn (rỗng = xoá). Ghi lịch sử việc khi có đổi. Trả bản đã lưu. */
export async function updateWorkItemAgentGuide(workItemId: string, value: unknown): Promise<{ agentGuide: string | null }> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  let next: string | null;
  try {
    next = parseAgentGuide(value);
  } catch (err) {
    if (err instanceof AgentGuideInputError) throw new ActionError(err.message);
    throw err;
  }
  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { agentGuide: true } });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
  if (current.agentGuide === next) return { agentGuide: next };
  await db.workItem.update({ where: { id: target.id }, data: { agentGuide: next } });
  await db.taskActivity
    .create({
      data: {
        workItemId: target.id,
        userId: session.user.id,
        field: AGENT_GUIDE_ACTIVITY_FIELD,
        oldValue: agentGuideActivityValue(current.agentGuide),
        newValue: agentGuideActivityValue(next),
      },
    })
    .catch((err: unknown) => console.error("[agent-guide] không ghi được lịch sử việc:", target.id, err));
  return { agentGuide: next };
}
