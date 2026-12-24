"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import {
  assertId,
  assertIdArray,
  assertOptionalSameSpaceFk,
  assertOptionalSpaceMemberUser,
  assertSpaceAccess,
  assertSpaceConfigAccess,
  assertWorkItemAccess,
  getSpaceConfigAccess,
  isId,
  isSpaceConfigAdmin,
} from "@/lib/authz";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem, type CreateWorkItemData } from "@/lib/work-item-create";
import { assertNoAgentOnHrFin, isHrFinSpace } from "@/lib/hr-fin/hr-fin-server";
import {
  HR_FIN_CYCLES,
  HR_FIN_GROUPS,
  HR_FIN_MSG,
  HR_FIN_TEMPLATE_NAME_MAX,
  isValidDueRule,
} from "@/lib/hr-fin/hr-fin-model";

// Space HR & FIN (OGS-148): tạo việc (kèm Nhân viên liên quan), Nhân viên liên quan, tab Phê duyệt, mẫu việc định kỳ (Cài đặt).
// Quyền: xem / tạo việc = thành viên space (Admin hệ thống mọi space); agent / MCP không vào được space HR & FIN (lõi authz chặn).
// Sửa mẫu định kỳ: chỉ chủ space + Admin / CEO (OGS-238). Luật duyệt nằm ở hàm đổi trạng thái lõi (src/lib/work-item-status-gate.ts).

/** Tối đa nhân viên liên quan / việc. */
const EMPLOYEES_MAX = 50;

async function assertHrFinSpace(spaceId: string): Promise<void> {
  if (!(await isHrFinSpace(spaceId))) throw new ActionError(HR_FIN_MSG.notHrFinSpace);
}

/** Hồ sơ nhân viên có thật (chỉ id — không chép tên / dữ liệu hồ sơ). */
async function assertEmployeeIds(ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const rows = await db.employee.findMany({ where: { id: { in: unique } }, select: { id: true } });
  if (rows.length !== unique.length) throw new ActionError(HR_FIN_MSG.employeeNotFound);
  return unique;
}

// ---------- Việc ----------

/**
 * Tạo việc ở space HR & FIN (form "Tạo việc" của tab Việc): như createWorkItem (kiểm quyền, luật trạng thái, không giao cho agent,
 * Kỳ / Nhóm / Link) + Nhân viên liên quan — ghi trong CÙNG giao dịch.
 */
export async function createHrFinWorkItem(data: CreateWorkItemData & { employeeIds?: string[] }) {
  const session = await requireAuth();
  const { employeeIds: rawEmployees, ...rest } = data ?? ({} as CreateWorkItemData);
  const employeeIds = await assertEmployeeIds(assertIdArray(rawEmployees ?? [], EMPLOYEES_MAX, "Nhân viên liên quan"));
  const plan = await planWorkItemCreate(session, rest);
  await assertHrFinSpace(plan.spaceId);
  const item = await db.$transaction(async (tx) => {
    const created = await writeWorkItem(tx, plan);
    if (employeeIds.length) await tx.workItemEmployee.createMany({ data: employeeIds.map((employeeId) => ({ workItemId: created.id, employeeId })) });
    return created;
  });
  await finishWorkItemCreate(plan, item);
  return { id: item.id };
}

/** Nhân viên liên quan của việc — tên đọc từ hồ sơ (spec AC7). */
export async function getWorkItemEmployees(workItemId: string): Promise<{ id: string; name: string; code: string | null }[]> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId);
  const rows = await db.workItemEmployee.findMany({
    where: { workItemId: item.id },
    select: { employee: { select: { id: true, fullName: true, code: true } } },
    orderBy: { employee: { fullName: "asc" } },
  });
  return rows.map((r) => ({ id: r.employee.id, name: r.employee.fullName, code: r.employee.code }));
}

