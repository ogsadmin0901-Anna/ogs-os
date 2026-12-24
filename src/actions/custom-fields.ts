"use server";

import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { revalidatePath } from "next/cache";
import { CustomFieldType } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { requireSpaceManager } from "@/lib/space-access";
import { ActionError } from "@/lib/action-error";
import {
  assertId,
  assertIdArray,
  assertSpaceAccess,
  canAccessSpace,
  canAccessSpaceConfig,
  isId,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  workItemDeniedReason,
} from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { CUSTOMER_EDIT_OTHERS_DENIED } from "@/lib/crm/customer-permissions";
import { normalizeFieldValue, parseOptions, TEXTAREA_MAX, type FieldShape } from "@/lib/custom-field-value";

// Trường tuỳ chỉnh của work item / khách hàng. Server action = endpoint public → mỗi hàm tự kiểm quyền (docs/AUTHZ.md):
// - Cấu hình trường (tạo / sửa / xoá / sắp xếp): manage = OWNER space / ADMIN (requireSpaceManager).
// - Đọc định nghĩa / giá trị: thành viên space (ADMIN luôn qua; giá trị work item còn theo security level) — không
//   phải thì trả rỗng.
// - Ghi giá trị: work item → quyền sửa CHÍNH item đó (việc của mình hoặc "Sửa việc của người khác", như updateWorkItem);
//   khách hàng → quyền sửa CHÍNH khách đó (khách mình phụ trách hoặc "Sửa khách hàng của người khác", như
//   updateCustomer — src/lib/crm/customer-permissions.ts); trường phải cùng space + đúng entity; giá trị kiểm theo
//   kiểu trường.
//   Đổi giá trị trường khách → CustomerChangeLog { field: "cf:<customFieldId>" } trong cùng transaction.

const FIELD_DEF_SELECT = { id: true, name: true, type: true, options: true, spaceId: true, entity: true } as const;
const ENTITIES = ["work_item", "customer"] as const;
// Field types that cannot exist without at least one selectable option.
const OPTION_FIELD_TYPES = ["SELECT", "MULTI_SELECT"];
const LOG_MAX = 1000; // CustomerChangeLog.oldValue / newValue là VarChar(1000)
const REORDER_MAX = 500;
const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;
const OPTION_MAX = 100;
const OPTIONS_MAX = 200;

// ---------- Kiểm input định nghĩa trường ----------

const fieldInputSchema = z.object({
  name: z.string().trim().min(1, "Tên trường bắt buộc").max(NAME_MAX, `Tên trường tối đa ${NAME_MAX} ký tự`),
  type: z.enum(CustomFieldType, { error: "Kiểu trường không hợp lệ" }),
  description: z.string().trim().max(DESCRIPTION_MAX, `Mô tả tối đa ${DESCRIPTION_MAX} ký tự`).nullish(),
  options: z
    .array(z.string().trim().min(1, "Lựa chọn không được để trống").max(OPTION_MAX, `Mỗi lựa chọn tối đa ${OPTION_MAX} ký tự`))
    .max(OPTIONS_MAX, `Tối đa ${OPTIONS_MAX} lựa chọn`)
    .optional(),
  required: z.boolean().optional(),
  defaultValue: z.string().max(TEXTAREA_MAX).nullish(),
  workItemTypeIds: z.array(z.unknown()).optional(),
});
const createFieldSchema = fieldInputSchema.extend({
  spaceId: z.string(),
  entity: z.enum(ENTITIES, { error: "Loại đối tượng của trường không hợp lệ" }).optional(),
});
const updateFieldSchema = fieldInputSchema.partial();

function requiresOptions(type: string | undefined): boolean {
  return type !== undefined && OPTION_FIELD_TYPES.includes(type);
}

/** Loại work item gắn với trường phải thuộc cùng space (chặn gắn chéo space). Trả id đã bỏ trùng; undefined = giữ nguyên. */
async function assertTypesInSpace(spaceId: string, typeIds: unknown): Promise<string[] | undefined> {
  if (typeIds === undefined) return undefined;
  const ids = assertIdArray(typeIds, REORDER_MAX, "Danh sách loại work item");
  if (ids.length === 0) return ids;
  const found = await db.workItemType.count({ where: { id: { in: ids }, spaceId } });
  if (found !== ids.length) throw new ActionError("Loại work item không thuộc space này");
  return ids;
}

