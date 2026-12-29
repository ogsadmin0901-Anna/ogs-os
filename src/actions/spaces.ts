"use server";

import { DEAL_PIPELINE_STAGES } from "@/lib/crm/deal-model";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin, requireAuth } from "@/lib/require-auth";
import { requireSpaceManager } from "@/lib/space-access";
import { requirePermission } from "@/lib/rbac/require";
import { canDeleteSpace } from "@/lib/space-ownership";
import { cached, invalidateCache } from "@/lib/cache";
import { EPIC_TYPE_DEFAULTS } from "@/lib/epic-type";
import { defaultLeadSources } from "@/lib/crm/lead-sources";
import { ensureCustomerCatalogs } from "@/lib/crm/customer-catalogs-db";
import { ActionError } from "@/lib/action-error";
import { QUOTE_MSG } from "@/lib/quotes/quote-model";
import { parseInput } from "@/lib/validations/goal";
import { creatableSpaceTypes, isCreatableSpaceType } from "@/lib/space-types";
import {
  allowedSpaceWhere,
  assertId,
  assertSpaceAccess,
  assertSpaceConfigAccess,
  canAccessSpace,
  canAccessSpaceConfig,
  getSpaceMembership,
  isId,
  isSpaceConfigAdmin,
  isSpaceTypeBlockedFor,
  type AuthzSession,
} from "@/lib/authz";
import { PROJECTS_DENIED } from "@/lib/rbac/project-gate-model";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { assertNotLastOwner, ensureSpaceRoles, requireSpaceRole } from "@/lib/space-roles";
import { reviewSpacesLast } from "@/lib/review-accounts";
import { isReviewSpace } from "@/lib/review-accounts-server";
import { hrFinHiddenSpaceWhere } from "@/lib/hr-fin/hr-fin-access";
import { seedHrFinSpace } from "@/lib/hr-fin/hr-fin-server";

// Quyền (docs/AUTHZ.md): xem space (thông tin, thành viên, loại work item) = thành viên hoặc ADMIN; cấu hình space
// (tên / mô tả, thành viên, loại work item, xoá space) = "manage" ("space.manage": Owner, vai trò được cấp, ADMIN).
// Vai trò trong space (docs/SPACE-ROLES.md): action OWNER / MEMBER ở đây giữ để tương thích — gán vai trò dựng sẵn
// owner / member (đồng bộ enum). Vai trò khác: src/actions/space-roles.ts. Gán / gỡ Owner chỉ Owner / ADMIN.
// Không spread input client vào Prisma.

const MEMBER_ROLES = ["OWNER", "MEMBER"] as const;
type MemberRole = (typeof MEMBER_ROLES)[number];

const spaceName = z.string().trim().min(1, "Tên space bắt buộc").max(100, "Tên space tối đa 100 ký tự");
const spaceDescription = z.string().max(20_000, "Mô tả quá dài").nullish();

const createSpaceSchema = z.object({
  name: spaceName,
  key: z
    .string()
    .trim()
    .transform((key) => key.toUpperCase())
    // Mã space tối đa 3 ký tự (owner 2026-11-04: "mã chỉ được 3 chữ") — đầu mã việc, vd EXC-12. Space cũ dài hơn giữ nguyên.
    .pipe(z.string().regex(/^[A-Z0-9]{1,3}$/, "Mã space gồm tối đa 3 chữ cái in hoa / chữ số (vd EXC)")),
  description: spaceDescription,
  type: z.string().optional(),
});

/** Chỉ tên + mô tả. Đổi key / loại space không đi qua đây (strict: key lạ bị từ chối). */
const updateSpaceSchema = z.object({ name: spaceName.optional(), description: spaceDescription }).strict();

