"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSameSpaceFk, assertSpaceConfigAccess, canAccessSpace, canAccessSpaceConfig, isId, type AuthzSession } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { fieldLayoutItemsSchema } from "@/lib/validations/work-item";
import { DEAL_HIDDEN_COMMON_FIELDS, SYSTEM_FIELDS } from "@/lib/field-layout-constants";
import type { FieldLayoutItem } from "@/lib/field-layout-constants";

// Field layout theo loại work item. Đọc: thành viên space của loại đó (space lấy từ workItemType, KHÔNG tin spaceId
// client gửi). Lưu: cấu hình space → "manage" (OWNER / ADMIN). Chính sách: docs/AUTHZ.md.

const CUSTOM_FIELD_PREFIX = "custom:";
const SYSTEM_FIELD_KEYS: ReadonlySet<string> = new Set(SYSTEM_FIELDS.map((f) => f.key));

/** Fetch custom fields that apply to a specific work item type.
 *  Rule: custom field applies if it has NO workItemTypes entries (global)
 *        OR if workItemTypeId is in its workItemTypes junction.
 */
async function getCustomFieldsForType(spaceId: string, workItemTypeId: string | null) {
  const all = await db.customField.findMany({
    where: { spaceId, entity: "work_item" },
    include: { workItemTypes: { select: { workItemTypeId: true } } },
    orderBy: { sortOrder: "asc" },
  });
  if (!workItemTypeId) return all;
  return all.filter((cf) => cf.workItemTypes.length === 0 || cf.workItemTypes.some((w) => w.workItemTypeId === workItemTypeId));
}

/**
 * Loại work item người gọi đọc được (thành viên space của loại đó / ADMIN); ngược lại null. `config` = trang cài đặt Bố cục (OGS-238:
 * CEO / Admin hệ thống đọc được ở mọi space).
 */
async function readableWorkItemType(session: AuthzSession, workItemTypeId: unknown, config = false) {
  if (!isId(workItemTypeId)) return null;
  const workItemType = await db.workItemType.findUnique({
    where: { id: workItemTypeId },
    select: { id: true, spaceId: true, name: true },
  });
  if (!workItemType) return null;
  const ok = config ? await canAccessSpaceConfig(session, workItemType.spaceId) : await canAccessSpace(session, workItemType.spaceId);
  return ok ? workItemType : null;
}

async function layoutForType(workItemType: { id: string; spaceId: string; name: string }): Promise<FieldLayoutItem[]> {
  const [saved, customFields] = await Promise.all([
    db.spaceFieldLayout.findMany({ where: { workItemTypeId: workItemType.id }, orderBy: { sortOrder: "asc" } }),
    getCustomFieldsForType(workItemType.spaceId, workItemType.id),
  ]);
  return buildLayout(saved, customFields, workItemType.name);
}

/** Get the field layout for a specific work item type (trang cấu hình field). Không đọc được → layout mặc định. */
export async function getFieldLayout(workItemTypeId: string): Promise<FieldLayoutItem[]> {
  const session = await requireAuth();
  const workItemType = await readableWorkItemType(session, workItemTypeId, true);
  return workItemType ? layoutForType(workItemType) : getDefaultLayout(null);
}

/** Get field layout for panel — uses work type ID. `spaceId` phải khớp space của loại, ngược lại layout mặc định. */
export async function getFieldLayoutForPanel(spaceId: string, workItemTypeId: string | null): Promise<FieldLayoutItem[]> {
  const session = await requireAuth();
  if (!workItemTypeId) return getDefaultLayout(null);
  const workItemType = await readableWorkItemType(session, workItemTypeId);
  if (!workItemType || workItemType.spaceId !== spaceId) return getDefaultLayout(null);
  return layoutForType(workItemType);
}

/** fieldKey phải là field hệ thống hoặc `custom:<id>` của custom field (work item) thuộc đúng space; không lặp. */
async function assertLayoutFieldKeys(spaceId: string, fieldKeys: string[]): Promise<void> {
  if (new Set(fieldKeys).size !== fieldKeys.length) throw new ActionError("Layout có trường bị lặp");
  const customIds = fieldKeys.filter((k) => k.startsWith(CUSTOM_FIELD_PREFIX)).map((k) => k.slice(CUSTOM_FIELD_PREFIX.length));
  const known = customIds.length === 0 ? [] : await db.customField.findMany({
    where: { spaceId, entity: "work_item", id: { in: customIds.filter(isId) } },
    select: { id: true },
  });
  const knownCustom = new Set(known.map((f) => `${CUSTOM_FIELD_PREFIX}${f.id}`));
  const unknown = fieldKeys.find((k) => !SYSTEM_FIELD_KEYS.has(k) && !knownCustom.has(k));
  if (unknown) throw new ActionError("Layout có trường không thuộc space này");
}