// ---------- Kiểm giá trị theo kiểu trường ----------

/** Giá trị mặc định của trường: kiểm như giá trị thật (createWorkItem chép thẳng nó vào item mới); "" → null. */
function normalizeDefault(field: FieldShape, raw: string | null | undefined): string | null {
  return normalizeFieldValue(field, raw) || null;
}

/** Giá trị mặc định đang lưu còn hợp lệ với định nghĩa mới không (đổi kiểu / bỏ lựa chọn) — không thì bỏ. */
function keepValidDefault(field: FieldShape, current: string | null): string | null {
  try {
    return normalizeDefault(field, current);
  } catch {
    return null;
  }
}

const logValue = (v: string | null | undefined) => (v ? v.slice(0, LOG_MAX) : null);

// ---------- Định nghĩa trường (đọc: thành viên space; tạo / sửa / xoá / sắp xếp: OWNER space) ----------

export async function getCustomFields(spaceId: string) {
  const session = await requireAuth();
  // OGS-238: định nghĩa trường là cấu hình — CEO / Admin hệ thống đọc được ở mọi space (trang cài đặt).
  if (!(await canAccessSpaceConfig(session, spaceId, "read"))) return [];
  return db.customField.findMany({
    where: { spaceId },
    include: {
      workItemTypes: { include: { workItemType: { select: { id: true, name: true, icon: true } } } },
    },
    orderBy: { sortOrder: "asc" },
  });
}

interface CustomFieldInput {
  name: string;
  type: string;
  description?: string;
  options?: string[];
  required?: boolean;
  defaultValue?: string;
  workItemTypeIds?: string[];
}

