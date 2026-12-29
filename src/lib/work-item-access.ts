import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { decideOwnedAccess, isOwnedBy } from "@/lib/space-decision";
import { resolveSpacePermission } from "@/lib/space-permissions";
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { hrFinHiddenWhere, isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { ceoPowerAllows, isCeoCallerOf } from "@/lib/ceo-power-model";
import { allowedSpaceTypeWhere, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { finTaskWriteBlocked, workViewWhere } from "@/lib/tasks/work-view-model";
import { TASK_AREA_MSG } from "@/lib/tasks/task-area-model";
import { finCreatorAllows, finCreatorItemWhere } from "@/lib/tasks/fin-creator-model";
import { isFinCreatorViewer } from "@/lib/tasks/fin-creator-server";
import {
  getSpaceMemberRole,
  getSpaceMembership,
  isSystemAdmin,
  MANAGE_DENIED,
  resolveAccessLevel,
  securityLevelWhere,
  spaceDeniedMessage,
  type AccessLevel,
  type AuthzSession,
} from "@/lib/permissions";

// Quyền trên từng work item + kiểm FK / người được giao cùng space. Server-only (không "use server").

/** OGS-374: CEO V6.3 bấm trên Web / app (= isCeoCaller của @/lib/authz — để ở đây tránh vòng import). */
const ceoCaller = (session: AuthzSession): boolean =>
  isCeoCallerOf({ aiCaller: isAiCaller(), role: session.user.role, scope: session.user.workScope });
// Thường import qua @/lib/authz (re-export). Chính sách: docs/AUTHZ.md.

/** Cùng 1 câu cho "không tồn tại" và "không được xem": không lộ item nào có thật. */
export const WORK_ITEM_NOT_FOUND = "Mục này không tồn tại hoặc đã bị xoá";
export const USER_NOT_SPACE_MEMBER = "Người được chọn không phải thành viên của space này";

const WORK_ITEM_ACCESS_SELECT = {
  id: true,
  title: true,
  spaceId: true,
  securityLevelId: true,
  typeId: true,
  parentId: true,
  sprintId: true,
  releaseId: true,
  assigneeId: true,
  reporterId: true,
  ownerId: true,
  status: true,
  taskNumber: true,
  taskCode: true,
  goalId: true,
  area: true,
} satisfies Prisma.WorkItemSelect;

/** Các cột loadVisibleWorkItem trả về. Cần thêm cột thì query riêng SAU khi đã kiểm quyền. */
export type AccessibleWorkItem = Prisma.WorkItemGetPayload<{ select: typeof WORK_ITEM_ACCESS_SELECT }>;

/**
 * Điều kiện Prisma "người gọi xem được work item": security level (không bypass ADMIN) VÀ
 * (ADMIN: mọi item, kể cả item không thuộc space; người khác: item thuộc space mình là thành viên, trừ space loại Dự án khi thiếu
 * quyền "Xem Dự án & Công việc" — OGS-146) VÀ bảng quyền V6.3 theo vai trò × Không gian (OGS-174, work-view-model.ts).
 * Luôn có dạng `{ AND: [...] }` (spread cạnh `OR` / `space` của người gọi không ghi đè được), nhưng hãy gộp bằng
 * `{ AND: [readableWorkItemWhere(session), filterCuaBan] }`. Subtask: `{ workItem: readableWorkItemWhere(session) }`.
 */
export function readableWorkItemWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  const security = securityLevelWhere(session.user.id);
  // OGS-148: agent / MCP (kể cả bot toàn quyền ADMIN) không bao giờ đọc việc của space HR & FIN — mọi đường đọc của agent đi qua đây.
  const hrFin = isAiCaller() ? [hrFinHiddenWhere(session)] : [];
  if (isSystemAdmin(session)) return { AND: [security, ...hrFin] };
  // OGS-374: CEO V6.3 (người thật) xem / sửa / xoá việc ở MỌI space, kể cả không là thành viên (Mức bảo mật vẫn áp).
  if (ceoCaller(session)) return { AND: [security] };
  const allowed = allowedSpaceTypeWhere(session.user.blockedSpaceTypes);
  // OGS-174: bảng quyền V6.3 (vai trò × Không gian) chồng lên thành viên space + Mức bảo mật. CEO / Admin / bot: {} (không giới hạn thêm).
  const byRole = workViewWhere(session.user.workScope);
  const inMySpace: Prisma.WorkItemWhereInput = { space: { members: { some: { userId: session.user.id } }, ...allowed } };
  // OGS-235: nhóm Tài chính thấy thêm việc Finance MÌNH TẠO ở space HR & FIN dù không là thành viên (không thấy việc người khác).
  const spaceRule = isFinCreatorViewer(session) ? { OR: [inMySpace, finCreatorItemWhere(session.user.id)] } : inMySpace;
  return { AND: [security, spaceRule, byRole, ...hrFin] };
}

/**
 * Nạp work item nếu người gọi xem được. Không có hoặc không được xem → ActionError(WORK_ITEM_NOT_FOUND) (cùng 1 câu).
 * Id không phải chuỗi 1–40 ký tự → ActionError("Mã work item không hợp lệ").
 */
export async function loadVisibleWorkItem(session: AuthzSession, id: unknown): Promise<AccessibleWorkItem> {
  const workItemId = assertId(id, "Mã work item");
  const item = await db.workItem.findFirst({
    where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
    select: WORK_ITEM_ACCESS_SELECT,
  });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return item;
}

/** Câu báo khi thiếu quyền `level` trên 1 work item. */
export function workItemDeniedMessage(level: AccessLevel): string {
  const rule = resolveAccessLevel(level);
  if (rule.kind === "read") return WORK_ITEM_NOT_FOUND;
  if (rule.kind === "manage") return MANAGE_DENIED;
  if (rule.action === "create") return "Bạn không có quyền tạo mục trong space này";
  if (rule.action === "delete") return "Bạn không có quyền xoá mục này";
  if (rule.action === "edit") return "Bạn không có quyền sửa mục này";
  return spaceDeniedMessage(level);
}

/** Người tạo / được giao / phụ trách của item — để kiểm quyền "của mình" (issue.edit_own / issue.delete_own). */
export interface WorkItemOwnership {
  spaceId: string | null;
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  /** Có id (+ cha) → việc thuộc dự án mình là PIC / người tạo / người tham gia cũng tính là "của mình" (2026-11-27). */
  id?: string;
  parentId?: string | null;
  /** Không gian của việc (OGS-171). Có → áp luật CEO chỉ xem / duyệt việc FIN (OGS-201). */
  area?: string | null;
}

/**
 * Lý do bị chặn khi làm `level` trên item (null = được phép). Không throw. Gọi SAU loadVisibleWorkItem.
 * ADMIN luôn được; item không thuộc space → chỉ ADMIN; còn lại theo quyền của space (docs/AUTHZ.md). Sửa / xoá: có
 * quyền "của người khác" (issue.edit / issue.delete) là được, không thì cần quyền "của mình" VÀ item do mình tạo / được
 * giao / phụ trách — HOẶC item thuộc dự án mình là PIC / người tạo / người tham gia (người thật, không phải bot — owner
 * 2026-11-27, myProjectItemIds; cần truyền `id`). Truyền item THIẾU cột chủ (chỉ spaceId) → chỉ quyền "của người khác"
 * mới qua (chặt hơn, không lộ).
 */
export async function workItemDeniedReason(
  session: AuthzSession,
  item: WorkItemOwnership,
  level: AccessLevel,
): Promise<string | null> {
  if (isSystemAdmin(session)) return null;
  if (!item.spaceId) return workItemDeniedMessage(level);
  // OGS-374 (Anna chốt OGS-366): CEO V6.3 sửa / xoá được việc ở mọi space, kể cả space HR & FIN / việc Không gian Finance.
  if (ceoCaller(session) && ceoPowerAllows(level)) return null;
  // OGS-201: CEO (không kèm vai Finance) chỉ xem / duyệt việc Không gian Finance — tạo / sửa / xoá bị chặn ở máy chủ.
  if (finTaskWriteBlocked(session.user.workScope, item.area, resolveSpacePermission(level))) return TASK_AREA_MSG.financeReadOnly;
  const found = await getSpaceMembership(item.spaceId, session.user.id);
  // OGS-146: space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" = như không phải thành viên.
  const membership = found && !isSpaceTypeBlocked(session.user.blockedSpaceTypes, found.spaceType) ? found : null;
  const actor = { userId: session.user.id, spaceId: item.spaceId, isAdmin: false, membership };
  const isOwn = isOwnedBy(session.user.id, item.reporterId, item.assigneeId, item.ownerId);
  if (decideOwnedAccess(actor, level, isOwn)) return null;
  // OGS-235: nhóm Tài chính không là thành viên space HR & FIN vẫn sửa được việc Finance mình tạo (không xoá / quản trị).
  if (!membership && item.reporterId === session.user.id && item.area === "FINANCE" && isFinCreatorViewer(session)) {
    const space = await db.space.findUnique({ where: { id: item.spaceId }, select: { type: true } });
    const facts = { viewerId: session.user.id, finCreator: true, spaceType: space?.type, reporterId: item.reporterId, area: item.area };
    if (finCreatorAllows(facts, resolveSpacePermission(level))) return null;
  }
  // Chỉ tra dự án khi quyền "của mình" đủ cho level này (tránh truy vấn thừa với Người xem / level không có cặp "của mình").
  if (!isOwn && item.id && decideOwnedAccess(actor, level, true)) {
    const inMyProject = await myProjectItemIds(session.user.id, [{ id: item.id, parentId: item.parentId }]);
    if (inMyProject.has(item.id)) return null;
  }
  return workItemDeniedMessage(level);
}

/** OGS-201: thao tác hàng loạt / tạo việc chạm việc Không gian Finance mà người gọi là CEO chỉ xem → ném câu chặn. */
export function assertFinTaskWritable(session: AuthzSession, areas: readonly (string | null | undefined)[], level: AccessLevel = "edit"): void {
  if (isSystemAdmin(session)) return;
  const key = resolveSpacePermission(level);
  if (areas.some((area) => finTaskWriteBlocked(session.user.workScope, area, key))) throw new ActionError(TASK_AREA_MSG.financeReadOnly);
}

/** Như workItemDeniedReason nhưng ném ActionError khi bị chặn. Gọi SAU loadVisibleWorkItem. */
export async function assertCanEditWorkItem(
  session: AuthzSession,
  item: WorkItemOwnership,
  level: AccessLevel = "edit",
): Promise<void> {
  const reason = await workItemDeniedReason(session, item, level);
  if (reason) throw new ActionError(reason);
}

// ---------- FK cùng space ----------

/** Model có cột spaceId mà client hay gửi id vào (FK của work item, nhãn, test case…). */
export type SpaceScopedModel =
  | "workItem"
  | "workItemType"
  | "sprint"
  | "release"
  | "crmPipelineStage"
  | "crmCustomer"
  | "label"
  | "testCase"
  | "bug"
  | "securityLevel"
  | "customField"
  | "spaceSheet"
  | "crmLeadSource";

const MODEL_LABEL: Record<SpaceScopedModel, string> = {
  workItem: "Work item",
  workItemType: "Loại work item",
  sprint: "Sprint",
  release: "Release",
  crmPipelineStage: "Giai đoạn pipeline",
  crmCustomer: "Khách hàng",
  label: "Nhãn",
  testCase: "Test case",
  bug: "Bug",
  securityLevel: "Security level",
  customField: "Trường tuỳ chỉnh",
  spaceSheet: "Sheet",
  crmLeadSource: "Nguồn lead",
};

export interface SameSpaceFkOptions {
  /** Tên hiện trong câu báo lỗi (mặc định theo model). */
  label?: string;
  /**
   * BẮT BUỘC với model "workItem" (parent, link, epic…): item đích còn phải qua security level của user này
   * (truyền session.user.id). Thiếu → lỗi lập trình (Error, không phải ActionError). Model khác bỏ qua.
   */
  visibleTo?: string;
}
/** Options cho model "workItem": visibleTo bắt buộc. */
export type WorkItemFkOptions = SameSpaceFkOptions & { visibleTo: string };
type NonWorkItemModel = Exclude<SpaceScopedModel, "workItem">;

async function existsInSpace(model: SpaceScopedModel, id: string, spaceId: string, visibleTo?: string): Promise<boolean> {
  const where = { id, spaceId };
  const select = { id: true } as const;
  switch (model) {
    case "workItem":
      return !!(await db.workItem.findFirst({
        where: visibleTo ? { AND: [where, securityLevelWhere(visibleTo)] } : where,
        select,
      }));
    case "workItemType":
      return !!(await db.workItemType.findFirst({ where, select }));
    case "sprint":
      return !!(await db.sprint.findFirst({ where, select }));
    case "release":
      return !!(await db.release.findFirst({ where, select }));
    case "crmPipelineStage":
      return !!(await db.crmPipelineStage.findFirst({ where, select }));
    case "crmCustomer":
      return !!(await db.crmCustomer.findFirst({ where, select }));
    case "label":
      return !!(await db.label.findFirst({ where, select }));
    case "testCase":
      return !!(await db.testCase.findFirst({ where, select }));
    case "bug":
      return !!(await db.bug.findFirst({ where, select }));
    case "securityLevel":
      return !!(await db.securityLevel.findFirst({ where, select }));
    case "customField":
      return !!(await db.customField.findFirst({ where, select }));
    case "spaceSheet":
      return !!(await db.spaceSheet.findFirst({ where, select }));
    case "crmLeadSource":
      return !!(await db.crmLeadSource.findFirst({ where, select }));
  }
}

/**
 * FK bắt buộc: `id` phải là dòng của `model` thuộc ĐÚNG `spaceId` (chặn gắn chéo space).
 * Không có, khác space, hoặc `spaceId` null (item không thuộc space nào) → ActionError(`${label} không tồn tại trong
 * space này`) (cùng 1 câu). Trả id đã kiểm.
 * Model "workItem": phải truyền `{ visibleTo: session.user.id }` — item đích bị security level ẩn cũng báo "không tồn tại".
 */
export async function assertSameSpaceFk(
  spaceId: string | null,
  model: "workItem",
  id: unknown,
  options: WorkItemFkOptions,
): Promise<string>;
export async function assertSameSpaceFk(
  spaceId: string | null,
  model: NonWorkItemModel,
  id: unknown,
  options?: SameSpaceFkOptions,
): Promise<string>;
export async function assertSameSpaceFk(
  spaceId: string | null,
  model: SpaceScopedModel,
  id: unknown,
  options: SameSpaceFkOptions = {},
): Promise<string> {
  if (!Object.hasOwn(MODEL_LABEL, model)) throw new Error(`assertSameSpaceFk: model không hỗ trợ "${String(model)}"`);
  if (model === "workItem" && !options.visibleTo) {
    throw new Error('assertSameSpaceFk(…, "workItem", …) cần { visibleTo: session.user.id }');
  }
  const label = options.label ?? MODEL_LABEL[model];
  const fkId = assertId(id, label);
  const visibleTo = model === "workItem" ? options.visibleTo : undefined;
  if (spaceId === null || !(await existsInSpace(model, fkId, assertId(spaceId, "spaceId"), visibleTo))) {
    throw new ActionError(`${label} không tồn tại trong space này`);
  }
  return fkId;
}

/** FK trong bản vá: undefined → undefined (giữ nguyên), null / "" → null (gỡ), còn lại như assertSameSpaceFk. */
export async function assertOptionalSameSpaceFk(
  spaceId: string | null,
  model: "workItem",
  id: unknown,
  options: WorkItemFkOptions,
): Promise<string | null | undefined>;
export async function assertOptionalSameSpaceFk(
  spaceId: string | null,
  model: NonWorkItemModel,
  id: unknown,
  options?: SameSpaceFkOptions,
): Promise<string | null | undefined>;
export async function assertOptionalSameSpaceFk(
  spaceId: string | null,
  model: SpaceScopedModel,
  id: unknown,
  options: SameSpaceFkOptions = {},
): Promise<string | null | undefined> {
  if (id === undefined) return undefined;
  if (id === null || id === "") return null;
  return model === "workItem"
    ? assertSameSpaceFk(spaceId, model, id, options as WorkItemFkOptions)
    : assertSameSpaceFk(spaceId, model, id, options);
}

// ---------- Người được giao / người báo cáo ----------

/**
 * userId (assignee / reporter / PIC…) phải là thành viên của space. Global ADMIN cũng được nhận (xem được mọi space).
 * `spaceId` null (item không thuộc space nào, chỉ ADMIN xem được) → chỉ nhận ADMIN.
 * Không hợp lệ → ActionError(USER_NOT_SPACE_MEMBER). Trả id đã kiểm.
 */
export async function assertSpaceMemberUser(
  spaceId: string | null,
  userId: unknown,
  label = "Người được chọn",
): Promise<string> {
  const id = assertId(userId, label);
  if (spaceId !== null && (await getSpaceMemberRole(assertId(spaceId, "spaceId"), id))) return id;
  const user = await db.user.findUnique({ where: { id }, select: { role: true } });
  if (user?.role === "ADMIN") return id;
  throw new ActionError(USER_NOT_SPACE_MEMBER);
}

/** Bản vá: undefined → undefined, null / "" → null (bỏ giao), còn lại như assertSpaceMemberUser. */
export async function assertOptionalSpaceMemberUser(
  spaceId: string | null,
  userId: unknown,
  label = "Người được chọn",
): Promise<string | null | undefined> {
  if (userId === undefined) return undefined;
  if (userId === null || userId === "") return null;
  return assertSpaceMemberUser(spaceId, userId, label);
}
