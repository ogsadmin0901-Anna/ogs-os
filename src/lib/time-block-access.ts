import type { Prisma, SpaceType, WorkItemIntake } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getSpaceAccess } from "@/lib/authz";
import { filterVisibleWorkItems } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { hrFinVisibilityWhere } from "@/lib/hr-fin/hr-fin-model";
import { allowedSpaceTypeWhere, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { calendarTaskScopeWhere } from "@/lib/calendar-task-scope-model";
import { workViewWhere, type WorkViewScope } from "@/lib/tasks/work-view-model";

// Phân quyền Calendar (menu trái → /calendar, QMSDEV-1/7): mỗi người 1 lịch, dùng chung cho mọi space. Giữ luật của
// tab Calendar cũ trong space, chỉ mở rộng ra mọi space:
// File THƯỜNG (không "use server": export ở đó thành endpoint public) — chỉ import từ server, KHÔNG từ client (có db).
//  - Xem lịch người khác: người cùng ít nhất 1 space với mình (chỉ xem). Admin hệ thống: mọi người.
//  - Lịch của CHÍNH MÌNH (canWriteOwn): cần "Sửa việc của mình" (issue.edit_own) ở space của việc gắn kèm; khối không gắn
//    việc: ở ít nhất 1 space. Người chỉ có vai trò "Người xem" → lịch chỉ xem (như tab Calendar cũ trong space).
//  - Xếp / sửa / xoá lịch của người khác: Admin hệ thống (mọi người) hoặc người có quyền "calendar.manage" — "Xếp lịch
//    cho người khác" — trong 1 space (thành viên space đó; Owner luôn có quyền này).
//  - Sửa / kéo / xoá 1 sự kiện: chủ lịch, người tạo, hoặc người xếp lịch hộ được chủ lịch — và phải xem được công việc
//    gắn kèm (security level), nếu không chỉ hiện "Bận". Người tham gia chỉ xem.
//  - Gắn công việc: việc thuộc space mình truy cập được + xem được (security level). Subtask theo việc cha.

export interface CalendarAccess {
  actorId: string;
  /** Tên hiển thị trong thông báo. */
  actorName: string;
  /** Admin hệ thống: thấy việc của mọi space (vẫn theo security level), xem / xếp lịch của mọi người. */
  isAdmin: boolean;
  /** Người mình xếp lịch hộ được: "all" (Admin) hoặc thành viên các space mình có "calendar.manage" (gồm cả mình). */
  manageable: "all" | ReadonlySet<string>;
  /** Space mình có "Sửa việc của mình" (xếp lịch của chính mình cho việc của space đó): "all" = Admin. */
  ownWritable: "all" | ReadonlySet<string>;
  /** OGS-146: loại space bị chặn (thiếu quyền "Xem Dự án & Công việc") — việc của space đó không hiện trên lịch. */
  blockedSpaceTypes: readonly SpaceType[];
  /** OGS-174: phạm vi xem việc theo vai trò × Không gian (bảng quyền V6.3) của người xem. */
  workScope: WorkViewScope;
}

/** Lịch của chính mình chỉ xem (thiếu "Sửa việc của mình"). */
export const OWN_CALENDAR_READ_ONLY =
  "Bạn chỉ có quyền xem lịch — cần quyền “Sửa việc của mình” (trong space của việc) để xếp lịch";

/** Work item mang security level — quyết định ai xem được block / subtask gắn với nó. */
export type SecuredWorkItem = { id: string; securityLevelId: string | null };

/** Người dùng hiện tại (đã đăng nhập, chưa bị khoá) + những người mình xếp lịch hộ được. */
export async function requireCalendarAccess(): Promise<CalendarAccess> {
  const session = await requireAuth();
  const actorId = session.user.id;
  const isAdmin = session.user.role === "ADMIN";
  let manageable: CalendarAccess["manageable"] = "all";
  let ownWritable: CalendarAccess["ownWritable"] = "all";
  if (!isAdmin) {
    // Quyền HIỆU LỰC theo vai trò trong từng space (src/lib/authz.ts) — space mình có "Xếp lịch cho người khác".
    const memberships = await db.spaceMember.findMany({ where: { userId: actorId }, select: { spaceId: true } });
    const spaceAccess = await Promise.all(
      memberships.map((row) => getSpaceAccess(session, row.spaceId).catch(() => null)),
    );
    const managedSpaceIds = spaceAccess.flatMap((access) =>
      access?.permissions.includes("calendar.manage") ? [access.spaceId] : [],
    );
    ownWritable = new Set(spaceAccess.flatMap((access) => (access?.canEditOwn ? [access.spaceId] : [])));
    const rows = managedSpaceIds.length
      ? await db.spaceMember.findMany({ where: { spaceId: { in: managedSpaceIds } }, select: { userId: true } })
      : [];
    manageable = new Set([actorId, ...rows.map((row) => row.userId)]);
  }
  return {
    actorId,
    actorName: session.user.name?.trim() || "Ai đó",
    isAdmin,
    manageable,
    ownWritable,
    blockedSpaceTypes: session.user.blockedSpaceTypes,
    workScope: session.user.workScope,
  };
}

/**
 * Xếp / sửa / xoá khối trên lịch của CHÍNH MÌNH: Admin; khối gắn việc của space `spaceId` → có "Sửa việc của mình" ở
 * space đó; khối không gắn việc (null) → có quyền đó ở ít nhất 1 space.
 */
export function canWriteOwn(access: CalendarAccess, spaceId: string | null): boolean {
  if (access.ownWritable === "all") return true;
  return spaceId ? access.ownWritable.has(spaceId) : access.ownWritable.size > 0;
}

/** Như canWriteOwn nhưng ném ActionError(OWN_CALENDAR_READ_ONLY). */
export function assertCanWriteOwn(access: CalendarAccess, spaceId: string | null): void {
  if (!canWriteOwn(access, spaceId)) throw new ActionError(OWN_CALENDAR_READ_ONLY);
}

/** Mình xếp / sửa lịch của `userId` được không (chính mình, Admin, hoặc có "calendar.manage" ở 1 space có người đó). */
export function canManageUser(access: CalendarAccess, userId: string): boolean {
  return userId === access.actorId || access.manageable === "all" || access.manageable.has(userId);
}

/** Điều kiện Prisma: người mình xem được lịch — Admin: mọi người; còn lại: người cùng ít nhất 1 space với mình. */
export function viewablePeopleWhere(access: CalendarAccess): Prisma.UserWhereInput {
  if (access.isAdmin) return { locked: false };
  return {
    locked: false,
    OR: [
      { id: access.actorId },
      { spaceMembers: { some: { space: { members: { some: { userId: access.actorId } } } } } },
    ],
  };
}

const NOT_VIEWABLE = "Bạn không có quyền xem lịch của người này";

/** Lịch của ai: bỏ trống / "me" = mình; người khác phải xem được (cùng space, hoặc Admin). */
export async function resolveCalendarPerson(access: CalendarAccess, person: string | null | undefined): Promise<string> {
  if (!person || person === "me" || person === access.actorId) return access.actorId;
  const user = await db.user.findFirst({ where: { AND: [{ id: person }, viewablePeopleWhere(access)] }, select: { id: true } });
  if (!user) throw new ActionError(NOT_VIEWABLE);
  return user.id;
}

/**
 * Luật sửa / kéo / xoá block (chưa tính công việc gắn kèm bị ẩn — xem loadEditableBlock): lịch của người khác mình xếp hộ
 * được (Admin / "calendar.manage"); khối trên lịch của mình hoặc do mình tạo → canWriteOwn theo space của khối.
 */
export function canEditBlock(
  access: CalendarAccess,
  block: { userId: string; createdById: string; spaceId: string | null },
): boolean {
  if (block.userId !== access.actorId && canManageUser(access, block.userId)) return true;
  const mine = block.userId === access.actorId || block.createdById === access.actorId;
  return mine && canWriteOwn(access, block.spaceId);
}

/** Id các space người xem truy cập được (null = Admin, mọi space; bỏ space loại bị chặn — OGS-146). */
export async function accessibleSpaceIds(access: CalendarAccess): Promise<Set<string> | null> {
  if (access.isAdmin) return null;
  const blocked = access.blockedSpaceTypes;
  const rows = await db.spaceMember.findMany({
    where: { userId: access.actorId, ...(blocked.length ? { space: allowedSpaceTypeWhere(blocked) } : {}) },
    select: { spaceId: true },
  });
  return new Set(rows.map((row) => row.spaceId));
}

/** Điều kiện Prisma: work item thuộc space người xem truy cập được (Admin: mọi space; bỏ space loại bị chặn — OGS-146) + bảng quyền V6.3. */
export function accessibleItemWhere(access: CalendarAccess): Prisma.WorkItemWhereInput {
  if (access.isAdmin) return { spaceId: { not: null } };
  return {
    AND: [
      { space: { members: { some: { userId: access.actorId } }, ...allowedSpaceTypeWhere(access.blockedSpaceTypes) } },
      // OGS-174: bảng quyền V6.3 (vai trò × Không gian) — như readableWorkItemWhere.
      workViewWhere(access.workScope),
    ],
  };
}

/**
 * Việc hiện trên Calendar (hạn chót, panel "Việc cần làm", ô tìm việc): space truy cập được, KHÔNG gồm space CRM
 * (deal bán hàng không xếp lịch ở đây) và space loại đã ngừng. `spaceId` = chỉ 1 space.
 */
export function calendarItemWhere(access: CalendarAccess, spaceId?: string | null): Prisma.WorkItemWhereInput {
  return {
    AND: [
      accessibleItemWhere(access),
      // OGS-148: việc HR & FIN chỉ Admin hệ thống + thành viên space đó thấy trên Lịch (agent / MCP không bao giờ).
      hrFinVisibilityWhere({ userId: access.actorId, isAdmin: access.isAdmin, isAi: isAiCaller() }),
      { space: { type: { notIn: ["CRM", "DISCOVERY"] } } },
      ...(spaceId ? [{ spaceId }] : []),
    ],
  };
}

/**
 * Việc trên Lịch cá nhân — hạn chót (dòng "Cả ngày") và panel "Việc cần làm" (OGS-146): như calendarItemWhere nhưng GỒM việc của space
 * CRM (Clients — dự án & việc của khách), chỉ bỏ Deal. Nhân viên thiếu quyền "Xem Dự án & Công việc" chỉ làm việc trong Clients, nên
 * bỏ cả space CRM thì Lịch của họ không còn việc có hạn nào. `spaceId` = chỉ 1 space.
 */
export function calendarTaskWhere(access: CalendarAccess, spaceId?: string | null): Prisma.WorkItemWhereInput {
  return {
    AND: [
      accessibleItemWhere(access),
      // OGS-148: như calendarItemWhere — việc HR & FIN chỉ Admin hệ thống + thành viên space đó thấy (agent / MCP không bao giờ).
      hrFinVisibilityWhere({ userId: access.actorId, isAdmin: access.isAdmin, isAi: isAiCaller() }),
      ...calendarTaskScopeWhere(spaceId),
    ],
  };
}

async function canAccessSpace(access: CalendarAccess, spaceId: string | null): Promise<boolean> {
  if (!spaceId) return false;
  if (access.isAdmin) return true;
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId: access.actorId } },
    select: { space: { select: { type: true } } },
  });
  // OGS-146: space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" = như không phải thành viên.
  return member !== null && !isSpaceTypeBlocked(access.blockedSpaceTypes, member.space.type);
}

