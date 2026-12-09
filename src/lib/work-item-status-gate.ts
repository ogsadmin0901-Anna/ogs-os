import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertOptionalSpaceMemberUser } from "@/lib/authz";
import { isWorkStatus, type WorkStatus } from "@/lib/work-item-status";
import { hasEvidence, needsEvidenceCheck, statusGateError } from "@/lib/work-item-status-model";

// Máy chủ chặn trạng thái đích sai điều kiện (OGS-35, lib/work-item-status-model.ts) — mọi đường đổi trạng thái của người
// (form, Board, Backlog, bulk, Calendar, CRM, API agent / MCP đi qua updateWorkItem / createWorkItem / bulkUpdateStatusAction).

type GateTarget = {
  /** null khi đang tạo (chưa có file đính kèm). */
  workItemId: string | null;
  status: string;
  assigneeId: string | null | undefined;
  blockedReason: string | null | undefined;
  typeId: string | null | undefined;
  resultLinks: readonly string[] | null | undefined;
  statusChanged: boolean;
};

async function requireEvidenceOf(typeId: string | null | undefined): Promise<boolean> {
  if (!typeId) return false;
  const type = await db.workItemType.findUnique({ where: { id: typeId }, select: { requireEvidence: true } });
  return type?.requireEvidence ?? false;
}

/** Lỗi điều kiện trạng thái (tiếng Việt) hoặc null. */
export async function statusGateErrorOf(target: GateTarget): Promise<string | null> {
  if (!isWorkStatus(target.status)) return null;
  const status: WorkStatus = target.status;
  const requireEvidence = status === "DONE" && target.statusChanged ? await requireEvidenceOf(target.typeId) : false;
  const attachments =
    needsEvidenceCheck(status, requireEvidence) && target.workItemId && !hasEvidence(target.resultLinks, 0)
      ? await db.attachment.count({ where: { workItemId: target.workItemId } })
      : 0;
  return statusGateError({
    status,
    assigneeId: target.assigneeId,
    blockedReason: target.blockedReason,
    requireEvidence,
    hasEvidence: hasEvidence(target.resultLinks, attachments),
    statusChanged: target.statusChanged,
  });
}

export async function assertStatusGate(target: GateTarget): Promise<void> {
  const error = await statusGateErrorOf(target);
  if (error) throw new ActionError(error);
}

/** Danh sách người (người phối hợp / nhắc ai) — mọi người phải là thành viên space. undefined = không đổi. */
export async function assertSpaceMemberIds(spaceId: string | null, ids: string[] | undefined, label: string): Promise<string[] | undefined> {
  if (ids === undefined) return undefined;
  const checked = await Promise.all(ids.map((id) => assertOptionalSpaceMemberUser(spaceId, id, label)));
  return checked.filter((id): id is string => typeof id === "string");
}
