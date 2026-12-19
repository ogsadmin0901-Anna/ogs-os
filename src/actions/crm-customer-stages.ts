"use server";

// Stage khách hàng (outreach) — EXC-1953, EXC-2218 (stage gắn 1 trường Ngày của khách — đổi khách sang stage thì trường đang
// trống được điền ngày hôm nay, giờ VN). OGS-16: đã bỏ kiểu xem Kanban / Bản đồ của trang Khách hàng; stage vẫn đổi ở cột Stage
// của Sheet (crm-customer-sheet.ts) và qua moveCustomerStage.
// Quyền (spec mục 8): xem = thành viên space CRM; đổi stage = người sửa được khách đó (customer-permissions.ts); cài stage =
// "sales.settings". Luật thuần: src/lib/crm/customer-stage-model.ts.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireSales } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";
import { customerCan } from "@/lib/crm/customer-permissions";
import {
  CUSTOMER_STAGE_EDIT_DENIED,
  CUSTOMER_STAGE_FIELD,
  DEFAULT_CUSTOMER_STAGES,
  KEEP_ONE_STAGE,
  STAGE_DATE_FIELD_INVALID,
  effectiveStageId,
  fallbackStageAfterDelete,
  isDuplicateStageName,
  isStageDateField,
  stageAutoFillDate,
} from "@/lib/crm/customer-stage-model";

const id = z.string().min(1).max(40);
const stageName = z.string().trim().min(1, "Tên stage không được để trống").max(100, "Tên stage tối đa 100 ký tự");
const DUPLICATE_NAME = "Đã có stage tên này — đặt tên khác";
const STAGE_NOT_FOUND = "Không tìm thấy stage — tải lại trang";
const CUSTOMER_NOT_FOUND = "Không tìm thấy khách hàng — tải lại trang";

export interface CustomerStageOption {
  id: string;
  name: string;
  order: number;
  /** Số khách đang ở stage (khách chưa có stage tính vào stage đầu tiên). */
  customerCount: number;
  /** EXC-2218 — trường Ngày của khách tự điền khi đổi khách sang stage (id lưu trong DB, có thể là trường đã xoá); null = Không điền. */
  dateFieldId: string | null;
}