/** Id các work item `userId` được xem (security level) — 1 truy vấn cho cả lô. */
export async function visibleWorkItemIds(items: SecuredWorkItem[], userId: string): Promise<Set<string>> {
  if (items.length === 0) return new Set();
  const visible = await filterVisibleWorkItems(items, userId);
  return new Set(visible.map((item) => item.id));
}

/**
 * Điều kiện Prisma cùng luật filterVisibleWorkItems (không có security level, hoặc user là thành viên
 * level đó) — lọc ngay trong truy vấn để `take` / LIMIT trả đủ số dòng.
 */
export function visibleWorkItemWhere(userId: string): Prisma.WorkItemWhereInput {
  return { OR: [{ securityLevelId: null }, { securityLevel: { members: { some: { userId } } } }] };
}

/** Chủ lịch phải xem được công việc gắn với block trên lịch của họ. */
export async function assertOwnerCanSee(item: SecuredWorkItem, ownerId: string): Promise<void> {
  if (!(await visibleWorkItemIds([item], ownerId)).has(item.id)) {
    throw new ActionError("Người được xếp lịch không có quyền xem công việc gắn với khối thời gian này");
  }
}

/**
 * Việc người xem dùng được trên lịch: thuộc space người xem truy cập được + xem được (security level).
 * Cùng 1 câu cho "không có" và "không được xem" → không lộ sự tồn tại của việc bị giới hạn.
 */
