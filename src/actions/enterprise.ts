"use server";

/**
 * Enterprise features: Security levels, Automation, SLA, Notification rules, Permission schemes, Saved queries / JQL.
 * File "use server": MỌI export là endpoint POST public → mỗi hàm tự kiểm quyền.
 *  - Cấu hình space (security level, automation, SLA, notification rule, permission scheme): OWNER / ADMIN, cả đọc lẫn ghi.
 *  - Saved query / JQL: thành viên space. Query CHIA SẺ: tạo cần "sheet.manage" của space (không gắn space: ADMIN);
 *    xoá query chia sẻ của người khác cần "sheet.delete" (không gắn space: ADMIN). Query riêng: chỉ chủ sở hữu.
 * Hàm nhận userId tuỳ ý (userHasPermission, canUserSeeWorkItem, filterVisibleWorkItems…) ở @/lib/permissions;
 * engine automation / SLA / notification ở @/lib/enterprise-engine — cả hai server-only, không phải endpoint.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { requireSpaceManager } from "@/lib/space-access";
import {
  assertId,
  assertIdArray,
  assertSpaceAccess,
  isSystemAdmin,
  readableSpaceWhere,
  readableWorkItemWhere,
} from "@/lib/authz";
import { ActionError } from "@/lib/action-error";
import { JQL_MAX_LENGTH, parseJql } from "@/lib/jql";

const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;
const MEMBER_IDS_MAX = 500;
const RULE_ITEMS_MAX = 20;

// JSON của automation / notification rule (chỉ OWNER / ADMIN ghi được) — giới hạn hình dạng + kích thước, chỉ giá trị vô hướng.
const ruleScalar = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
const ruleConditionsSchema = z
  .array(z.object({ field: z.string().min(1).max(50), op: z.string().min(1).max(20), value: ruleScalar.transform((v) => String(v ?? "")) }))
  .max(RULE_ITEMS_MAX);
const ruleActionsSchema = z
  .array(z.object({ type: z.string().min(1).max(50), params: z.record(z.string().max(50), ruleScalar).default({}) }))
  .max(RULE_ITEMS_MAX);
const notificationRecipientsSchema = z
  .array(z.object({ type: z.enum(["assignee", "reporter", "user"]), value: z.string().min(1).max(40).optional() }))
  .max(50);
const notificationChannelsSchema = z.array(z.string().min(1).max(20)).min(1).max(5);

function parseRuleJson<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ActionError(`${label} không hợp lệ`);
  return parsed.data;
}

function requiredText(value: unknown, label: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new ActionError(`${label} không được để trống`);
  if (text.length > max) throw new ActionError(`${label} tối đa ${max} ký tự`);
  return text;
}

function optionalText(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ActionError(`${label} không hợp lệ`);
  if (value.length > max) throw new ActionError(`${label} tối đa ${max} ký tự`);
  return value;
}

/** Ngày từ client: undefined → undefined (giữ nguyên), null / "" → null, chuỗi ngày không hợp lệ → ActionError. */
// ========== SECURITY LEVELS ==========
export async function getSecurityLevels(spaceId: string) {
  await requireSpaceManager(spaceId);
  return db.securityLevel.findMany({
    where: { spaceId },
    include: { members: { include: { user: { select: { id: true, name: true } } } } },
    orderBy: { sortOrder: "asc" },
  });
}