const workItemTypeFields = {
  name: z.string().trim().min(1, "Tên loại bắt buộc").max(50, "Tên loại tối đa 50 ký tự"),
  icon: z.string().trim().min(1, "Icon bắt buộc").max(10, "Icon tối đa 10 ký tự"),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/, "Màu không hợp lệ"),
  workflowStatuses: z
    .string()
    .max(5_000)
    .refine((raw) => {
      try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length <= 50 && parsed.every((s) => typeof s === "string" && s.length <= 50);
      } catch {
        return false;
      }
    }, "Danh sách trạng thái không hợp lệ")
    .nullish(),
  /** "Bắt buộc minh chứng" (OGS-35): bật thì việc loại này chỉ sang Xong khi có link kết quả / file đính kèm. */
  requireEvidence: z.boolean().optional(),
};
const createWorkItemTypeSchema = z.object({ spaceId: z.string(), ...workItemTypeFields });
const updateWorkItemTypeSchema = z
  .object({
    name: workItemTypeFields.name.optional(),
    icon: workItemTypeFields.icon.optional(),
    color: workItemTypeFields.color.optional(),
    workflowStatuses: workItemTypeFields.workflowStatuses,
    requireEvidence: workItemTypeFields.requireEvidence,
  })
  .strict();

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002";
}

