"use server";

// Sheet khách hàng (EXC-2027, spec mục 8–11) — lưu nhiều ô của nhiều khách trong 1 lần gọi (gõ, dán, kéo điền, hoàn tác).
// Cùng luật với sửa từng khách: quyền "của mình / của người khác" kiểm THEO TỪNG khách (updateCustomer), đổi PIC cần
// "customer.edit", zod của khách (src/lib/crm/customer-patch.ts), hồ sơ khách dạng chữ như updateCustomerProfile, trường
// tuỳ chỉnh theo kiểu (src/lib/custom-field-value.ts); ghi CustomerChangeLog cho từng trường đổi. Ô lỗi không chặn ô
// hợp lệ (spec G4) — trả kết quả từng ô. Thêm: SĐT trùng khách khác (SĐT đọc được, như import Excel) → ô lỗi.
// EXC-2191: thêm Nhóm khách / Product line (cùng luật + lịch sử bằng TÊN như updateCustomer) và Stage khách hàng (cùng
// luật moveCustomerStage: người sửa được khách, stage của space, khách chưa xếp = stage đầu).
// EXC-2195: Link Facebook / Link Google Maps — kiểm + chuẩn hoá bằng normalizeCustomerLink.
// OGS-16: bỏ cột Loại liên hệ (B2B) — Sheet không còn sửa loại liên hệ.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { localizeServerError } from "@/i18n/server-errors.server";
import { CUSTOMER_NOT_FOUND, loadCustomerPolicy } from "@/lib/crm/customer-access";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { CUSTOMER_REASSIGN_DENIED, customerDeniedMessage, isOwnerChange } from "@/lib/crm/customer-permissions";
import { asLogValue, customerPatchSchema } from "@/lib/crm/customer-patch";
import { customFieldIdOfColumn } from "@/lib/crm/customer-list-columns";
import { normalizePhone } from "@/lib/crm/customer-excel";
import {
  CUSTOMER_GROUP_FIELD,
  GROUP_NOT_FOUND,
  namesLogValue,
  PRODUCT_LINE_NOT_FOUND,
  PRODUCT_LINES_FIELD,
  PRODUCT_LINES_PER_CUSTOMER_MAX,
  sameIdSet,
} from "@/lib/crm/customer-group-model";
import { CUSTOMER_STAGE_FIELD, effectiveStageId } from "@/lib/crm/customer-stage-model";
import {
  isBasicColumn,
  isCrmColumn,
  isProfileColumn,
  isWritableSheetColumn,
  NO_SUCH_OPTION,
  phoneConflict,
  SHEET_BASIC_COLUMNS,
  SHEET_PROFILE_COLUMNS,
  SHEET_RETRY,
  SHEET_SAVE_MAX,
  STAGE_REQUIRED,
  productLineIds,
  stageSaveFailed,
} from "@/lib/crm/customer-sheet-model";
import { isCustomerLinkField, normalizeCustomerLink } from "@/lib/crm/customer-links";
import { normalizeFieldValue } from "@/lib/custom-field-value";
import { getSystemUserIds } from "@/lib/system-users-server";
import { USER_NOT_SPACE_MEMBER } from "@/lib/work-item-access";
import { parseInput } from "@/lib/validations/goal";
import { duplicateNameMessage, nameKeyChanged, normalizeCustomerName } from "@/lib/crm/customer-name";
import { findCustomerNameConflict, lockCustomerNames } from "@/lib/crm/customer-name-db";

const cellsSchema = z
  .array(
    z.object({
      customerId: z.string().min(1).max(40),
      column: z.string().min(1).max(60),
      value: z.string().max(10_000, "Nội dung ô quá dài").nullable(),
    }),
    { error: "Danh sách ô không hợp lệ" },
  )
  .min(1, "Chưa có ô nào để lưu")
  .max(SHEET_SAVE_MAX, `Mỗi lần lưu tối đa ${SHEET_SAVE_MAX} ô`);

export interface SheetCellInput {
  customerId: string;
  /** Cột của Sheet: name, phone, owner, leadSource, country… hoặc "cf:<id trường>". */
  column: string;
  /** Giá trị lưu (id với ô chọn); null = xoá. */
  value: string | null;
}