export async function createSecurityLevel(data: { spaceId: string; name: string; description?: string; userIds?: string[] }) {
  await requireSpaceManager(data.spaceId);
  const name = requiredText(data.name, "Tên security level", NAME_MAX);
  const description = optionalText(data.description, "Mô tả", DESCRIPTION_MAX);
  const userIds = assertIdArray(data.userIds ?? [], MEMBER_IDS_MAX, "Danh sách thành viên");
  const max = await db.securityLevel.findFirst({ where: { spaceId: data.spaceId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  const level = await db.securityLevel.create({
    data: {
      spaceId: data.spaceId, name, description,
      sortOrder: (max?.sortOrder ?? 0) + 1,
      members: userIds.length ? { create: userIds.map((userId) => ({ userId })) } : undefined,
    },
  });
  revalidatePath(`/spaces/${data.spaceId}/settings`);
  return level;
}

export async function updateSecurityLevel(id: string, data: { name?: string; description?: string; userIds?: string[] }) {
  const existing = await db.securityLevel.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!existing) throw new ActionError("Security level không tồn tại");
  await requireSpaceManager(existing.spaceId);
  const name = data.name === undefined ? undefined : requiredText(data.name, "Tên security level", NAME_MAX);
  const description = optionalText(data.description, "Mô tả", DESCRIPTION_MAX);
  const userIds = data.userIds === undefined ? undefined : assertIdArray(data.userIds, MEMBER_IDS_MAX, "Danh sách thành viên");
  await db.securityLevel.update({ where: { id }, data: { name, description } });
  if (userIds !== undefined) {
    await db.securityLevelMember.deleteMany({ where: { securityLevelId: id } });
    if (userIds.length > 0) {
      await db.securityLevelMember.createMany({ data: userIds.map((userId) => ({ securityLevelId: id, userId })) });
    }
  }
}

export async function deleteSecurityLevel(id: string) {
  const existing = await db.securityLevel.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!existing) throw new ActionError("Security level không tồn tại");
  await requireSpaceManager(existing.spaceId);
  await db.securityLevel.delete({ where: { id } });
}

// ========== AUTOMATION RULES ==========
export async function getAutomationRules(spaceId: string) {
  await requireSpaceManager(spaceId);
  return db.automationRule.findMany({ where: { spaceId }, orderBy: { createdAt: "desc" } });
}

export async function createAutomationRule(data: {
  spaceId: string; name: string; trigger: string;
  conditions?: Array<{ field: string; op: string; value: string }>;
  actions?: Array<{ type: string; params: Record<string, unknown> }>;
  enabled?: boolean;
}) {
  await requireSpaceManager(data.spaceId);
  const rule = await db.automationRule.create({
    data: {
      spaceId: data.spaceId,
      name: requiredText(data.name, "Tên rule", NAME_MAX),
      trigger: requiredText(data.trigger, "Trigger", 50),
      conditions: JSON.stringify(parseRuleJson(ruleConditionsSchema, data.conditions ?? [], "Điều kiện")),
      actions: JSON.stringify(parseRuleJson(ruleActionsSchema, data.actions ?? [], "Hành động")),
      enabled: data.enabled !== false,
    },
  });
  revalidatePath(`/spaces/${data.spaceId}/settings`);
  return rule;
}

export async function updateAutomationRule(id: string, data: {
  name?: string; trigger?: string; enabled?: boolean;
  conditions?: Array<{ field: string; op: string; value: string }>;
  actions?: Array<{ type: string; params: Record<string, unknown> }>;
}) {
  const rule = await db.automationRule.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!rule) throw new ActionError("Automation rule không tồn tại");
  await requireSpaceManager(rule.spaceId);
  await db.automationRule.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: requiredText(data.name, "Tên rule", NAME_MAX) } : {}),
      ...(data.trigger !== undefined ? { trigger: requiredText(data.trigger, "Trigger", 50) } : {}),
      ...(data.enabled !== undefined ? { enabled: data.enabled === true } : {}),
      ...(data.conditions !== undefined
        ? { conditions: JSON.stringify(parseRuleJson(ruleConditionsSchema, data.conditions, "Điều kiện")) }
        : {}),
      ...(data.actions !== undefined ? { actions: JSON.stringify(parseRuleJson(ruleActionsSchema, data.actions, "Hành động")) } : {}),
    },
  });
}

export async function deleteAutomationRule(id: string) {
  const rule = await db.automationRule.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!rule) return;
  await requireSpaceManager(rule.spaceId);
  await db.automationRule.delete({ where: { id } });
}

// ========== SLA ==========
export async function getSlaDefinitions(spaceId: string) {
  await requireSpaceManager(spaceId);
  return db.slaDefinition.findMany({ where: { spaceId }, orderBy: { createdAt: "desc" } });
}

