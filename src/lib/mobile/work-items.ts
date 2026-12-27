import "server-only";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { toMobileStage } from "@/lib/mobile/spaces-model";
import { getCommentThread, addComment } from "@/actions/comments";
import { getCustomFieldValues } from "@/actions/custom-fields";
import { getSpaceMembers } from "@/actions/spaces";
import { getWorkItemAttachments } from "@/actions/work-item-attachments";
import { updateSubItem, updateWorkItem, validateRequiredFields } from "@/actions/work-items";
import { setTaskProgress } from "@/actions/work-week";
import { assertWorkItemAccess } from "@/lib/authz";
import { mayChangeApprovalOwnership } from "@/lib/agent/code-review";
import { humansOnly } from "@/lib/people-options";
import { withAgentsForSpace, withAgentsLast } from "@/lib/system-users-server";
import { usesManager } from "@/lib/work-item-manager-model";
import { db } from "@/lib/db";
import { MobileApiError } from "@/lib/mobile/api";
import { dateOnlyString } from "@/lib/mobile/spaces-model";
import { toMobileStatus, toMobileStatusDetail } from "@/lib/mobile/status-model";
import {
  commentHtmlFromText,
  doneBlockedMessage,
  pickWorkItemPatch,
  toMobileComments,
  toMobileManager,
  type MobileChecklistItem,
  type MobileComment,
  type MobilePerson,
  type MobileWorkItemDetail,
  type WorkItemStatus,
} from "@/lib/mobile/work-item-model";
import type { AuthSession } from "@/lib/require-auth";
import { panelProgress } from "@/lib/work-week/panel-progress";
import { workItemDeniedReason } from "@/lib/work-item-access";

// Màn chi tiết việc cho Ogs OS App. Chạy TRONG runAsMobileUser nên mọi server action của Web dùng đúng người dùng app;
// mọi thay đổi đi qua action của Web (updateWorkItem / setTaskProgress / updateSubItem / addComment) — không tự ghi DB, không tự kiểm quyền.

const STATUSES: readonly WorkItemStatus[] = ["TODO", "IN_PROGRESS", "DONE"];
const PERCENT_ERROR = "% hoàn thành phải là số từ 0 đến 100";

type PersonRow = { id: string; name: string; avatarUrl: string | null };

const personSelect = { select: { id: true, name: true, avatarUrl: true } } as const;

const DETAIL_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  points: true,
  estimate: true,
  progress: true,
  deadline: true,
  startDate: true,
  endDate: true,
  taskNumber: true,
  spaceId: true,
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  managerId: true,
  manager: personSelect,
  space: { select: { id: true, key: true, name: true, type: true } },
  workItemType: { select: { name: true, color: true } },
  sprint: { select: { id: true, name: true } },
  parent: { select: { id: true, title: true, taskNumber: true } },
  // Giai đoạn việc agent làm (nhãn ai:* + lần gộp — lib/work-stage-select.ts).
  ...STAGE_SELECT,
  assignee: personSelect,
  reporter: personSelect,
  subtasks: {
    orderBy: { order: "asc" },
    select: {
      id: true,
      title: true,
      status: true,
      progress: true,
      estimate: true,
      assigneeId: true,
      reporterId: true,
      taskNumber: true,
      assignee: personSelect,
    },
  },
} as const;

function toPerson(row: PersonRow | null): MobilePerson | null {
  return row ? { id: row.id, name: row.name, avatarUrl: row.avatarUrl ?? null } : null;
}

function itemKey(spaceKey: string | null | undefined, taskNumber: number | null): string | null {
  return taskNumber && spaceKey ? `${spaceKey}-${taskNumber}` : null;
}