/** Save the layout for a specific work item type (cấu hình space → OWNER / ADMIN). */
export async function saveFieldLayout(
  spaceId: string,
  workItemTypeId: string,
  items: { fieldKey: string; section: string; sortOrder: number; width: string }[]
) {
  const session = await requireAuth();
  const sid = await assertSpaceConfigAccess(session, spaceId, "manage");
  const typeId = await assertSameSpaceFk(sid, "workItemType", workItemTypeId);
  const layout = parseInput(fieldLayoutItemsSchema, items);
  await assertLayoutFieldKeys(sid, layout.map((item) => item.fieldKey));

  await db.$transaction([
    db.spaceFieldLayout.deleteMany({ where: { workItemTypeId: typeId } }),
    db.spaceFieldLayout.createMany({
      data: layout.map((item) => ({
        spaceId: sid,
        workItemTypeId: typeId,
        fieldKey: item.fieldKey,
        section: item.section,
        width: item.width,
        sortOrder: item.sortOrder,
      })),
    }),
  ]);

  revalidatePath(`/spaces/${sid}/settings`);
}

// ========== Helpers ==========

function fieldsForType(typeName: string | null) {
  const normalized = typeName?.trim().toLowerCase() ?? null;
  return SYSTEM_FIELDS.filter((sf) => {
    const applies = (sf as { appliesTo?: readonly string[] }).appliesTo;
    if (!applies) return true;
    // Field gắn appliesTo (vd deal fields) CHỈ hiện khi type khớp. Type không xác định
    // (null) → ẩn, tránh leak field CRM deal lên work item thường (Story/Task/Bug).
    if (!normalized) return false;
    return applies.some((t) => t.trim().toLowerCase() === normalized);
  }).filter((sf) => !(normalized === "deal" && DEAL_HIDDEN_COMMON_FIELDS.has(sf.key)));
}

function getDefaultLayout(typeName: string | null): FieldLayoutItem[] {
  return fieldsForType(typeName).map((sf, i) => ({
    fieldKey: sf.key,
    name: sf.name,
    type: sf.type,
    section: sf.section,
    sortOrder: i,
    icon: sf.icon,
    isCustom: false,
    width: sf.width,
  }));
}

function buildLayout(
  saved: { fieldKey: string; section: string; sortOrder: number; width: string }[],
  customFields: { id: string; name: string; type: string; options?: string | null }[],
  typeName: string | null = null
): FieldLayoutItem[] {
  // Backward compat: old section "context" → "details"
  // Force sys:timeSpent to stay hidden (has its own fixed panel card; not user-editable)
  const FORCE_HIDDEN = new Set(["sys:timeSpent"]);
  const normalized = saved
    .filter((s) => !FORCE_HIDDEN.has(s.fieldKey))
    .map((s) => ({ ...s, section: s.section === "context" ? "details" : s.section }));
  const savedMap = new Map(normalized.map((s) => [s.fieldKey, s]));

  const result: FieldLayoutItem[] = fieldsForType(typeName).map((sf, i) => {
    const override = savedMap.get(sf.key);
    return {
      fieldKey: sf.key,
      name: sf.name,
      type: sf.type,
      section: override?.section ?? sf.section,
      sortOrder: override?.sortOrder ?? i,
      icon: sf.icon,
      isCustom: false,
      // width is semantic (full=stacked description/summary, half=inline chip row), not user-configurable
      width: sf.width,
    };
  });

  const typeMap: Record<string, string> = {
    TEXT: "Aa", TEXTAREA: "T", NUMBER: "#", DATE: "D",
    SELECT: "v", MULTI_SELECT: "M", USER: "U", CHECKBOX: "B", URL: "L",
  };

  customFields.forEach((cf, i) => {
    const key = `custom:${cf.id}`;
    const override = savedMap.get(key);
    let options: string[] | undefined;
    if (cf.options) {
      try { const parsed = JSON.parse(cf.options); if (Array.isArray(parsed)) options = parsed; } catch { /* ignore */ }
    }
    result.push({
      fieldKey: key,
      name: cf.name,
      type: cf.type,
      section: override?.section ?? "details",
      sortOrder: override?.sortOrder ?? (SYSTEM_FIELDS.length + i),
      icon: typeMap[cf.type] ?? "?",
      isCustom: true,
      // Custom fields default to inline row (half) — Text Area / URL could be full, but we keep uniform for now
      width: cf.type === "TEXTAREA" ? "full" : "half",
      customFieldId: cf.id,
      options,
    });
  });

  result.sort((a, b) => a.sortOrder - b.sortOrder);
  return result;
}