export async function createSlaDefinition(data: {
  spaceId: string; name: string; description?: string;
  startStatus?: string; stopStatus?: string; goalMinutes: number;
  filterTypeId?: string; filterPriority?: string;
}) {
  await requireSpaceManager(data.spaceId);
  const goalMinutes = Number(data.goalMinutes);
  if (!Number.isInteger(goalMinutes) || goalMinutes <= 0) throw new ActionError("Thời hạn SLA phải là số phút dương");
  const filterTypeId = optionalText(data.filterTypeId, "Loại work item", 40);
  if (filterTypeId) {
    const type = await db.workItemType.findFirst({ where: { id: filterTypeId, spaceId: data.spaceId }, select: { id: true } });
    if (!type) throw new ActionError("Loại work item không tồn tại trong space này");
  }
  // Ghi từng trường tường minh — không spread dữ liệu client (chặn ghi lồng `tracking` / `id`).
  const sla = await db.slaDefinition.create({
    data: {
      spaceId: data.spaceId,
      name: requiredText(data.name, "Tên SLA", NAME_MAX),
      description: optionalText(data.description, "Mô tả", DESCRIPTION_MAX),
      startStatus: optionalText(data.startStatus, "Trạng thái bắt đầu", 50),
      stopStatus: optionalText(data.stopStatus, "Trạng thái kết thúc", 50),
      goalMinutes,
      filterTypeId,
      filterPriority: optionalText(data.filterPriority, "Độ ưu tiên", 20),
    },
  });
  revalidatePath(`/spaces/${data.spaceId}/settings`);
  return sla;
}

export async function deleteSlaDefinition(id: string) {
  const rec = await db.slaDefinition.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!rec) return;
  await requireSpaceManager(rec.spaceId);
  await db.slaDefinition.delete({ where: { id } });
}

// ========== NOTIFICATIONS ==========
export async function getNotificationRules(spaceId: string) {
  await requireSpaceManager(spaceId);
  return db.notificationRule.findMany({ where: { spaceId }, orderBy: { createdAt: "desc" } });
}

export async function createNotificationRule(data: {
  spaceId: string; name: string; event: string;
  recipients?: Array<{ type: string; value?: string }>;
  channels?: string[];
  enabled?: boolean;
}) {
  await requireSpaceManager(data.spaceId);
  const rule = await db.notificationRule.create({
    data: {
      spaceId: data.spaceId,
      name: requiredText(data.name, "Tên rule", NAME_MAX),
      event: requiredText(data.event, "Sự kiện", 50),
      recipients: JSON.stringify(parseRuleJson(notificationRecipientsSchema, data.recipients ?? [], "Người nhận")),
      channels: JSON.stringify(parseRuleJson(notificationChannelsSchema, data.channels ?? ["in_app"], "Kênh gửi")),
      enabled: data.enabled !== false,
    },
  });
  revalidatePath(`/spaces/${data.spaceId}/settings`);
  return rule;
}

export async function deleteNotificationRule(id: string) {
  const rec = await db.notificationRule.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!rec) return;
  await requireSpaceManager(rec.spaceId);
  await db.notificationRule.delete({ where: { id } });
}

// ========== PERMISSION SCHEMES (ĐÃ NGỪNG 2026-10-22) ==========
// Thay bằng vai trò + ma trận quyền của space (src/actions/space-roles.ts, docs/SPACE-ROLES.md). Grant cũ đã chuyển vào
// ma trận vai trò (prisma/migrate-space-roles.ts); bảng giữ lại nhưng KHÔNG còn được đọc khi kiểm quyền. Còn xem / xoá
// được scheme cũ, không tạo mới được (tạo mới sẽ không có tác dụng gì).
const SCHEME_RETIRED = "Permission scheme đã ngừng — phân quyền ở Cài đặt space → Vai trò & phân quyền";

export async function getPermissionSchemes(spaceId: string) {
  await requireSpaceManager(spaceId);
  return db.permissionScheme.findMany({ where: { spaceId }, orderBy: { createdAt: "desc" } });
}