export async function getMobileWorkItem(session: AuthSession, id: string): Promise<MobileWorkItemDetail> {
  // 404 khi không có / không xem được (cùng 1 câu — loadVisibleWorkItem).
  await readableOr404(session, id);
  const item = await db.workItem.findUnique({ where: { id }, select: DETAIL_SELECT });
  if (!item || !item.space || !item.spaceId) throw new MobileApiError(404, "Mục này không tồn tại hoặc đã bị xoá");
  const spaceKey = item.space.key;
  const spaceId = item.spaceId;

  const [denied, thread, required, fieldValues, attachments, members] = await Promise.all([
    workItemDeniedReason(session, item, "edit"),
    getCommentThread({ workItemId: id }),
    validateRequiredFields(id),
    getCustomFieldValues(id),
    getWorkItemAttachments(id),
    getSpaceMembers(spaceId),
  ]);
  const canEdit = denied === null;
  // Ô Người làm (như Web — OGS-145 / OGS-297): bot chỉ ở space OGS và chỉ CEO / Admin thấy; tài khoản hệ thống khác bị bỏ. Người đang làm
  // (vd việc đã giao bot từ trước) vẫn có trong danh sách để hiện đúng.
  const assigneeChoices = await withAgentsForSpace(spaceId, members, session);
  const currentAssignee = item.assignee ? members.find((m) => m.id === item.assignee?.id) : undefined;
  const assigneePeople = currentAssignee && !assigneeChoices.some((m) => m.id === currentAssignee.id) ? [...assigneeChoices, currentAssignee] : assigneeChoices;
  const typeName = item.workItemType?.name ?? null;
  const managerApplies = usesManager(typeName);
  const [managerPeople, ownershipOk] = managerApplies
    ? await Promise.all([
        // Ô Người phụ trách của Web chỉ cho chọn người thật (humansOnly; withAgentsLast bỏ tài khoản hệ thống, đánh dấu bot).
        withAgentsLast(members).then(humansOnly),
        // Việc trong dây chuyền AI: chỉ người duyệt code hiện tại đổi được (Web: assertApprovalOwnershipChange trong managerForUpdate).
        canEdit ? mayChangeApprovalOwnership(session, { id: item.id, reporterId: item.reporterId }) : Promise.resolve(false),
      ])
    : [[], false];
  const checklist: MobileChecklistItem[] = await Promise.all(
    item.subtasks.map(async (sub) => ({
      id: sub.id,
      key: itemKey(spaceKey, sub.taskNumber),
      title: sub.title,
      status: toMobileStatus(sub.status),
      statusDetail: toMobileStatusDetail(sub.status),
      percent: panelProgress({ kind: "item", status: sub.status, progress: sub.progress, subtasks: [] }).percent,
      assignee: toPerson(sub.assignee),
      canEdit:
        canEdit ||
        (await workItemDeniedReason(session, { spaceId, reporterId: sub.reporterId, assigneeId: sub.assigneeId }, "edit")) === null,
    })),
  );

  return {
    id: item.id,
    key: itemKey(spaceKey, item.taskNumber),
    title: item.title,
    status: toMobileStatus(item.status),
    statusDetail: toMobileStatusDetail(item.status),
    stage: toMobileStage(stageOfRow(item)),
    priority: item.priority,
    type: item.workItemType ? { name: item.workItemType.name, color: item.workItemType.color } : null,
    space: { id: item.space.id, key: item.space.key, name: item.space.name, type: item.space.type },
    assignee: toPerson(item.assignee),
    reporter: toPerson(item.reporter),
    deadline: dateOnlyString(item.deadline),
    startDate: dateOnlyString(item.startDate),
    endDate: dateOnlyString(item.endDate),
    sprint: item.sprint ? { id: item.sprint.id, name: item.sprint.name } : null,
    epic: item.parent ? { id: item.parent.id, key: itemKey(spaceKey, item.parent.taskNumber), title: item.parent.title } : null,
    points: item.points > 0 ? item.points : null,
    estimate: item.estimate ?? null,
    descriptionHtml: item.description && item.description.trim() ? item.description : null,
    progress: panelProgress({ kind: "item", status: item.status, progress: item.progress, subtasks: item.subtasks }),
    checklist,
    customFields: fieldValues.filter((v) => v.value.trim() !== "").map((v) => ({ name: v.customField.name, value: v.value })),
    attachments: attachments.map((a) => ({ name: a.fileName, url: a.fileUrl })),
    missingRequiredFields: required.missing,
    canEdit,
    canComment: thread.canComment,
    assigneeOptions: assigneePeople.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null })),
    manager: toMobileManager({
      typeName,
      current: toPerson(item.manager),
      canEdit,
      ownershipOk,
      options: managerPeople.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null })),
    }),
    deal: null,
  };
}

/** assertWorkItemAccess ném ActionError (cùng câu "không tồn tại") → 404 cho app. */
async function readableOr404(session: AuthSession, id: string): Promise<void> {
  try {
    await assertWorkItemAccess(session, id, "read");
  } catch (err) {
    if (err instanceof Error && err.name === "ActionError") throw new MobileApiError(404, err.message);
    throw err;
  }
}

export async function patchMobileWorkItem(session: AuthSession, id: string, body: Record<string, unknown>): Promise<MobileWorkItemDetail> {
  const patch = pickWorkItemPatch(body);
  // Kiểm quyền sửa TRƯỚC để người không có quyền không thấy tên trường bắt buộc (403 "Bạn không có quyền sửa mục này").
  await assertWorkItemAccess(session, id, "edit");
  if (patch.status === "DONE") {
    const blocked = doneBlockedMessage((await validateRequiredFields(id)).missing);
    if (blocked) throw new MobileApiError(400, blocked);
  }
  await updateWorkItem(id, patch);
  return getMobileWorkItem(session, id);
}

export async function setMobileWorkItemProgress(session: AuthSession, id: string, body: Record<string, unknown>): Promise<MobileWorkItemDetail> {
  const percent = body.percent;
  if (typeof percent !== "number" || !Number.isFinite(percent)) throw new MobileApiError(400, PERCENT_ERROR);
  await setTaskProgress({ kind: "item", id, percent });
  return getMobileWorkItem(session, id);
}

export async function patchMobileSubtask(_session: AuthSession, subtaskId: string, body: Record<string, unknown>): Promise<{ workItemId: string }> {
  const keys = Object.keys(body);
  const status = body.status;
  if (keys.length !== 1 || typeof status !== "string" || !STATUSES.includes(status as WorkItemStatus)) {
    throw new MobileApiError(400, "Chỉ được đổi trạng thái (TODO, IN_PROGRESS, DONE)");
  }
  await updateSubItem(subtaskId, { status });
  const sub = await db.subtask.findUnique({ where: { id: subtaskId }, select: { workItemId: true } });
  if (!sub) throw new MobileApiError(404, "Việc con không tồn tại hoặc đã bị xoá");
  return { workItemId: sub.workItemId };
}

export async function listMobileWorkItemComments(session: AuthSession, id: string): Promise<{ comments: MobileComment[]; canComment: boolean }> {
  await readableOr404(session, id);
  const thread = await getCommentThread({ workItemId: id });
  return { comments: toMobileComments(thread.comments), canComment: thread.canComment };
}

export async function addMobileWorkItemComment(session: AuthSession, id: string, body: Record<string, unknown>): Promise<MobileComment[]> {
  const text = typeof body.content === "string" ? body.content : "";
  const html = commentHtmlFromText(text);
  if (!html) throw new MobileApiError(400, "Bình luận không được để trống");
  await addComment({ content: html, workItemId: id });
  return (await listMobileWorkItemComments(session, id)).comments;
}