export interface SheetCellResult {
  customerId: string;
  column: string;
  ok: boolean;
  error?: string;
}

const PROFILE_LABEL: Record<keyof typeof SHEET_PROFILE_COLUMNS, string> = {
  country: "Quốc gia",
  province: "Tỉnh thành",
  strengths: "Điểm mạnh",
  weaknesses: "Điểm yếu",
};
/** Đủ cho mọi space hiện có; chặn truy vấn không giới hạn khi so SĐT trùng. */
const PHONE_SCAN_MAX = 50_000;

const CUSTOMER_SELECT = {
  id: true, name: true, ownerId: true, email: true, phone: true, company: true, address: true, notes: true, tags: true,
  leadSourceId: true, country: true, province: true, strengths: true, weaknesses: true,
  customerGroupId: true, customerStageId: true, facebookUrl: true, googleMapsUrl: true,
} as const;

const firstIssue = (err: z.ZodError) => err.issues[0]?.message ?? "Giá trị không hợp lệ";

/**
 * Lưu các ô của Sheet khách hàng trong 1 space (tối đa 500 ô / lần). Không phải thành viên space → lỗi chung; còn lại
 * trả kết quả từng ô (ok / lỗi + lý do). Ô trùng (cùng khách + cột) → lấy giá trị sau cùng.
 */