export async function createCustomField(data: CustomFieldInput & { spaceId: string; entity?: string }) {
  const spaceId = assertId(data?.spaceId, "spaceId");
  await requireSpaceManager(spaceId);
  const input = parseInput(createFieldSchema, data);
  // Defense-in-depth: SELECT/MULTI_SELECT must have at least one option.
  if (requiresOptions(input.type) && (!input.options || input.options.length === 0)) {
    throw new ActionError("At least one option is required for select fields");
  }
  const typeIds = await assertTypesInSpace(spaceId, input.workItemTypeIds);
  const options = input.options ? JSON.stringify(input.options) : null;
  const defaultValue = normalizeDefault({ name: input.name, type: input.type, options }, input.defaultValue);
  const max = await db.customField.findFirst({ where: { spaceId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });

  const field = await db.customField.create({
    data: {
      name: input.name,
      type: input.type,
      entity: input.entity ?? "work_item",
      description: input.description || null,
      options,
      required: input.required ?? false,
      defaultValue,
      sortOrder: (max?.sortOrder ?? 0) + 1,
      spaceId,
      workItemTypes: typeIds?.length ? { create: typeIds.map((id) => ({ workItemTypeId: id })) } : undefined,
    },
  });

  revalidatePath(`/spaces/${spaceId}/settings`);
  return field;
}

export async function updateCustomField(id: string, data: Partial<CustomFieldInput>) {
  const fieldId = assertId(id, "customFieldId");
  const existing = await db.customField.findUnique({
    where: { id: fieldId },
    select: { spaceId: true, name: true, type: true, options: true, defaultValue: true },
  });
  if (!existing) throw new ActionError("Custom field not found");
  await requireSpaceManager(existing.spaceId);
  const input = parseInput(updateFieldSchema, data);
  const typeIds = await assertTypesInSpace(existing.spaceId, input.workItemTypeIds);

  // Defense-in-depth: the resulting field must keep at least one option when it
  // is (or becomes) a SELECT/MULTI_SELECT. Fall back to existing values when the
  // payload omits type/options.
  const shape: FieldShape = {
    name: input.name ?? existing.name,
    type: input.type ?? existing.type,
    options: input.options !== undefined ? JSON.stringify(input.options) : existing.options,
  };
  if (requiresOptions(shape.type) && parseOptions(shape.options).length === 0) {
    throw new ActionError("At least one option is required for select fields");
  }

  const field = await db.customField.update({
    where: { id: fieldId },
    data: {
      name: input.name,
      description: input.description === undefined ? undefined : input.description || null,
      type: input.type,
      options: input.options !== undefined ? shape.options : undefined,
      required: input.required,
      // Gửi giá trị mới → phải hợp lệ; không gửi → giữ giá trị cũ nếu còn hợp lệ với kiểu / lựa chọn mới.
      defaultValue: input.defaultValue !== undefined
        ? normalizeDefault(shape, input.defaultValue)
        : keepValidDefault(shape, existing.defaultValue),
    },
  });

  // Update work item type associations
  if (typeIds !== undefined) {
    await db.customFieldWorkItemType.deleteMany({ where: { customFieldId: fieldId } });
    if (typeIds.length > 0) {
      await db.customFieldWorkItemType.createMany({
        data: typeIds.map((typeId) => ({ customFieldId: fieldId, workItemTypeId: typeId })),
      });
    }
  }

  revalidatePath(`/spaces/${existing.spaceId}/settings`);
  return field;
}

export async function deleteCustomField(id: string) {
  const fieldId = assertId(id, "customFieldId");
  const field = await db.customField.findUnique({ where: { id: fieldId }, select: { spaceId: true } });
  if (!field) throw new ActionError("Custom field not found");
  await requireSpaceManager(field.spaceId);
  await db.customField.delete({ where: { id: fieldId } });
  revalidatePath(`/spaces/${field.spaceId}/settings`);
}

export async function reorderCustomFields(spaceId: string, orderedIds: string[]) {
  const sid = assertId(spaceId, "spaceId");
  await requireSpaceManager(sid);
  const ids = assertIdArray(orderedIds, REORDER_MAX, "Danh sách trường");
  // Lọc theo spaceId: id trường của space khác bị bỏ qua (không sửa chéo space).
  await db.$transaction(ids.map((id, i) => db.customField.updateMany({ where: { id, spaceId: sid }, data: { sortOrder: i } })));
  revalidatePath(`/spaces/${sid}/settings`);
}

// ---------- Giá trị trường của work item ----------

export async function getCustomFieldValues(workItemId: string) {
  const session = await requireAuth();
  if (!isId(workItemId)) return [];
  // Xem được item = thành viên space + security level (ADMIN: mọi space, vẫn theo security level).
  const item = await db.workItem.findFirst({
    where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
    select: { spaceId: true },
  });
  if (!item?.spaceId) return [];
  return db.customFieldValue.findMany({
    where: { workItemId, customField: { spaceId: item.spaceId } },
    include: { customField: true },
  });
}

export async function setCustomFieldValue(workItemId: string, customFieldId: string, value: string) {
  const session = await requireAuth();
  // Kiểm quyền trước khi nói gì về trường (không lộ thông tin cho người ngoài space / security level).
  const item = await loadVisibleWorkItem(session, workItemId);
  const fieldId = assertId(customFieldId, "customFieldId");
  if (!item.spaceId) throw new ActionError("Trường tuỳ chỉnh không thuộc space của work item");
  // Sửa việc của mình (tạo / được giao / phụ trách) hoặc của người khác — như updateWorkItem.
  if (await workItemDeniedReason(session, item, "edit")) throw new ActionError("Bạn không có quyền sửa work item này");
  const field = await db.customField.findUnique({ where: { id: fieldId }, select: FIELD_DEF_SELECT });
  if (!field || field.spaceId !== item.spaceId || field.entity !== "work_item") {
    throw new ActionError("Trường tuỳ chỉnh không thuộc space của work item");
  }
  const next = normalizeFieldValue(field, value);
  return db.customFieldValue.upsert({
    where: { customFieldId_workItemId: { customFieldId: fieldId, workItemId: item.id } },
    update: { value: next },
    create: { customFieldId: fieldId, workItemId: item.id, value: next },
  });
}

// ========== Customer Custom Fields ==========

export async function getCustomerCustomFields(spaceId: string) {
  const session = await requireAuth();
  if (!(await canAccessSpaceConfig(session, spaceId, "read"))) return [];
  return db.customField.findMany({
    where: { spaceId, entity: "customer" },
    orderBy: { sortOrder: "asc" },
  });
}

export async function getCustomerFieldValues(customerId: string) {
  const session = await requireAuth();
  if (!isId(customerId)) return [];
  // OGS-174: khách ngoài phạm vi xem theo vai trò (team khác / People) → như không có.
  const customer = await db.crmCustomer.findFirst({ where: { AND: [{ id: customerId }, customerViewWhere(session.user.workScope)] }, select: { spaceId: true } });
  if (!customer || !(await canAccessSpace(session, customer.spaceId, "read"))) return [];
  return db.customFieldValue.findMany({
    where: { customerId, customField: { spaceId: customer.spaceId, entity: "customer" } },
    include: { customField: true },
  });
}

/**
 * Trường tuỳ chỉnh khách + giá trị của MỌI khách trong space — 1 lần cho cả danh sách khách (cột ẩn / hiện, EXC-1477),
 * không truy vấn riêng từng khách. Không phải thành viên space → rỗng.
 */
export async function getCustomerListFieldValues(spaceId: string): Promise<{
  fields: { id: string; name: string; type: CustomFieldType; options: string | null }[];
  values: Record<string, Record<string, string>>;
}> {
  const session = await requireAuth();
  if (!isId(spaceId) || !(await canAccessSpace(session, spaceId, "read"))) return { fields: [], values: {} };
  const [fields, rows] = await Promise.all([
    db.customField.findMany({
      where: { spaceId, entity: "customer" },
      orderBy: { sortOrder: "asc" },
      // options: Sheet khách hàng (EXC-2027) mở danh sách chọn ngay trong ô.
      select: { id: true, name: true, type: true, options: true },
    }),
    db.customFieldValue.findMany({
      where: { customerId: { not: null }, customer: { spaceId }, customField: { spaceId, entity: "customer" } },
      select: { customerId: true, customFieldId: true, value: true },
    }),
  ]);
  const values: Record<string, Record<string, string>> = {};
  for (const r of rows) {
    if (!r.customerId || !r.value) continue;
    (values[r.customerId] ??= {})[r.customFieldId] = r.value;
  }
  return { fields, values };
}

/**
 * Sửa 1 trường tuỳ chỉnh của khách — thành viên space + quyền sửa KHÁCH ĐÓ (src/lib/crm/customer-permissions.ts:
 * "customer.edit", hoặc "customer.edit_own" khi mình phụ trách); ghi lịch sử "cf:<id>" khi đổi.
 */
export async function setCustomerFieldValue(customerId: string, customFieldId: string, value: string) {
  const session = await requireAuth();
  const id = assertId(customerId, "customerId");
  const fieldId = assertId(customFieldId, "customFieldId");
  const [customer, field] = await Promise.all([
    // OGS-174: khách ngoài phạm vi xem theo vai trò → "không tồn tại".
    db.crmCustomer.findFirst({ where: { AND: [{ id }, customerViewWhere(session.user.workScope)] }, select: { spaceId: true, ownerId: true } }),
    db.customField.findUnique({ where: { id: fieldId }, select: FIELD_DEF_SELECT }),
  ]);
  if (!customer) throw new ActionError("Khách hàng không tồn tại");
  await assertSpaceAccess(session, customer.spaceId, "read");
  const policy = await loadCustomerPolicy(session, customer.spaceId);
  if (!policy?.can(customer.ownerId).edit) {
    throw new ActionError(policy?.has("customer.edit_own") ? CUSTOMER_EDIT_OTHERS_DENIED : "Bạn không có quyền sửa khách hàng này");
  }
  if (!field || field.spaceId !== customer.spaceId || field.entity !== "customer") {
    throw new ActionError("Trường tuỳ chỉnh không thuộc space của khách hàng");
  }
  const next = normalizeFieldValue(field, value);
  const key = { customFieldId_customerId: { customFieldId: fieldId, customerId: id } };
  return db.$transaction(async (tx) => {
    const before = await tx.customFieldValue.findUnique({ where: key, select: { value: true } });
    const row = await tx.customFieldValue.upsert({
      where: key,
      update: { value: next },
      create: { customFieldId: fieldId, customerId: id, value: next },
    });
    const [oldValue, newValue] = [logValue(before?.value), logValue(next)];
    if (oldValue !== newValue) {
      await tx.customerChangeLog.create({
        data: { customerId: id, field: `cf:${fieldId}`, oldValue, newValue, userId: session.user.id },
      });
    }
    return row;
  });
}
