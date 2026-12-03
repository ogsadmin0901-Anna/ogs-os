import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { isAgentCaller } from "@/lib/projects/plan-review";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import { activePerson, designatedApproverOf } from "@/lib/agent/step-doers";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import {
  canApproveCode,
  canChangeApprovalOwnership,
  changesApprovalOwnership,
  type ApprovalOwnership,
  type CodeApprovalFacts,
} from "@/lib/agent/code-review-rule";

// Gom sự kiện cho luật "ai duyệt code" (canApproveCode): dùng chung src/actions/code-review.ts, updateWorkItem (chặn đổi người báo
// cáo / item cha khi việc đang trong dây chuyền AI) và trang US (cờ hiện nút).

export const OWNERSHIP_LOCKED =
  "Việc đang chạy qua dây chuyền AI — chỉ người phụ trách / PIC / người tạo việc / admin đổi được người báo cáo, item cha hoặc người phụ trách";

/** Việc mà luật tính trên: subtask (`subtaskId`) của việc `itemId`, hoặc chính việc. */
const refOf = (itemId: string, subtaskId?: string): TaskRef =>
  subtaskId ? { kind: "subtask", id: subtaskId, parentId: itemId, spaceId: null } : { kind: "workItem", id: itemId, spaceId: null };

/**
 * Sự kiện của người gọi trên US theo trạng thái HIỆN TẠI trong DB (PIC dự án của Epic cha hiện tại, người tạo hiện tại, người phụ
 * trách hiện tại, người duyệt được quy trình chỉ định). `subtaskId`: duyệt subtask của US → thêm người phụ trách của subtask.
 */
async function approvalFacts(
  session: AuthzSession,
  item: { id: string; reporterId: string | null },
  subtaskId?: string,
): Promise<CodeApprovalFacts> {
  const [facts, assignedApproverId] = await Promise.all([baseFacts(session, item, subtaskId), designatedApproverOf(refOf(item.id, subtaskId))]);
  return { ...facts, assignedApproverId };
}

/** Người làm luật duyệt code của việc (không phụ thuộc người gọi): PIC dự án của Epic cha, người tạo, người phụ trách (việc + subtask). */
async function ownerFacts(
  item: { id: string; reporterId: string | null },
  subtaskId?: string,
): Promise<Pick<CodeApprovalFacts, "projectOwnerId" | "reporterId"> & { managerIds: (string | null)[] }> {
  const [row, sub] = await Promise.all([
    db.workItem.findUnique({
      where: { id: item.id },
      select: { managerId: true, parent: { select: { projectGroup: { select: { project: { select: { ownerId: true } } } } } } },
    }),
    subtaskId ? db.subtask.findFirst({ where: { id: subtaskId, workItemId: item.id }, select: { managerId: true } }) : null,
  ]);
  return {
    projectOwnerId: row?.parent?.projectGroup?.project.ownerId ?? null,
    reporterId: item.reporterId,
    managerIds: [row?.managerId ?? null, sub?.managerId ?? null],
  };
}

/** Sự kiện chung (chưa xét người được quy trình chỉ định). */
async function baseFacts(
  session: AuthzSession,
  item: { id: string; reporterId: string | null },
  subtaskId?: string,
): Promise<CodeApprovalFacts> {
  const [isBot, owners] = await Promise.all([isAgentCaller(session), ownerFacts(item, subtaskId)]);
  return { userId: session.user.id, isSystemAdmin: isSystemAdmin(session), isBot, ...owners };
}

/**
 * Người làm luật duyệt code của việc + người quy trình chỉ định (còn làm việc) — để kiểm 1 NGƯỜI KHÁC người gọi (vd người viết bình
 * luận mà Agent PO trả Dev thay nút Góp ý — lib/agent/send-back.ts) và liệt kê ai bấm được (send-back-model.ts approverIdsOf).
 */