export async function updateCustomerCells(spaceId: string, cells: SheetCellInput[]): Promise<{ results: SheetCellResult[] }> {
  const session = await requireAuth();
  const input = parseInput(cellsSchema, cells);
  const policy = await loadCustomerPolicy(session, spaceId);
  if (!policy) throw new ActionError(CUSTOMER_NOT_FOUND);
  const sid = policy.spaceId;

  const byKey = new Map<string, SheetCellInput>();
  for (const c of input) {
    const key = `${c.customerId}|${c.column}`;
    byKey.delete(key);
    byKey.set(key, c);
  }
  const list = [...byKey.values()];
  const results = new Map<string, SheetCellResult>(list.map((c) => [`${c.customerId}|${c.column}`, { customerId: c.customerId, column: c.column, ok: false, error: SHEET_RETRY }]));
  const done = (c: SheetCellInput, error?: string) =>
    results.set(`${c.customerId}|${c.column}`, error ? { customerId: c.customerId, column: c.column, ok: false, error } : { customerId: c.customerId, column: c.column, ok: true });

  const values = (column: string) => [...new Set(list.filter((c) => c.column === column && c.value).map((c) => c.value as string))];
  const ids = [...new Set(list.map((c) => c.customerId))];
  const fieldIds = [...new Set(list.map((c) => customFieldIdOfColumn(c.column)).filter((x): x is string => !!x))];
  const ownerIds = values("owner");
  const sourceIds = values("leadSource");
  const hasColumn = (column: string) => list.some((c) => c.column === column);
  // Id Product line lạ (quá dài / quá nhiều) không đem đi truy vấn — ô đó báo lỗi ở bước kiểm từng ô.
  const productIds = [...new Set(values("productLines").flatMap(productLineIds))].filter((x) => x.length <= 40).slice(0, 5000);
  const [customers, fields, fieldRows, members, sources, systemIds, customerGroups, products, currentLines, stages] = await Promise.all([
    // OGS-174: khách ngoài phạm vi mở hồ sơ (team khác) → ô báo CUSTOMER_NOT_FOUND như khách không có.
    db.crmCustomer.findMany({ where: { AND: [{ id: { in: ids }, spaceId: sid }, customerViewWhere(session.user.workScope)] }, select: CUSTOMER_SELECT }),
    fieldIds.length ? db.customField.findMany({ where: { id: { in: fieldIds }, spaceId: sid, entity: "customer" }, select: { id: true, name: true, type: true, options: true } }) : [],
    fieldIds.length
      ? db.customFieldValue.findMany({ where: { customerId: { in: ids }, customFieldId: { in: fieldIds } }, select: { customerId: true, customFieldId: true, value: true } })
      : [],
    ownerIds.length ? db.spaceMember.findMany({ where: { spaceId: sid, userId: { in: ownerIds } }, select: { userId: true } }) : [],
    sourceIds.length ? db.crmLeadSource.findMany({ where: { id: { in: sourceIds }, spaceId: sid }, select: { id: true } }) : [],
    ownerIds.length ? getSystemUserIds() : new Set<string>(),
    hasColumn("customerGroup") ? db.crmCustomerGroup.findMany({ where: { spaceId: sid }, select: { id: true, name: true, active: true } }) : [],
    productIds.length ? db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } }) : [],
    hasColumn("productLines")
      ? db.crmCustomerProductLine.findMany({ where: { customerId: { in: ids } }, select: { customerId: true, productId: true, product: { select: { name: true } } } })
      : [],
    hasColumn("stage")
      ? db.crmCustomerStage.findMany({ where: { spaceId: sid }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } })
      : [],
  ]);
  const groupById = new Map(customerGroups.map((g) => [g.id, g]));
  const productName = new Map(products.map((p) => [p.id, p.name]));
  const linesByCustomer = new Map<string, { id: string; name: string }[]>();
  for (const l of currentLines) linesByCustomer.set(l.customerId, [...(linesByCustomer.get(l.customerId) ?? []), { id: l.productId, name: l.product.name }]);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  // Chỉ đọc SĐT cả space khi có ô thật sự đổi sang số khác (ghi lại số đang lưu / hoàn tác thì khỏi đọc).
  // Đọc cả space vì SĐT cũ lưu nhiều dạng ("090 123…", "+84…") — không so thẳng trong DB được; space vài nghìn khách
  // vẫn nhẹ (chỉ 3 cột). Space lớn hơn nhiều → cân nhắc cột SĐT chuẩn hoá có index (US sau).
  const wantsPhone = list.some((c) => {
    if (c.column !== "phone" || !c.value) return false;
    const key = normalizePhone(c.value);
    const cur = customerById.get(c.customerId)?.phone;
    return !!key && (!cur || normalizePhone(cur) !== key);
  });
  const phoneRows = wantsPhone
    ? await db.crmCustomer.findMany({ where: { spaceId: sid, phone: { not: null } }, select: { id: true, name: true, phone: true }, take: PHONE_SCAN_MAX })
    : [];
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const oldField = new Map(fieldRows.map((r) => [`${r.customerId}|${r.customFieldId}`, r.value]));
  // PIC: thành viên space, không phải tài khoản hệ thống (bot / admin) — như danh sách chọn trên Sheet.
  const memberIds = new Set(members.map((m) => m.userId).filter((id) => !systemIds.has(id)));
  const sourceSet = new Set(sources.map((s) => s.id));
  const takenPhones = new Map<string, { id: string; name: string }>();
  for (const row of phoneRows) {
    const key = row.phone ? normalizePhone(row.phone) : null;
    if (key && !takenPhones.has(key)) takenPhones.set(key, { id: row.id, name: row.name });
  }

  const groups = new Map<string, SheetCellInput[]>();
  for (const c of list) (groups.get(c.customerId) ?? groups.set(c.customerId, []).get(c.customerId)!).push(c);

  const userId = session.user.id;
  let wrote = false;
  // Ghi nối tiếp từng khách, mỗi khách 1 transaction: lỗi ở 1 khách không kéo cả lô (spec G4), và SĐT vừa lưu được
  // tính cho khách sau. Tối đa 500 ô / lần nên chấp nhận được; cần nhanh hơn thì gom theo nhóm nhỏ chạy song song.
  for (const [customerId, group] of groups) {
    const before = customerById.get(customerId);
    if (!before) {
      group.forEach((c) => done(c, CUSTOMER_NOT_FOUND));
      continue;
    }
    const can = policy.can(before.ownerId);
    if (!can.edit) {
      const reason = customerDeniedMessage(policy.has, "edit");
      group.forEach((c) => done(c, reason));
      continue;
    }

    const patch: Record<string, string | null> = {};
    let lineWrite: string[] | null = null;
    const fieldWrites: { fieldId: string; value: string }[] = [];
    const logs: { field: string; oldValue: string | null; newValue: string | null }[] = [];
    const accepted: SheetCellInput[] = [];
    for (const c of group) {
      if (!isWritableSheetColumn(c.column)) {
        done(c, "Cột này không sửa được");
        continue;
      }
      if (isBasicColumn(c.column)) {
        const field = SHEET_BASIC_COLUMNS[c.column];
        const parsed = customerPatchSchema.safeParse({ [field]: field === "name" ? (c.value ?? "") : c.value });
        if (!parsed.success) {
          done(c, firstIssue(parsed.error));
          continue;
        }
        const next = (parsed.data[field] ?? null) as string | null;
        if (field === "ownerId") {
          if (isOwnerChange(before.ownerId, next) && !can.reassign) {
            done(c, CUSTOMER_REASSIGN_DENIED);
            continue;
          }
          if (next && next !== before.ownerId && !memberIds.has(next)) {
            done(c, USER_NOT_SPACE_MEMBER);
            continue;
          }
        }
        if (field === "leadSourceId" && next && !sourceSet.has(next)) {
          done(c, NO_SUCH_OPTION);
          continue;
        }
        // Đổi tên thành tên của khách khác (OGS-57, tên chuẩn hoá) → ô báo lỗi; kiểm lại trong transaction lúc ghi.
        if (field === "name" && next && nameKeyChanged(before.name, next)) {
          const dup = await findCustomerNameConflict(db, sid, next, customerId);
          if (dup) {
            done(c, duplicateNameMessage(dup));
            continue;
          }
        }
        if (field === "phone") {
          const other = phoneConflict(next, customerId, takenPhones, before.phone);
          if (other) {
            done(c, `SĐT đã có ở khách ${other}`);
            continue;
          }
        }
        patch[field] = next;
        if (asLogValue(before[field]) !== asLogValue(next)) logs.push({ field, oldValue: asLogValue(before[field]), newValue: asLogValue(next) });
        accepted.push(c);
        continue;
      }
      if (isCrmColumn(c.column)) {
        if (c.column === "customerGroup") {
          const next = c.value || null;
          const cur = before.customerGroupId;
          if (next !== cur) {
            const g = next ? groupById.get(next) : undefined;
            // Như panel: chỉ chọn được nhóm đang dùng của space (nhóm đã ngừng dùng chỉ giữ cho khách đang ở đó).
            if (next && (!g || !g.active)) {
              done(c, GROUP_NOT_FOUND);
              continue;
            }
            patch.customerGroupId = next;
            logs.push({ field: CUSTOMER_GROUP_FIELD, oldValue: cur ? groupById.get(cur)?.name ?? null : null, newValue: g?.name ?? null });
          }
        } else if (c.column === "productLines") {
          const next = [...new Set(productLineIds(c.value))];
          if (next.length > PRODUCT_LINES_PER_CUSTOMER_MAX) {
            done(c, `Mỗi khách tối đa ${PRODUCT_LINES_PER_CUSTOMER_MAX} Product line`);
            continue;
          }
          if (next.some((pid) => !productName.has(pid))) {
            done(c, PRODUCT_LINE_NOT_FOUND);
            continue;
          }
          const cur = linesByCustomer.get(customerId) ?? [];
          if (!sameIdSet(cur.map((l) => l.id), next)) {
            lineWrite = next;
            logs.push({
              field: PRODUCT_LINES_FIELD,
              oldValue: namesLogValue(cur.map((l) => l.name)),
              newValue: namesLogValue(next.map((pid) => productName.get(pid)!)),
            });
          }
        } else {
          if (!c.value) {
            done(c, STAGE_REQUIRED);
            continue;
          }
          const target = stages.find((st) => st.id === c.value);
          if (!target) {
            done(c, stageSaveFailed(before.name));
            continue;
          }
          const currentId = effectiveStageId(before.customerStageId, stages);
          if (currentId !== target.id) {
            patch.customerStageId = target.id;
            logs.push({ field: CUSTOMER_STAGE_FIELD, oldValue: stages.find((st) => st.id === currentId)?.name ?? null, newValue: target.name });
          }
        }
        accepted.push(c);
        continue;
      }
      if (isCustomerLinkField(c.column)) {
        const link = normalizeCustomerLink(c.value);
        if (!link.ok) {
          done(c, link.error);
          continue;
        }
        patch[c.column] = link.value;
        if (asLogValue(before[c.column]) !== asLogValue(link.value)) logs.push({ field: c.column, oldValue: asLogValue(before[c.column]), newValue: asLogValue(link.value) });
        accepted.push(c);
        continue;
      }
      if (isProfileColumn(c.column)) {
        const max = SHEET_PROFILE_COLUMNS[c.column];
        const next = c.value?.trim() || null;
        if (next && next.length > max) {
          done(c, `${PROFILE_LABEL[c.column]} tối đa ${max} ký tự`);
          continue;
        }
        patch[c.column] = next;
        if (asLogValue(before[c.column]) !== asLogValue(next)) logs.push({ field: c.column, oldValue: asLogValue(before[c.column]), newValue: asLogValue(next) });
        accepted.push(c);
        continue;
      }
      const fieldId = customFieldIdOfColumn(c.column)!;
      const field = fieldById.get(fieldId);
      if (!field) {
        done(c, "Trường tuỳ chỉnh không thuộc space của khách hàng");
        continue;
      }
      let next: string;
      try {
        next = normalizeFieldValue(field, c.value ?? "");
      } catch (err) {
        done(c, err instanceof ActionError ? err.message : "Giá trị không hợp lệ");
        continue;
      }
      const old = oldField.get(`${customerId}|${fieldId}`) ?? null;
      fieldWrites.push({ fieldId, value: next });
      if (asLogValue(old) !== asLogValue(next)) logs.push({ field: `cf:${fieldId}`, oldValue: asLogValue(old), newValue: asLogValue(next) });
      accepted.push(c);
    }
    if (accepted.length === 0) continue;

    try {
      await db.$transaction(async (tx) => {
        if (typeof patch.name === "string") {
          if (nameKeyChanged(before.name, patch.name)) {
            await lockCustomerNames(tx, sid);
            const dup = await findCustomerNameConflict(tx, sid, patch.name, customerId);
            if (dup) throw new ActionError(duplicateNameMessage(dup));
          }
          patch.normalizedName = normalizeCustomerName(patch.name);
        }
        if (Object.keys(patch).length > 0) await tx.crmCustomer.update({ where: { id: customerId }, data: patch });
        if (lineWrite) {
          await tx.crmCustomerProductLine.deleteMany({ where: { customerId, productId: { notIn: lineWrite } } });
          if (lineWrite.length > 0) {
            await tx.crmCustomerProductLine.createMany({ data: lineWrite.map((productId) => ({ customerId, productId })), skipDuplicates: true });
          }
        }
        for (const w of fieldWrites) {
          const key = { customFieldId_customerId: { customFieldId: w.fieldId, customerId } };
          await tx.customFieldValue.upsert({ where: key, update: { value: w.value }, create: { customFieldId: w.fieldId, customerId, value: w.value } });
        }
        if (logs.length > 0) await tx.customerChangeLog.createMany({ data: logs.map((l) => ({ customerId, ...l, userId })) });
      });
    } catch (err) {
      // Khách vừa bị xoá / lỗi ghi (vd nhóm / stage vừa bị xoá ở Cài đặt) → ô của khách này báo lỗi, khách khác vẫn lưu.
      // Tên vừa bị người khác dùng (kiểm trong transaction) → báo đúng câu trùng tên.
      const reason = err instanceof ActionError ? err.message : null;
      accepted.forEach((c) => done(c, reason ?? (c.column === "stage" ? stageSaveFailed(before.name) : SHEET_RETRY)));
      continue;
    }
    wrote = true;
    accepted.forEach((c) => done(c));
    // SĐT vừa lưu tính là "đã có" cho các khách sau trong cùng lần dán.
    if ("phone" in patch) {
      for (const [key, owner] of takenPhones) if (owner.id === customerId) takenPhones.delete(key);
      const key = typeof patch.phone === "string" ? normalizePhone(patch.phone) : null;
      if (key) takenPhones.set(key, { id: customerId, name: typeof patch.name === "string" ? patch.name : before.name });
    }
  }

  if (wrote) revalidatePath(`/spaces/${sid}`, "layout");
  // Lý do lỗi từng ô theo ngôn ngữ người dùng (OGS-130) — dịch trên server, kiểu trả về giữ nguyên.
  return { results: await Promise.all([...results.values()].map(async (r) => (r.ok || !r.error ? r : { ...r, error: await localizeServerError(r.error) }))) };
}