export async function getSpaces() {
  const session = await requireAuth();
  const isAdmin = session.user.role === "ADMIN";

  const spaces = await db.space.findMany({
    // OGS-148: menu space — space HR & FIN chỉ Admin hệ thống + thành viên; agent / MCP không bao giờ thấy.
    // OGS-146: bỏ space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" (menu, chip chọn space, danh sách Spaces).
    where: {
      AND: [
        isAdmin ? {} : { members: { some: { userId: session.user.id } } },
        isAdmin ? {} : allowedSpaceWhere(session),
        hrFinHiddenSpaceWhere(session),
      ],
    },
    include: {
      members: { include: { user: { select: { id: true, name: true, username: true } } } },
      // Số work item = việc đã quyết định làm (đề xuất ở Discovery / Không làm, việc PO đề xuất chưa duyệt không tính).
      _count: { select: { workItems: { where: { AND: [IN_DELIVERY, visibleWorkWhere()] } }, sprints: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  return reviewSpacesLast(spaces);
}

/** Mọi space (picker của Admin). Chỉ ADMIN — người khác dùng getSpaces (space mình là thành viên). */
export async function getAllSpaces() {
  await requireAdmin();
  const spaces = await db.space.findMany({
    include: {
      members: { include: { user: { select: { id: true, name: true, username: true } } } },
      _count: { select: { workItems: { where: { AND: [IN_DELIVERY, visibleWorkWhere()] } } } },
    },
    orderBy: { name: "asc" },
  });
  return reviewSpacesLast(spaces);
}

/** Space + thành viên. null khi space không tồn tại hoặc người gọi không phải thành viên (ADMIN xem mọi space). */
export async function getSpace(id: string) {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, id))) return null;
  return db.space.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, role: true, avatarUrl: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

/**
 * OGS-238: space + thành viên cho trang cài đặt space (mở từ Hệ thống → Không gian). Như getSpace nhưng CEO / Admin hệ thống xem được
 * mọi space (kể cả không là thành viên). null khi không tồn tại / không có quyền.
 */
export async function getSpaceSettingsInfo(id: string) {
  const session = await requireAuth();
  if (!(await canAccessSpaceConfig(session, id))) return null;
  return db.space.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, role: true, avatarUrl: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

export async function createSpace(data: { name: string; key: string; description?: string; type?: string }) {
  // Tạo space = quyền toàn app "spaces.create" (ADMIN luôn có); người tạo thành Owner của space mới.
  const session = await requirePermission("spaces.create");
  const input = parseInput(createSpaceSchema, data);
  const type = input.type ?? "SCRUM";
  // DISCOVERY đã ngừng (docs/discovery-removal.md) — chỉ tạo được loại trong CREATABLE_SPACE_TYPES.
  if (!isCreatableSpaceType(type)) throw new ActionError("Loại space không hợp lệ");
  // OGS-355: mẫu Đơn giản tắt bằng cờ quay lui SPACE_TEMPLATE_SIMPLE → không tạo mới loại SIMPLE.
  if (!creatableSpaceTypes(process.env).includes(type)) throw new ActionError("Loại space không hợp lệ");
  // OGS-146: thiếu quyền "Xem Dự án & Công việc" → không tạo space loại Dự án (tạo xong cũng không vào được).
  if (isSpaceTypeBlockedFor(session, type)) throw new ActionError(PROJECTS_DENIED);

  const space = await db.space
    .create({
      data: {
        name: input.name,
        key: input.key,
        description: input.description ?? null,
        type,
        members: { create: { userId: session.user.id, role: "OWNER" } },
      },
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new ActionError(`Key "${input.key}" đã được dùng cho space khác`);
      throw err;
    });
  // 4 vai trò dựng sẵn + người tạo = Owner (docs/SPACE-ROLES.md).
  const roles = await ensureSpaceRoles(space.id);
  const ownerRole = roles.find((role) => role.key === OWNER_ROLE_KEY);
  if (ownerRole) {
    await db.spaceMember.updateMany({ where: { spaceId: space.id, userId: session.user.id }, data: { spaceRoleId: ownerRole.id } });
  }

  // Auto-create default work item types — CRM gets Deal (+ Epic / Task: dự án khách + task của staff — OGS-131),
  // Scrum gets Epic/Story/Task/Bug, HR & FIN (OGS-148) gets 4 loại việc + mẫu việc định kỳ nạp sẵn.
  if (type === "HR_FIN") {
    await seedHrFinSpace(space.id);
  } else if (type === "SIMPLE") {
    // OGS-355: mẫu Đơn giản = danh sách việc gọn — chỉ loại Task (không Epic / Story / Bug, không Deal / giai đoạn phễu).
    await db.workItemType.create({ data: { name: "Task", icon: "☑", color: "#3b82f6", sortOrder: 0, spaceId: space.id } });
  } else if (type === "CRM") {
    await db.workItemType.createMany({
      data: [
        { name: "Deal", icon: "💰", color: "#22c55e", sortOrder: 0, spaceId: space.id },
        { ...EPIC_TYPE_DEFAULTS, sortOrder: 1, spaceId: space.id },
        { name: "Task", icon: "☑", color: "#3b82f6", sortOrder: 2, spaceId: space.id },
      ],
    });
    // Auto-create default pipeline stages
    // Phase: dashboard Khai thác KH tính Q-lead / Win rate theo đây (docs/specs/CRM-lead-dashboard.md mục 5).
    // OGS-60: 8 Pipeline Stage cố định của deal (Deal Status Open / Won / Lost theo bảng ánh xạ — src/lib/crm/deal-model.ts).
    await db.crmPipelineStage.createMany({
      data: DEAL_PIPELINE_STAGES.map((s, i) => ({ name: s.name, color: s.color, phase: s.phase, order: i, spaceId: space.id })),
    });
    await db.crmLeadSource.createMany({ data: defaultLeadSources(space.id) });
    // OGS-57: danh mục Ngành + Trạng thái hồ sơ khách nạp sẵn (spec CRM 10.3).
    await ensureCustomerCatalogs(space.id);
  } else {
    await db.workItemType.createMany({
      data: [
        { ...EPIC_TYPE_DEFAULTS, sortOrder: 0, spaceId: space.id },
        { name: "Story", icon: "📖", color: "#22c55e", sortOrder: 1, spaceId: space.id },
        { name: "Task", icon: "☑", color: "#3b82f6", sortOrder: 2, spaceId: space.id },
        { name: "Bug", icon: "🐛", color: "#ef4444", sortOrder: 3, spaceId: space.id },
      ],
    });
  }

  revalidatePath("/spaces");
  return space;
}

export async function updateSpace(id: string, data: { name?: string; description?: string | null }) {
  await requireSpaceManager(id);
  const input = parseInput(updateSpaceSchema, data);
  const space = await db.space.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.description !== undefined && { description: input.description }),
    },
  });
  revalidatePath("/spaces");
  revalidatePath(`/spaces/${id}`);
  return space;
}

/** Xoá space (mất toàn bộ dữ liệu) — CHỈ Owner của space hoặc global ADMIN; "space.manage" (vd Quản lý) không đủ. */
export async function deleteSpace(id: string) {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, id, "read");
  if (!(await canDeleteSpace(session, spaceId))) throw new ActionError("Chỉ Owner của space hoặc Admin mới xoá được space");
  if (await isReviewSpace(spaceId)) throw new ActionError("Space mẫu cho Apple / Google duyệt app Ogs OS — không xoá được");
  // OGS-176: báo giá đã được khách xác nhận giữ lại (quote_confirmations onDelete Restrict) → báo rõ thay vì lỗi khoá ngoại.
  if ((await db.quoteConfirmation.count({ where: { quote: { client: { spaceId } } } })) > 0) throw new ActionError(QUOTE_MSG.spaceHasConfirmed);
  await db.space.delete({ where: { id: spaceId } });
  revalidatePath("/spaces");
}