/** Đặt lại Nhân viên liên quan (quyền sửa việc; chỉ việc của space HR & FIN). */
export async function setWorkItemEmployees(workItemId: string, employeeIds: string[]) {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, workItemId, "edit");
  if (!(await isHrFinSpace(item.spaceId))) throw new ActionError(HR_FIN_MSG.fieldsOnlyHrFin);
  const ids = await assertEmployeeIds(assertIdArray(employeeIds, EMPLOYEES_MAX, "Nhân viên liên quan"));
  await db.$transaction([
    db.workItemEmployee.deleteMany({ where: { workItemId: item.id, employeeId: { notIn: ids } } }),
    db.workItemEmployee.createMany({ data: ids.map((employeeId) => ({ workItemId: item.id, employeeId })), skipDuplicates: true }),
  ]);
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`);
}

/** Lựa chọn "Nhân viên liên quan": hồ sơ chưa nghỉ việc (chỉ id + tên + mã). Chỉ thành viên space HR & FIN / Admin. */
export async function listHrFinEmployeeOptions(spaceId: string): Promise<{ id: string; name: string; code: string | null }[]> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  await assertHrFinSpace(id);
  const rows = await db.employee.findMany({
    where: { status: { not: "RESIGNED" } },
    select: { id: true, fullName: true, code: true },
    orderBy: { fullName: "asc" },
    take: 2000,
  });
  return rows.map((r) => ({ id: r.id, name: r.fullName, code: r.code }));
}

// ---------- Mẫu việc định kỳ ----------

const nullableId = z.union([z.string().max(40), z.null()]).transform((v) => (v ? v : null));

const templateSchema = z.strictObject({
  name: z.string().trim().min(1, HR_FIN_MSG.templateNameRequired).max(HR_FIN_TEMPLATE_NAME_MAX, HR_FIN_MSG.templateNameTooLong),
  group: z.enum(HR_FIN_GROUPS),
  typeId: nullableId,
  cycle: z.enum(HR_FIN_CYCLES),
  dueMonthOffset: z.number().int().nullable(),
  dueDay: z.number().int().nullable(),
  assigneeId: nullableId,
  approverId: nullableId,
  enabled: z.boolean(),
});
export type HrFinTemplateInput = z.input<typeof templateSchema>;

/** Chủ space (Owner) hoặc Admin hệ thống của space HR & FIN — ngược lại lỗi. */
async function requireTemplateEditor(spaceId: unknown) {
  const session = await requireAuth();
  const id = assertId(spaceId, "spaceId");
  // OGS-238: CEO / Admin hệ thống sửa được mẫu việc định kỳ của mọi space HR & FIN (Hệ thống → Không gian).
  const access = await getSpaceConfigAccess(session, id);
  await assertHrFinSpace(id);
  if (!access.isOwner && !(await isSpaceConfigAdmin(session))) throw new ActionError(HR_FIN_MSG.ownerOnly);
  return { session, spaceId: id };
}

async function templateData(spaceId: string, raw: unknown) {
  const input = parseInput(templateSchema, raw);
  if (!isValidDueRule(input)) throw new ActionError(HR_FIN_MSG.invalidDueRule);
  const [typeId, assigneeId, approverId] = await Promise.all([
    assertOptionalSameSpaceFk(spaceId, "workItemType", input.typeId),
    assertOptionalSpaceMemberUser(spaceId, input.assigneeId, "Người làm mặc định"),
    assertOptionalSpaceMemberUser(spaceId, input.approverId, "Người duyệt mặc định"),
  ]);
  await assertNoAgentOnHrFin(spaceId, [assigneeId, approverId]);
  return {
    name: input.name,
    group: input.group,
    typeId: typeId ?? null,
    cycle: input.cycle,
    dueMonthOffset: input.dueMonthOffset,
    dueDay: input.dueDay,
    assigneeId: assigneeId ?? null,
    approverId: approverId ?? null,
    enabled: input.enabled,
  };
}

export interface HrFinTemplateRow {
  id: string;
  name: string;
  group: "HR" | "FIN";
  typeId: string | null;
  cycle: "MONTH" | "QUARTER" | "YEAR" | "ON_DEMAND";
  dueMonthOffset: number | null;
  dueDay: number | null;
  assigneeId: string | null;
  approverId: string | null;
  enabled: boolean;
}

/** Mẫu việc định kỳ của space (thành viên xem được; chỉ chủ space / Admin sửa). */
export async function listHrFinTemplates(spaceId: string): Promise<HrFinTemplateRow[]> {
  const session = await requireAuth();
  const id = await assertSpaceConfigAccess(session, spaceId, "read");
  await assertHrFinSpace(id);
  return db.hrFinTemplate.findMany({
    where: { spaceId: id },
    select: { id: true, name: true, group: true, typeId: true, cycle: true, dueMonthOffset: true, dueDay: true, assigneeId: true, approverId: true, enabled: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

function templatesChanged(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}/settings/recurring`);
}

export async function createHrFinTemplate(spaceId: string, input: HrFinTemplateInput) {
  const { spaceId: id } = await requireTemplateEditor(spaceId);
  const data = await templateData(id, input);
  const max = await db.hrFinTemplate.aggregate({ where: { spaceId: id }, _max: { sortOrder: true } });
  await db.hrFinTemplate.create({ data: { ...data, spaceId: id, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  templatesChanged(id);
}

async function templateSpaceId(templateId: unknown): Promise<string> {
  const row = isId(templateId) ? await db.hrFinTemplate.findUnique({ where: { id: templateId }, select: { spaceId: true } }) : null;
  if (!row) throw new ActionError(HR_FIN_MSG.templateNotFound);
  return row.spaceId;
}

export async function updateHrFinTemplate(templateId: string, input: HrFinTemplateInput) {
  const { spaceId } = await requireTemplateEditor(await templateSpaceId(templateId));
  const data = await templateData(spaceId, input);
  await db.hrFinTemplate.update({ where: { id: templateId }, data });
  templatesChanged(spaceId);
}

export async function setHrFinTemplateEnabled(templateId: string, enabled: boolean) {
  const { spaceId } = await requireTemplateEditor(await templateSpaceId(templateId));
  await db.hrFinTemplate.update({ where: { id: templateId }, data: { enabled: enabled === true } });
  templatesChanged(spaceId);
}

export async function deleteHrFinTemplate(templateId: string) {
  const { spaceId } = await requireTemplateEditor(await templateSpaceId(templateId));
  await db.hrFinTemplate.delete({ where: { id: templateId } });
  templatesChanged(spaceId);
}