export async function codeApprovalOwners(item: { id: string; reporterId: string | null }, subtaskId?: string) {
  const [owners, assignedApproverId] = await Promise.all([ownerFacts(item, subtaskId), designatedApproverOf(refOf(item.id, subtaskId))]);
  return { ...owners, assignedApproverId };
}

/**
 * Người gọi bấm được Duyệt code / Góp ý trên US này không (chưa xét US có đang chờ duyệt code hay không). Subtask: `item` = việc cha,
 * `subtaskId` = subtask (người phụ trách của subtask cũng duyệt được).
 */
export async function isCodeApprover(
  session: AuthzSession,
  item: { id: string; reporterId: string | null },
  subtaskId?: string,
): Promise<boolean> {
  return canApproveCode(await approvalFacts(session, item, subtaskId));
}

/**
 * Người gọi bấm được Xong / Trả lại ở 1 bước NGƯỜI tự thêm: người được chỉ định (`personId`, còn làm việc) + admin hệ thống; để trống
 * (hoặc người đó đã khoá) → nhóm "người phụ trách việc" như luật Duyệt code. Bot không bao giờ.
 */
export async function isHumanStepActor(
  session: AuthzSession,
  item: { id: string; reporterId: string | null },
  personId: string | null,
  subtaskId?: string,
): Promise<boolean> {
  const [facts, assignedApproverId] = await Promise.all([baseFacts(session, item, subtaskId), activePerson(personId)]);
  return canApproveCode({ ...facts, assignedApproverId });
}

/** Việc đang trong dây chuyền AI: có nhãn ai:*, hoặc có subtask đang chạy dây chuyền riêng (subtask.aiState — quyền duyệt code của
 *  subtask gồm quyền của việc cha, nên đổi người tạo / dự án / người phụ trách của cha cũng đổi người duyệt subtask). */
async function workItemInPipeline(workItemId: string): Promise<boolean> {
  const [labelled, subtasksInPipeline] = await Promise.all([
    db.label.count({ where: { name: { startsWith: AI_LABEL_PREFIX }, workItems: { some: { id: workItemId } } } }),
    db.subtask.count({ where: { workItemId, aiState: { not: null } } }),
  ]);
  return labelled + subtasksInPipeline > 0;
}

/**
 * Người gọi được đổi các trường quyết định người duyệt code (người báo cáo / item cha / người phụ trách) không: việc ngoài dây chuyền
 * AI → được (quyền sửa việc như thường); trong dây chuyền → chỉ người duyệt code HIỆN TẠI (canChangeApprovalOwnership — subtask:
 * `item` = việc cha, `subtaskId` thêm người phụ trách của subtask). Tự điền người phụ trách dùng hàm này để bỏ qua (không báo lỗi).
 */
export async function mayChangeApprovalOwnership(
  session: AuthzSession,
  item: { id: string; reporterId: string | null },
  subtaskId?: string,
): Promise<boolean> {
  const inPipeline = await workItemInPipeline(item.id);
  if (!inPipeline) return true;
  const facts = await approvalFacts(session, item, subtaskId);
  return canChangeApprovalOwnership({ ...facts, inPipeline, changesOwnership: true });
}

/**
 * Trước khi đổi người báo cáo / item cha / người phụ trách (`next`, `undefined` = không đổi): việc trong dây chuyền AI → người gọi
 * phải là người duyệt code hiện tại, không thì ActionError(OWNERSHIP_LOCKED). Gọi TRƯỚC khi ghi (tính theo trạng thái trước khi đổi).
 * Subtask: `item` = việc cha + `managerId` của subtask, `subtaskId` = subtask.
 */
export async function assertApprovalOwnershipChange(
  session: AuthzSession,
  item: { id: string } & ApprovalOwnership,
  next: { reporterId?: string | null; parentId?: string | null; managerId?: string | null },
  subtaskId?: string,
): Promise<void> {
  if (!changesApprovalOwnership(item, next)) return;
  if (!(await mayChangeApprovalOwnership(session, item, subtaskId))) throw new ActionError(OWNERSHIP_LOCKED);
}
