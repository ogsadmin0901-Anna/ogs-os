import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { getSpaceAccess, readableWorkItemWhere } from "@/lib/authz";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { enforceRouteGate } from "@/lib/rbac/forbidden";
import { deniedRedirectHref, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { getAgentUserIds, withAgentsForSpace } from "@/lib/system-users-server";
import { FIN_CREATOR_UI_PERMISSIONS } from "@/lib/tasks/fin-creator-model";
import { finCreatorPeople, isFinCreatorItemInSpace } from "@/lib/tasks/fin-creator-server";
import { loadTaskTarget } from "@/lib/tasks/task-core-read";
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import type { SpacePermission } from "@/lib/space-permissions";
import { getWorkItem } from "@/actions/work-items";
import { getSpaceMembers } from "@/actions/spaces";
import { getTaskReviewState } from "@/actions/task-review";
import { contextTrail, isWorkerDetailItem, spaceWorkItemHref, workKindLabel } from "./my-work-item-model";
import { isFinanceSpaceKey } from "@/lib/spaces/space-frame-model";

// OGS-242: nạp màn chi tiết việc gọn (/my-work/<id>). Luật xem GIỮ ĐÚNG trang việc trong không gian (spaces/[spaceId]/layout.tsx +
// work-items/[itemId]/page.tsx): đọc việc qua readableWorkItemWhere (Riêng tư, Mức bảo mật, quyền theo dự án, HR & FIN), chặn theo
// đường dẫn của space (enforceRouteGate — màn Không có quyền), loại space bị chặn (OGS-146), thành viên space (getSpaceAccess) hoặc ngoại
// lệ việc Finance tự tạo (OGS-235). Không xem được → "denied" (không lộ việc có tồn tại hay không). Việc không phải Task / giao Agent AI
// → chuyển sang trang việc trong không gian.

export type WorkItemDetail = NonNullable<Awaited<ReturnType<typeof getWorkItem>>>;

export interface MyWorkItemPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
  isAgent: boolean;
}

export interface MyWorkItemData {
  item: WorkItemDetail;
  spaceId: string;
  spaceKey: string;
  spaceName: string;
  spaceType: string | null;
  viewerId: string;
  /** Quyền UI trong space của việc (ẩn / khoá nút — máy chủ vẫn tự kiểm). */
  permissions: readonly SpacePermission[];
  members: MyWorkItemPerson[];
  /** Cấp của dòng ngữ cảnh (Khách → Nhãn → loại việc…). */
  context: string[];
  projectName: string | null;
  /** Trang Nhãn hàng của việc — null = việc không có Nhãn (ẩn nút "Mở Nhãn hàng"). */
  brandHref: string | null;
  /** Việc thuộc dự án người xem tham gia → sửa như việc của mình (như trang cũ). */
  projectEditor: boolean;
  review: {
    reviewFlow: boolean;
    pendingLevel: number | null;
    reviewer: { id: string; name: string } | null;
    hrFin: boolean;
  };
}

export type MyWorkItemLoad = { kind: "denied" } | { kind: "redirect"; href: string } | { kind: "ok"; data: MyWorkItemData };

const DENIED: MyWorkItemLoad = { kind: "denied" };

export async function loadMyWorkItem(session: AuthSession, itemId: string): Promise<MyWorkItemLoad> {
  if (!isId(itemId)) return DENIED;
  const head = await db.workItem.findFirst({
    where: { AND: [{ id: itemId }, readableWorkItemWhere(session)] },
    select: { id: true, spaceId: true, assigneeId: true, workItemType: { select: { name: true } } },
  });
  if (!head?.spaceId) return DENIED;
  const spaceId = head.spaceId;

  // Như layout space: chặn theo đường dẫn (người có vai trò V6.3) → màn Không có quyền; loại space bị chặn → về Việc của tôi.
  await enforceRouteGate(session.user.id, `/spaces/${spaceId}`);
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true, name: true, type: true } });
  if (!space) return DENIED;
  if (isSpaceTypeBlocked(session.user.blockedSpaceTypes, space.type)) return { kind: "redirect", href: deniedRedirectHref(MY_WORK_HREF, "projects") };

  const access = await getSpaceAccess(session, spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) return null;
    throw err;
  });
  const finCreator = !access && (await isFinCreatorItemInSpace(session, spaceId, itemId));
  if (!access && !finCreator) return DENIED;

  // OGS-381: việc space FIN (mở từ link cũ / nơi không biết mã space — Lịch, Khối lượng việc…) → trang việc trong khung Báo cáo & Tài chính.
  // Người xem được ở đây cũng xem được ở đó (thành viên, hoặc người Tài chính tạo việc — layout space mở riêng trang đó).
  if (isFinanceSpaceKey(space.key)) return { kind: "redirect", href: spaceWorkItemHref(spaceId, itemId) };

  const agentIds = await getAgentUserIds();
  if (!isWorkerDetailItem({ typeName: head.workItemType?.name, assigneeIsAgent: !!head.assigneeId && agentIds.has(head.assigneeId) })) {
    return { kind: "redirect", href: spaceWorkItemHref(spaceId, itemId) };
  }

  const [item, people, target, review] = await Promise.all([
    getWorkItem(itemId),
    finCreator
      ? finCreatorPeople(session, spaceId).then((list) => list.map((p) => ({ ...p, isAgent: false })))
      : getSpaceMembers(spaceId).then((list) => withAgentsForSpace(spaceId, list)),
    loadTaskTarget(session, itemId).catch(() => null),
    getTaskReviewState(itemId),
  ]);
  if (!item) return DENIED;

  const [projectIds, brand] = await Promise.all([
    myProjectItemIds(session.user.id, [{ id: item.id, parentId: item.parentId }]),
    target?.brand
      ? db.customerBrand.findUnique({ where: { id: target.brand.id }, select: { id: true, customerId: true, customer: { select: { name: true, spaceId: true } } } })
      : null,
  ]);
  const extra = item as unknown as { service?: { name: string } | null; taskGroup?: string | null };
  const customerName = target?.customer?.name ?? brand?.customer.name ?? item.customer?.name ?? null;
  const kind = workKindLabel({ service: target?.service?.name ?? extra.service?.name, taskGroup: extra.taskGroup, typeName: item.workItemType?.name });

  return {
    kind: "ok",
    data: {
      item,
      spaceId,
      spaceKey: space.key,
      spaceName: space.name,
      spaceType: space.type,
      viewerId: session.user.id,
      permissions: access ? access.permissions : FIN_CREATOR_UI_PERMISSIONS,
      members: people.map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null, isAgent: p.isAgent })),
      context: contextTrail({ customer: customerName, brand: target?.brand?.name, project: target?.project?.name, space: space.name, kind }),
      projectName: target?.project?.name ?? null,
      brandHref: brand ? brandPageHref(brand.customer.spaceId, brand.customerId, brand.id) : null,
      projectEditor: projectIds.has(item.id),
      review: {
        reviewFlow: review.reviewFlow && (!!review.reviewer || review.hrFin),
        pendingLevel: review.pendingLevel,
        reviewer: review.reviewer,
        hrFin: review.hrFin || isHrFinSpaceType(space.type),
      },
    },
  };
}
