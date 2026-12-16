import "server-only";
import type { HrFinGroup, HrFinPeriodType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { getAgentUserIds } from "@/lib/system-users-server";
import {
  HR_FIN_DEFAULT_TEMPLATES,
  HR_FIN_MSG,
  HR_FIN_WORK_TYPES,
  hrFinApprovalError,
  hrFinDecisionError,
  hrFinPeopleChangeError,
  isHrFinSpaceType,
  isHttpUrl,
  isValidPeriodKey,
  type HrFinWorkTypeKey,
} from "@/lib/hr-fin/hr-fin-model";

// Phần máy chủ của space HR & FIN (OGS-148): nạp sẵn loại việc + mẫu định kỳ khi tạo space, luật duyệt (gọi từ hàm đổi trạng thái lõi
// src/lib/work-item-status-gate.ts — mọi đường: form, kéo thẻ Board, đổi hàng loạt, tạo việc), chặn giao việc cho agent, kiểm trường mới.

type Db = Prisma.TransactionClient | typeof db;

/** Nạp 4 loại việc + mẫu việc định kỳ (spec mục 6) cho space HR & FIN vừa tạo. */
export async function seedHrFinSpace(spaceId: string, client: Db = db): Promise<void> {
  await client.workItemType.createMany({
    data: HR_FIN_WORK_TYPES.map((t, i) => ({ name: t.name, icon: t.icon, color: t.color, sortOrder: i, spaceId })),
    skipDuplicates: true,
  });
  const types = await client.workItemType.findMany({ where: { spaceId }, select: { id: true, name: true } });
  const typeIdOf = (key: HrFinWorkTypeKey) => types.find((t) => t.name === HR_FIN_WORK_TYPES.find((w) => w.key === key)?.name)?.id ?? null;
  await client.hrFinTemplate.createMany({
    data: HR_FIN_DEFAULT_TEMPLATES.map((t, i) => ({
      spaceId,
      name: t.name,
      group: t.group,
      typeId: typeIdOf(t.typeKey),
      cycle: t.cycle,
      dueMonthOffset: t.dueMonthOffset,
      dueDay: t.dueDay,
      sortOrder: i,
    })),
  });
}

/** Loại space (null = không có space / không tồn tại). */
export async function spaceTypeOf(spaceId: string | null | undefined, client: Db = db): Promise<string | null> {
  if (!spaceId) return null;
  return (await client.space.findUnique({ where: { id: spaceId }, select: { type: true } }))?.type ?? null;
}

export async function isHrFinSpace(spaceId: string | null | undefined, client: Db = db): Promise<boolean> {
  return isHrFinSpaceType(await spaceTypeOf(spaceId, client));
}

/** Thành viên space + ai là chủ (Owner — theo vai trò; chưa gán vai trò thì theo enum). */
export async function spaceOwnersAndMembers(spaceId: string, client: Db = db): Promise<{ memberIds: Set<string>; ownerIds: string[] }> {
  const rows = await client.spaceMember.findMany({ where: { spaceId }, select: { userId: true, role: true, spaceRole: { select: { key: true } } } });
  const ownerIds = rows.filter((r) => (r.spaceRole?.key ?? (r.role === "OWNER" ? OWNER_ROLE_KEY : "")) === OWNER_ROLE_KEY).map((r) => r.userId);
  return { memberIds: new Set(rows.map((r) => r.userId)), ownerIds };
}

export interface HrFinGateTarget {
  spaceId: string | null;
  fromStatus: string | null;
  toStatus: string;
  statusChanged: boolean;
  /** Người làm / người duyệt đang có trong DB (TRƯỚC khi lưu). */
  assigneeId: string | null | undefined;
  reviewerId: string | null | undefined;
  actor: AuthzSession;
}

/** Lỗi luật duyệt HR & FIN (chỉ khi CHUYỂN sang Hoàn thành ở space HR_FIN) hoặc null. Space khác: không đọc thêm gì ngoài loại space. */
export async function hrFinApprovalErrorOf(target: HrFinGateTarget): Promise<string | null> {
  if (!target.statusChanged || target.toStatus !== "DONE" || !target.spaceId) return null;
  if (!(await isHrFinSpace(target.spaceId))) return null;
  const { memberIds, ownerIds } = await spaceOwnersAndMembers(target.spaceId);
  return hrFinApprovalError({
    fromStatus: target.fromStatus,
    toStatus: target.toStatus,
    statusChanged: target.statusChanged,
    actorId: target.actor.user.id,
    actorIsAdmin: isSystemAdmin(target.actor),
    assigneeId: target.assigneeId,
    reviewerId: target.reviewerId,
    reviewerIsMember: !!target.reviewerId && memberIds.has(target.reviewerId),
    ownerIds,
  });
}

/**
 * Bản sửa việc HR & FIN đổi người làm / người duyệt (hrFinPeopleChangeError): không đổi cùng lúc với chuyển sang Hoàn thành; việc đang
 * Chờ duyệt thì chỉ chủ space / Admin đổi người duyệt. `next*` undefined = không đổi. Space khác / không đổi người: không đọc DB.
 */
export async function assertHrFinPeopleChange(input: {
  spaceId: string | null;
  actor: AuthzSession;
  current: { status: string; assigneeId: string | null; reviewerId: string | null };
  nextStatus: string | undefined;
  nextAssigneeId: string | null | undefined;
  nextReviewerId: string | null | undefined;
}): Promise<void> {
  const assigneeChanged = input.nextAssigneeId !== undefined && input.nextAssigneeId !== input.current.assigneeId;
  const reviewerChanged = input.nextReviewerId !== undefined && input.nextReviewerId !== input.current.reviewerId;
  if ((!assigneeChanged && !reviewerChanged) || isSystemAdmin(input.actor) || !input.spaceId) return;
  if (!(await isHrFinSpace(input.spaceId))) return;
  const { ownerIds } = await spaceOwnersAndMembers(input.spaceId);
  const error = hrFinPeopleChangeError({
    currentStatus: input.current.status,
    toDone: input.nextStatus === "DONE" && input.current.status !== "DONE",
    assigneeChanged,
    reviewerChanged,
    actorIsAdmin: false,
    actorIsOwner: ownerIds.includes(input.actor.user.id),
  });
  if (error) throw new ActionError(error);
}

/**
 * Bấm Duyệt / Trả lại ở tab Phê duyệt: việc phải ở space HR & FIN, đang Chờ duyệt, người bấm là người được duyệt (hrFinDecisionError —
 * cùng luật với nút trên màn). Ném ActionError khi sai. Người gọi tự kiểm quyền xem việc trước.
 */
export async function assertHrFinDecision(
  item: { spaceId: string | null; status: string; assigneeId: string | null; reviewerId: string | null },
  actor: AuthzSession,
): Promise<void> {
  if (!item.spaceId || !(await isHrFinSpace(item.spaceId))) throw new ActionError(HR_FIN_MSG.notHrFinSpace);
  const { memberIds, ownerIds } = await spaceOwnersAndMembers(item.spaceId);
  const error = hrFinDecisionError({
    fromStatus: item.status,
    actorId: actor.user.id,
    actorIsAdmin: isSystemAdmin(actor),
    assigneeId: item.assigneeId,
    reviewerId: item.reviewerId,
    reviewerIsMember: !!item.reviewerId && memberIds.has(item.reviewerId),
    ownerIds,
  });
  if (error) throw new ActionError(error);
}

/** Việc HR & FIN: người làm / người duyệt không được là bot AI (spec mục 8). Space khác: bỏ qua. */
export async function assertNoAgentOnHrFin(spaceId: string | null, userIds: readonly (string | null | undefined)[]): Promise<void> {
  const ids = userIds.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (ids.length === 0 || !(await isHrFinSpace(spaceId))) return;
  const agents = await getAgentUserIds();
  if (ids.some((id) => agents.has(id))) throw new ActionError(HR_FIN_MSG.agentNotAllowed);
}

// ---------- Trường mới của việc (Kỳ, Nhóm, Link tài liệu) ----------

export interface HrFinFieldsInput {
  periodType?: HrFinPeriodType | null;
  periodKey?: string | null;
  opsGroup?: HrFinGroup | null;
  docUrl?: string | null;
}

export type HrFinFieldsData = {
  periodType?: HrFinPeriodType | null;
  periodKey?: string | null;
  opsGroup?: HrFinGroup | null;
  docUrl?: string | null;
};

const touched = (input: HrFinFieldsInput) =>
  input.periodType !== undefined || input.periodKey !== undefined || input.opsGroup !== undefined || input.docUrl !== undefined;

/**
 * Kiểm + chuẩn hoá 4 trường HR & FIN (undefined = không đổi). Space khác HR_FIN: gửi giá trị khác trống → lỗi. Kỳ: mã kỳ phải khớp
 * loại kỳ (sau khi lưu — `current` là giá trị đang có); bỏ loại kỳ thì xoá luôn mã kỳ. Link: http/https.
 */
export function hrFinFieldsData(
  spaceType: string | null,
  input: HrFinFieldsInput,
  current: { periodType: HrFinPeriodType | null; periodKey: string | null } = { periodType: null, periodKey: null },
): HrFinFieldsData {
  if (!touched(input)) return {};
  if (!isHrFinSpaceType(spaceType)) {
    const anyValue = [input.periodType, input.periodKey, input.opsGroup, input.docUrl].some((v) => v !== undefined && v !== null && v !== "");
    if (anyValue) throw new ActionError(HR_FIN_MSG.fieldsOnlyHrFin);
    return {};
  }
  const out: HrFinFieldsData = {};
  if (input.opsGroup !== undefined) out.opsGroup = input.opsGroup;
  if (input.docUrl !== undefined) {
    const url = input.docUrl?.trim() || null;
    if (url && !isHttpUrl(url)) throw new ActionError(HR_FIN_MSG.invalidDocUrl);
    out.docUrl = url;
  }
  if (input.periodType !== undefined || input.periodKey !== undefined) {
    const type = input.periodType !== undefined ? input.periodType : current.periodType;
    const rawKey = input.periodKey !== undefined ? input.periodKey : current.periodKey;
    const key = rawKey?.trim().toUpperCase() || null;
    if (!type) {
      if (input.periodKey && input.periodType === undefined) throw new ActionError(HR_FIN_MSG.periodKeyNeedsType);
      out.periodType = null;
      out.periodKey = null;
    } else {
      if (key && !isValidPeriodKey(type, key)) throw new ActionError(HR_FIN_MSG.invalidPeriodKey);
      out.periodType = type;
      out.periodKey = key;
    }
  }
  return out;
}