export async function assertUsableItem<T extends SecuredWorkItem & { spaceId: string | null }>(
  access: CalendarAccess,
  item: T | null | undefined,
  notFound: string,
): Promise<T> {
  const usable =
    item !== null &&
    item !== undefined &&
    (await canAccessSpace(access, item.spaceId)) &&
    (await visibleWorkItemIds([item], access.actorId)).has(item.id);
  if (!item || !usable) throw new ActionError(notFound);
  return item;
}

const LINK_NOT_FOUND = "Không tìm thấy công việc này (hoặc bạn không có quyền xem)";
const SUBTASK_NOT_FOUND = "Không tìm thấy subtask này (hoặc bạn không có quyền xem)";

/**
 * Discovery: chỉ việc đã vào Backlog (intake ACCEPTED — Làm ngay) mới xếp lịch được — kể cả qua subtask của nó. Kiểm SAU
 * assertUsableItem để không lộ trạng thái của việc người thao tác không xem được.
 */
function assertSchedulable(intake: WorkItemIntake): void {
  if (intake === "ACCEPTED") return;
  throw new ActionError(
    intake === "DECLINED"
      ? "Việc đã bị Không làm — không xếp lịch được"
      : "Việc đang ở Discovery — bấm Làm ngay trước khi xếp lịch",
  );
}