function revalidate(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Space chưa có stage nào → tạo 7 stage mặc định (spec mục 6). skipDuplicates + unique(space, tên): 2 lượt mở cùng lúc không tạo trùng bộ. */
async function ensureStages(spaceId: string) {
  let stages = await db.crmCustomerStage.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  if (stages.length === 0) {
    await db.crmCustomerStage.createMany({
      data: DEFAULT_CUSTOMER_STAGES.map((name, i) => ({ spaceId, name, order: i + 1 })),
      skipDuplicates: true,
    });
    stages = await db.crmCustomerStage.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  }
  return stages;
}

async function loadStage(spaceId: string, stageId: string) {
  const stage = await db.crmCustomerStage.findFirst({ where: { id: stageId, spaceId }, select: { id: true, name: true } });
  if (!stage) throw new ActionError(STAGE_NOT_FOUND);
  return stage;
}

/** Danh mục cho trang Khách hàng khi người xem là thành viên space CRM (EXC-2191): cột Stage + Product line của Sheet. */
export interface CustomerPageCrmLookups {
  /** Stage theo thứ tự cài đặt (khách chưa có stage tính vào stage đầu). */
  stages: { id: string; name: string }[];
  /** Danh mục Product line (chung toàn app). */
  productLines: { id: string; name: string }[];
}

/**
 * Người xem có dùng được Stage khách hàng không (thành viên space CRM) + danh mục cho Sheet. null = không dùng được →
 * trang Khách hàng ẩn cột Stage (spec EXC-2191 mục 8).
 */
export async function getCustomerPageCrmLookups(spaceId: string): Promise<CustomerPageCrmLookups | null> {
  let access;
  try {
    access = await requireSales(parseInput(z.object({ spaceId: id }), { spaceId }).spaceId);
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  }
  const [stages, productLines] = await Promise.all([
    ensureStages(access.spaceId),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { stages: stages.map((s) => ({ id: s.id, name: s.name })), productLines };
}

/**
 * Đổi stage của 1 khách: lưu stage + ghi 1 dòng lịch sử "Stage khách hàng: A → B" (tên stage lúc đổi).
 * EXC-2218: stage đích gắn trường Ngày và trường của khách đang trống → ghi ngày hôm nay (giờ VN) + 1 dòng lịch sử của trường đó,
 * chung transaction với đổi stage. Ghi ngày lỗi thì đổi stage lại 1 lần không kèm ngày — ghi ngày không được làm hỏng việc đổi
 * stage (spec mục 9). Không cần quyền thêm: ai đổi được stage thì lần đổi đó điền ngày.
 */
export async function moveCustomerStage(input: { spaceId: string; customerId: string; stageId: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, customerId: id, stageId: id }), input);
  const access = await requireSales(data.spaceId);
  const [customer, stages] = await Promise.all([
    db.crmCustomer.findFirst({
      where: { AND: [{ id: data.customerId, spaceId: access.spaceId }, access.customerWhere] },
      select: { id: true, ownerId: true, customerStageId: true },
    }),
    ensureStages(access.spaceId),
  ]);
  if (!customer) throw new ActionError(CUSTOMER_NOT_FOUND);
  if (!customerCan(access.hasSpace, access.userId, customer.ownerId).edit) throw new ActionError(CUSTOMER_STAGE_EDIT_DENIED);
  const target = stages.find((s) => s.id === data.stageId);
  if (!target) throw new ActionError(STAGE_NOT_FOUND);
  const currentId = effectiveStageId(customer.customerStageId, stages);
  if (currentId === target.id) return;
  const current = stages.find((s) => s.id === currentId);
  const dateFieldId = target.dateFieldId;
  const save = (fillDate: boolean) =>
    db.$transaction(async (tx) => {
      await tx.crmCustomer.update({ where: { id: customer.id }, data: { customerStageId: target.id } });
      await tx.customerChangeLog.create({
        data: { customerId: customer.id, field: CUSTOMER_STAGE_FIELD, oldValue: current?.name ?? null, newValue: target.name, userId: access.userId },
      });
      if (!fillDate || !dateFieldId) return;
      const key = { customFieldId_customerId: { customFieldId: dateFieldId, customerId: customer.id } };
      const field = await tx.customField.findUnique({ where: { id: dateFieldId }, select: { id: true, spaceId: true, entity: true, type: true } });
      const before = await tx.customFieldValue.findUnique({ where: key, select: { value: true } });
      const ymd = stageAutoFillDate(field, access.spaceId, before?.value, new Date());
      if (!ymd) return;
      await tx.customFieldValue.upsert({
        where: key,
        update: { value: ymd },
        create: { customFieldId: dateFieldId, customerId: customer.id, value: ymd },
      });
      await tx.customerChangeLog.create({
        data: { customerId: customer.id, field: `cf:${dateFieldId}`, oldValue: null, newValue: ymd, userId: access.userId },
      });
    });
  try {
    try {
      await save(true);
    } catch (err) {
      if (!dateFieldId) throw err;
      // Ghi ngày lỗi (vd trường vừa bị xoá đúng lúc đổi) → vẫn đổi stage, bỏ phần ghi ngày.
      console.error("[moveCustomerStage] tự điền ngày lỗi, đổi stage không kèm ngày", err);
      await save(false);
    }
  } catch (err) {
    // Stage vừa bị xoá ở Settings đúng lúc đổi → lỗi khoá ngoại (P2003); báo câu dễ hiểu thay cho lỗi chung.
    if ((err as { code?: string }).code === "P2003") throw new ActionError(STAGE_NOT_FOUND);
    throw err;
  }
  revalidate(access.spaceId);
}

/** Tên stage hiện tại của 1 khách (chi tiết khách — chỉ đọc). */
export async function getCustomerStageName(spaceId: string, customerId: string): Promise<string | null> {
  const data = parseInput(z.object({ spaceId: id, customerId: id }), { spaceId, customerId });
  const access = await requireSales(data.spaceId);
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id: data.customerId, spaceId: access.spaceId }, access.customerWhere] },
    select: { customerStageId: true },
  });
  if (!customer) return null;
  const stages = await ensureStages(access.spaceId);
  const sid = effectiveStageId(customer.customerStageId, stages);
  return stages.find((s) => s.id === sid)?.name ?? null;
}

// ========== Cài stage (Settings > Stage khách hàng) ==========

export async function listCustomerStages(input: { spaceId: string }): Promise<CustomerStageOption[]> {
  const access = await requireSales(parseInput(z.object({ spaceId: id }), input).spaceId);
  const stages = await ensureStages(access.spaceId);
  // OGS-174: chỉ đếm khách người xem mở được (không lộ số khách team khác).
  const counts = await db.crmCustomer.groupBy({ by: ["customerStageId"], where: { AND: [{ spaceId: access.spaceId }, access.customerWhere] }, _count: { _all: true } });
  const stageIds = new Set(stages.map((s) => s.id));
  const byStage = new Map<string, number>();
  for (const c of counts) {
    const sid = c.customerStageId && stageIds.has(c.customerStageId) ? c.customerStageId : stages[0].id;
    byStage.set(sid, (byStage.get(sid) ?? 0) + c._count._all);
  }
  return stages.map((s) => ({ id: s.id, name: s.name, order: s.order, customerCount: byStage.get(s.id) ?? 0, dateFieldId: s.dateFieldId }));
}