function memberRole(role: unknown): MemberRole {
  if (!(MEMBER_ROLES as readonly unknown[]).includes(role)) throw new ActionError("Vai trò không hợp lệ");
  return role as MemberRole;
}

const OWNER_ONLY = "Chỉ Owner của space hoặc Admin mới gán / gỡ vai trò Owner";

/** Người gọi được gán / gỡ vai trò Owner (Owner của space hoặc global ADMIN / CEO — OGS-238) — ngược lại ném OWNER_ONLY. */
async function assertCanTouchOwner(session: AuthzSession, spaceId: string) {
  if (await isSpaceConfigAdmin(session)) return;
  if ((await getSpaceMembership(spaceId, session.user.id))?.isOwner) return;
  throw new ActionError(OWNER_ONLY);
}

/** Thành viên `userId` đang là Owner (theo vai trò; chưa gán vai trò thì theo enum). */
async function isOwnerMember(spaceId: string, userId: string): Promise<boolean> {
  return (await getSpaceMembership(spaceId, userId))?.isOwner ?? false;
}

function membersChanged(spaceId: string) {
  invalidateCache(`spaceMembers:${spaceId}`);
  revalidatePath(`/spaces/${spaceId}/settings`);
}

/**
 * Thêm thành viên (vai trò dựng sẵn Owner / Thành viên); đã là thành viên → đổi vai trò như updateMemberRole.
 * Vai trò khác (Quản lý, Người xem, tuỳ chỉnh): addSpaceMemberWithRole / setMemberRole (src/actions/space-roles.ts).
 */
export async function addSpaceMember(spaceId: string, userId: string, role: "OWNER" | "MEMBER" = "MEMBER") {
  const session = await requireSpaceManager(spaceId);
  const uid = assertId(userId, "Người dùng");
  const nextRole = memberRole(role);
  const user = await db.user.findUnique({ where: { id: uid }, select: { id: true } });
  if (!user) throw new ActionError("Người dùng không tồn tại");
  const wasOwner = await isOwnerMember(spaceId, uid);
  if ((nextRole === "OWNER") !== wasOwner) await assertCanTouchOwner(session, spaceId);
  if (nextRole === "MEMBER") await assertNotLastOwner(spaceId, uid);
  const spaceRole = await requireSpaceRole(spaceId, nextRole === "OWNER" ? OWNER_ROLE_KEY : MEMBER_ROLE_KEY);

  await db.spaceMember.upsert({
    where: { spaceId_userId: { spaceId, userId: uid } },
    update: { role: nextRole, spaceRoleId: spaceRole.id },
    create: { spaceId, userId: uid, role: nextRole, spaceRoleId: spaceRole.id },
  });

  membersChanged(spaceId);
}

/** Gỡ thành viên. Gỡ một Owner: chỉ Owner / ADMIN, và không gỡ được Owner cuối cùng. */
export async function removeSpaceMember(spaceId: string, userId: string) {
  const session = await requireSpaceManager(spaceId);
  const uid = assertId(userId, "Người dùng");
  if (await isOwnerMember(spaceId, uid)) await assertCanTouchOwner(session, spaceId);
  await assertNotLastOwner(spaceId, uid);

  await db.spaceMember.deleteMany({ where: { spaceId, userId: uid } });
  membersChanged(spaceId);
}

/** Đổi giữa Owner / Thành viên (tương thích). Gán / gỡ Owner: chỉ Owner / ADMIN; không hạ được Owner cuối cùng. */
export async function updateMemberRole(spaceId: string, userId: string, role: "OWNER" | "MEMBER") {
  const session = await requireSpaceManager(spaceId);
  const uid = assertId(userId, "Người dùng");
  const nextRole = memberRole(role);
  const wasOwner = await isOwnerMember(spaceId, uid);
  if ((nextRole === "OWNER") !== wasOwner) await assertCanTouchOwner(session, spaceId);
  if (nextRole === "MEMBER") await assertNotLastOwner(spaceId, uid);
  const spaceRole = await requireSpaceRole(spaceId, nextRole === "OWNER" ? OWNER_ROLE_KEY : MEMBER_ROLE_KEY);

  await db.spaceMember.update({
    where: { spaceId_userId: { spaceId, userId: uid } },
    data: { role: nextRole, spaceRoleId: spaceRole.id },
  });

  membersChanged(spaceId);
}