/** Work item gắn vào block: người thao tác dùng được, chủ lịch cũng xem được, đã quyết định làm. */
export async function requireLinkableWorkItem(
  access: CalendarAccess,
  workItemId: string,
  ownerId: string,
): Promise<{ id: string; title: string; spaceId: string | null }> {
  const item = await db.workItem.findUnique({
    where: { id: workItemId },
    select: { id: true, title: true, spaceId: true, securityLevelId: true, intake: true },
  });
  const linked = await assertUsableItem(access, item, LINK_NOT_FOUND);
  if (ownerId !== access.actorId) await assertOwnerCanSee(linked, ownerId);
  assertSchedulable(linked.intake);
  return { id: linked.id, title: linked.title, spaceId: linked.spaceId };
}

/**
 * Subtask gắn vào block: luật quyền theo việc cha. Trả kèm `workItemId` = việc cha → block luôn gắn đúng việc cha.
 */
export async function requireLinkableSubtask(
  access: CalendarAccess,
  subtaskId: string,
  ownerId: string,
): Promise<{ id: string; title: string; workItemId: string; spaceId: string | null }> {
  const subtask = await db.subtask.findUnique({
    where: { id: subtaskId },
    select: { id: true, title: true, workItem: { select: { id: true, spaceId: true, securityLevelId: true, intake: true } } },
  });
  if (!subtask) throw new ActionError(SUBTASK_NOT_FOUND);
  const parent = await assertUsableItem(access, subtask.workItem, SUBTASK_NOT_FOUND);
  if (ownerId !== access.actorId) await assertOwnerCanSee(parent, ownerId);
  assertSchedulable(parent.intake);
  return { id: subtask.id, title: subtask.title, workItemId: parent.id, spaceId: parent.spaceId };
}

/** Người tham gia hợp lệ: user đang hoạt động (không bị khoá), bỏ chủ lịch. Id lạ → báo lỗi. */
export async function resolveAttendees(ids: readonly string[], ownerId: string): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== ownerId);
  if (wanted.length === 0) return [];
  const users = await db.user.findMany({ where: { id: { in: wanted }, locked: false }, select: { id: true } });
  if (users.length !== wanted.length) throw new ActionError("Có người tham gia không tồn tại hoặc đã bị khoá");
  return wanted;
}

/** Sản phẩm gắn cho sự kiện tự do: null = bỏ gắn; id lạ → báo lỗi (sản phẩm dùng chung, ai cũng chọn được). */
export async function resolveBlockProduct(productId: string | null): Promise<string | null> {
  if (!productId) return null;
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại (có thể đã bị xoá) — hãy tải lại trang");
  return product.id;
}

/** Trong `ids`, những người mình xem được lịch (như viewablePeopleWhere) — 1 truy vấn cho cả lô. */
export async function viewableUserIds(access: CalendarAccess, ids: readonly string[]): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Set();
  const rows = await db.user.findMany({ where: { AND: [{ id: { in: wanted } }, viewablePeopleWhere(access)] }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}