/**
 * Trường tuỳ chỉnh dạng Ngày của khách trong space — lựa chọn của ô "Tự điền ngày vào trường" (EXC-2218).
 */
export async function listCustomerStageDateFields(input: { spaceId: string }): Promise<{ id: string; name: string }[]> {
  const access = await requireSales(parseInput(z.object({ spaceId: id }), input).spaceId);
  return db.customField.findMany({
    where: { spaceId: access.spaceId, entity: "customer", type: "DATE" },
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

/**
 * Gắn / bỏ trường Ngày tự điền cho 1 stage (EXC-2218) — cùng quyền cài stage; trường phải cùng space, của khách, dạng Ngày.
 */
export async function setCustomerStageDateField(input: { spaceId: string; stageId: string; dateFieldId: string | null }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageId: id, dateFieldId: id.nullable() }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  if (data.dateFieldId) {
    const field = await db.customField.findUnique({ where: { id: data.dateFieldId }, select: { id: true, spaceId: true, entity: true, type: true } });
    if (!isStageDateField(field, access.spaceId)) throw new ActionError(STAGE_DATE_FIELD_INVALID);
  }
  await db.crmCustomerStage.update({ where: { id: stage.id }, data: { dateFieldId: data.dateFieldId } });
  revalidate(access.spaceId);
}

export async function createCustomerStage(input: { spaceId: string; name: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, name: stageName }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stages = await ensureStages(access.spaceId);
  if (isDuplicateStageName(data.name, stages)) throw new ActionError(DUPLICATE_NAME);
  const last = stages.reduce((max, s) => Math.max(max, s.order), 0);
  try {
    await db.crmCustomerStage.create({ data: { spaceId: access.spaceId, name: data.name, order: last + 1 } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ActionError(DUPLICATE_NAME);
    throw err;
  }
  revalidate(access.spaceId);
}

export async function renameCustomerStage(input: { spaceId: string; stageId: string; name: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageId: id, name: stageName }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  const stages = await db.crmCustomerStage.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true } });
  if (isDuplicateStageName(data.name, stages, stage.id)) throw new ActionError(DUPLICATE_NAME);
  try {
    await db.crmCustomerStage.update({ where: { id: stage.id }, data: { name: data.name } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ActionError(DUPLICATE_NAME);
    throw err;
  }
  revalidate(access.spaceId);
}

/**
 * Xoá stage: khách đang ở stage đó (gồm khách chưa có stage nếu xoá stage đầu) chuyển hẳn về stage đầu tiên còn lại,
 * mỗi khách 1 dòng lịch sử (spec mục 9). Không xoá stage cuối cùng.
 */
export async function deleteCustomerStage(input: { spaceId: string; stageId: string }): Promise<{ moved: number }> {
  const data = parseInput(z.object({ spaceId: id, stageId: id }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  const stages = await ensureStages(access.spaceId);
  const target = fallbackStageAfterDelete(stages, stage.id);
  if (!target) throw new ActionError(KEEP_ONE_STAGE);
  const isFirst = stages[0].id === stage.id;
  const where = { spaceId: access.spaceId, OR: [{ customerStageId: stage.id }, ...(isFirst ? [{ customerStageId: null }] : [])] };
  const moved = await db.$transaction(async (tx) => {
    const affected = await tx.crmCustomer.findMany({ where, select: { id: true } });
    if (affected.length > 0) {
      const ids = affected.map((c) => c.id);
      await tx.crmCustomer.updateMany({ where: { id: { in: ids } }, data: { customerStageId: target.id } });
      await tx.customerChangeLog.createMany({
        data: ids.map((customerId) => ({ customerId, field: CUSTOMER_STAGE_FIELD, oldValue: stage.name, newValue: target.name, userId: access.userId })),
      });
    }
    await tx.crmCustomerStage.delete({ where: { id: stage.id } });
    return affected.length;
  });
  revalidate(access.spaceId);
  return { moved };
}

/** Sắp xếp lại: `stageIds` = toàn bộ stage của space theo thứ tự mới. */
export async function reorderCustomerStages(input: { spaceId: string; stageIds: string[] }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageIds: z.array(id).min(1).max(100) }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const existing = await db.crmCustomerStage.findMany({ where: { spaceId: access.spaceId }, select: { id: true } });
  const ok = existing.length === data.stageIds.length && new Set(data.stageIds).size === data.stageIds.length && existing.every((s) => data.stageIds.includes(s.id));
  if (!ok) throw new ActionError("Danh sách stage đã thay đổi — tải lại trang");
  await db.$transaction(data.stageIds.map((sid, i) => db.crmCustomerStage.update({ where: { id: sid }, data: { order: i + 1 } })));
  revalidate(access.spaceId);
}
