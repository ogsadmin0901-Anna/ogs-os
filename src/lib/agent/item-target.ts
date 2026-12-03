import "server-only";
import { ActionError } from "@/lib/action-error";
import { assertSubtaskAccess, assertWorkItemAccess, type AuthzSession } from "@/lib/authz";
import type { TaskRef } from "@/lib/agent/task-ref-model";

// Ô agent trên panel việc + panel subtask (Agent UI/UX / Tester, Quy trình): việc đang mở → TaskRef, kiểm quyền xem / sửa như các ô khác.

export type AgentItemTarget = { workItemId: string } | { subtaskId: string };

export async function refOfTarget(session: AuthzSession, target: AgentItemTarget, level: "read" | "edit"): Promise<TaskRef> {
  if (typeof target !== "object" || target === null) throw new ActionError("Việc không hợp lệ");
  if ("subtaskId" in target) {
    const { subtask, workItem } = await assertSubtaskAccess(session, target.subtaskId, level);
    return { kind: "subtask", id: subtask.id, parentId: workItem.id, spaceId: workItem.spaceId };
  }
  const item = await assertWorkItemAccess(session, target.workItemId, level);
  return { kind: "workItem", id: item.id, spaceId: item.spaceId };
}