// Task types
export async function getWorkItemTypes(spaceId: string) {
  const session = await requireAuth();
  // OGS-238: loại việc là cấu hình — CEO / Admin hệ thống đọc được ở mọi space (trang cài đặt); việc vẫn theo quyền thành viên.
  const id = await assertSpaceConfigAccess(session, spaceId, "read");
  return cached(`workItemTypes:${id}`, 300, () =>
    db.workItemType.findMany({ where: { spaceId: id }, orderBy: { sortOrder: "asc" } })
  );
}

export async function createWorkItemType(data: { spaceId: string; name: string; icon: string; color: string; workflowStatuses?: string | null; requireEvidence?: boolean }) {
  const input = parseInput(createWorkItemTypeSchema, data);
  await requireSpaceManager(input.spaceId);
  const max = await db.workItemType.findFirst({ where: { spaceId: input.spaceId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  const workItemType = await db.workItemType
    .create({
      data: {
        spaceId: input.spaceId,
        name: input.name,
        icon: input.icon,
        color: input.color,
        workflowStatuses: input.workflowStatuses ?? null,
        requireEvidence: input.requireEvidence ?? false,
        sortOrder: (max?.sortOrder ?? 0) + 1,
      },
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new ActionError(`Space đã có loại "${input.name}"`);
      throw err;
    });
  invalidateCache(`workItemTypes:${input.spaceId}`);
  revalidatePath(`/spaces/${input.spaceId}`);
  return workItemType;
}

export async function updateWorkItemType(id: string, data: { name?: string; icon?: string; color?: string; workflowStatuses?: string | null; requireEvidence?: boolean }) {
  const input = parseInput(updateWorkItemTypeSchema, data);
  const existing = isId(id) ? await db.workItemType.findUnique({ where: { id }, select: { spaceId: true } }) : null;
  if (!existing) throw new ActionError("Loại work item không tồn tại");
  await requireSpaceManager(existing.spaceId);
  const workItemType = await db.workItemType
    .update({
      where: { id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.icon !== undefined && { icon: input.icon }),
        ...(input.color !== undefined && { color: input.color }),
        ...(input.workflowStatuses !== undefined && { workflowStatuses: input.workflowStatuses }),
        ...(input.requireEvidence !== undefined && { requireEvidence: input.requireEvidence }),
      },
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new ActionError(`Space đã có loại "${input.name}"`);
      throw err;
    });
  invalidateCache(`workItemTypes:${existing.spaceId}`);
  revalidatePath(`/spaces/${existing.spaceId}`);
  return workItemType;
}

export async function deleteWorkItemType(id: string) {
  const existing = isId(id) ? await db.workItemType.findUnique({ where: { id }, select: { spaceId: true } }) : null;
  if (!existing) throw new ActionError("Loại work item không tồn tại");
  await requireSpaceManager(existing.spaceId);
  await db.workItemType.delete({ where: { id } });
  invalidateCache(`workItemTypes:${existing.spaceId}`);
  revalidatePath(`/spaces/${existing.spaceId}`);
}

// Get space members for selects
export async function getSpaceMembers(spaceId: string) {
  const session = await requireAuth();
  // OGS-238: danh sách thành viên — CEO / Admin hệ thống đọc được ở mọi space (quản lý thành viên từ Hệ thống → Không gian).
  const id = await assertSpaceConfigAccess(session, spaceId, "read");
  return cached(`spaceMembers:${id}`, 120, async () => {
    const members = await db.spaceMember.findMany({
      where: { spaceId: id },
      include: { user: { select: { id: true, name: true, role: true, avatarUrl: true } } },
      orderBy: { user: { name: "asc" } },
    });
    return members.map((m) => m.user);
  });
}