export async function createPermissionScheme(data: {
  spaceId: string; name: string; description?: string;
  permissions?: Record<string, string[]>;
}) {
  await requireSpaceManager(data?.spaceId);
  throw new ActionError(SCHEME_RETIRED);
}

export async function deletePermissionScheme(id: string) {
  const rec = await db.permissionScheme.findUnique({ where: { id: assertId(id) }, select: { spaceId: true } });
  if (!rec) return;
  await requireSpaceManager(rec.spaceId);
  await db.permissionScheme.delete({ where: { id } });
}

// ========== SAVED QUERIES / JQL ==========
export async function getSavedQueries(spaceId?: string) {
  const session = await requireAuth();
  // Có spaceId → phải đọc được space; không có → chỉ query không gắn space hoặc thuộc space mình đọc được.
  const scope = spaceId
    ? { spaceId: await assertSpaceAccess(session, spaceId, "read") }
    : { OR: [{ spaceId: null }, readableSpaceWhere(session)] };
  return db.savedQuery.findMany({
    where: { AND: [{ OR: [{ ownerId: session.user.id }, { shared: true }] }, scope] },
    orderBy: { createdAt: "desc" },
  });
}

const SHARED_QUERY_ADMIN_ONLY = "Chỉ ADMIN được chia sẻ truy vấn không gắn space";

export async function createSavedQuery(data: { name: string; query: string; spaceId?: string; shared?: boolean }) {
  const session = await requireAuth();
  if (!data || typeof data !== "object") throw new ActionError("Dữ liệu không hợp lệ");
  const shared = data.shared === true;
  // Chia sẻ = mọi thành viên space thấy (như 1 sheet chung) → "sheet.manage"; riêng tư → chỉ cần đọc được space.
  const spaceId = data.spaceId ? await assertSpaceAccess(session, data.spaceId, shared ? "sheet.manage" : "read") : null;
  if (shared && !spaceId && !isSystemAdmin(session)) throw new ActionError(SHARED_QUERY_ADMIN_ONLY);
  return db.savedQuery.create({
    data: {
      name: requiredText(data.name, "Tên truy vấn", NAME_MAX),
      query: requiredText(data.query, "Câu truy vấn", JQL_MAX_LENGTH),
      spaceId,
      ownerId: session.user.id,
      shared,
    },
  });
}

export async function deleteSavedQuery(id: string) {
  const session = await requireAuth();
  const queryId = assertId(id, "Mã truy vấn");
  const rec = await db.savedQuery.findUnique({ where: { id: queryId }, select: { ownerId: true, shared: true, spaceId: true } });
  if (!rec) return;
  // Query riêng: chỉ chủ sở hữu. Query chia sẻ của người khác: "sheet.delete" của space (không gắn space: ADMIN).
  if (rec.ownerId !== session.user.id) {
    if (!rec.shared) throw new ActionError("Chỉ chủ sở hữu mới xoá được saved query");
    if (rec.spaceId) await assertSpaceAccess(session, rec.spaceId, "sheet.delete");
    else if (!isSystemAdmin(session)) throw new ActionError("Chỉ chủ sở hữu hoặc ADMIN mới xoá được saved query này");
  }
  await db.savedQuery.delete({ where: { id: queryId } });
}

/**
 * Tìm work item bằng JQL-lite: có spaceId → phải đọc được space đó; luôn lọc theo space đọc được + security level.
 * Không lọc `intake` → chỉ việc đã vào Backlog (parseJql thêm IN_DELIVERY); `intake = PROPOSED|NEXT|LATER` để xem Discovery.
 */
export async function runJqlSearch(jql: string, spaceId?: string) {
  const session = await requireAuth();
  if (typeof jql !== "string" || jql.length > JQL_MAX_LENGTH) throw new ActionError("Câu truy vấn không hợp lệ");
  const where = parseJql(jql);
  const scope = spaceId ? { spaceId: await assertSpaceAccess(session, spaceId, "read") } : {};
  return db.workItem.findMany({
    where: { AND: [where, scope, readableWorkItemWhere(session)] },
    include: {
      workItemType: { select: { name: true, icon: true, color: true } },
      assignee: { select: { name: true } },
    },
    take: 100,
  });
}
