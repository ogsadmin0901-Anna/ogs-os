"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { requireHrManage } from "@/lib/hr/access";
import { catalogNameKey, CATALOG_LABEL, HR_MSG, isCatalogKind, wouldCreateCycle, type CatalogKind } from "@/lib/hr/hr-model";
import { catalogItemSchema, type CatalogItemInput } from "@/lib/hr/hr-schema";
import { applyDepartmentHead } from "@/lib/hr/org-server";

// S6 Danh mục Nhân sự (OGS-13) — chỉ hr.manage. Phòng ban (cây), Chức danh (gắn phòng ban — OGS-89), Cấp bậc, Loại nhân sự
// (OGS-89), Ngành hàng, Kênh, Scope.
// Tên không trùng trong cùng danh mục (không phân biệt hoa thường). Mục đang được dùng không xoá được (server từ chối kể cả khi
// gọi thẳng action — kiểm ở đây + FK Restrict), chỉ "Ngừng sử dụng". Phòng ban có Trưởng phòng (OGS-21, lib/hr/org-server).

type Tx = Prisma.TransactionClient;

interface CatalogRecord {
  id: string;
  name: string;
  parentId?: string | null;
}

/** Phần chung của 7 bảng danh mục (cùng cột id / name / isActive / sortOrder). */
interface CatalogDelegate {
  findMany(args: { select: Record<string, boolean> }): Promise<CatalogRecord[]>;
  findUnique(args: { where: { id: string }; select: Record<string, boolean> }): Promise<CatalogRecord | null>;
  create(args: { data: Record<string, unknown>; select: { id: true } }): Promise<{ id: string }>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

function delegateOf(tx: Tx, kind: CatalogKind): CatalogDelegate {
  const map = {
    department: tx.hrDepartment,
    jobTitle: tx.hrJobTitle,
    level: tx.hrJobLevel,
    employeeType: tx.hrEmployeeType,
    industry: tx.hrIndustry,
    channel: tx.hrChannel,
    scope: tx.hrScope,
  } as const;
  return map[kind] as unknown as CatalogDelegate;
}

function assertKind(kind: unknown): CatalogKind {
  if (!isCatalogKind(kind)) throw new ActionError("Danh mục không hợp lệ");
  return kind;
}

/** Số chỗ đang dùng 1 mục (hồ sơ NV, phân công, phòng con; phòng ban tính cả NV kiêm nhiệm). */
async function usageCount(tx: Tx, kind: CatalogKind, id: string): Promise<number> {
  switch (kind) {
    case "department": {
      const [employees, secondary, children] = await Promise.all([
        tx.employee.count({ where: { departmentId: id } }),
        tx.employeeDepartment.count({ where: { departmentId: id } }),
        tx.hrDepartment.count({ where: { parentId: id } }),
      ]);
      return employees + secondary + children;
    }
    case "jobTitle":
      return tx.employee.count({ where: { jobTitleId: id } });
    case "level":
      return tx.employee.count({ where: { levelId: id } });
    case "employeeType":
      return tx.employee.count({ where: { employeeTypeId: id } });
    case "channel":
      return tx.hrChannelAssignment.count({ where: { channelId: id } });
    case "industry":
      return tx.hrChannelAssignment.count({ where: { industryId: id } });
    case "scope":
      return tx.hrChannelAssignment.count({ where: { scopeId: id } });
  }
}

async function assertNameFree(tx: Tx, kind: CatalogKind, name: string, exceptId: string | null): Promise<void> {
  const rows = await delegateOf(tx, kind).findMany({ select: { id: true, name: true } });
  const key = catalogNameKey(name);
  if (rows.some((r) => r.id !== exceptId && catalogNameKey(r.name) === key)) throw new ActionError(HR_MSG.nameTaken);
}

/** Phòng cha hợp lệ: tồn tại, không phải chính nó / phòng con của nó (không tạo vòng lặp). */
async function assertParent(tx: Tx, id: string | null, parentId: string | null): Promise<void> {
  if (!parentId) return;
  const rows = await tx.hrDepartment.findMany({ select: { id: true, parentId: true } });
  if (!rows.some((r) => r.id === parentId)) throw new ActionError("Phòng cha không tồn tại");
  if (id && wouldCreateCycle(id, parentId, new Map(rows.map((r) => [r.id, r.parentId])))) throw new ActionError(HR_MSG.departmentCycle);
}

/** Phòng ban của chức danh: tồn tại; phòng đã ngừng chỉ giữ được khi chức danh đang gắn sẵn. */
async function assertTitleDepartment(tx: Tx, departmentId: string | null, currentId: string | null): Promise<void> {
  if (!departmentId) return;
  const dept = await tx.hrDepartment.findUnique({ where: { id: departmentId }, select: { name: true, isActive: true } });
  if (!dept) throw new ActionError("Phòng ban không tồn tại");
  if (!dept.isActive && departmentId !== currentId) throw new ActionError(`Phòng ban "${dept.name}": ${HR_MSG.inactiveItem}`);
}

function done(): void {
  revalidatePath("/hr/catalog");
  revalidatePath("/hr/employees");
  revalidatePath("/hr/org");
}

export async function createCatalogItem(kind: CatalogKind, input: CatalogItemInput): Promise<{ id: string }> {
  const { session } = await requireHrManage();
  const k = assertKind(kind);
  const data = parseInput(catalogItemSchema, input);
  const id = await db.$transaction(async (tx) => {
    await assertNameFree(tx, k, data.name, null);
    const values: Record<string, unknown> = { name: data.name, sortOrder: data.sortOrder ?? 0 };
    if (k === "department") {
      await assertParent(tx, null, data.parentId ?? null);
      values.parentId = data.parentId ?? null;
    }
    if (k === "level") values.rank = data.rank ?? 0;
    if (k === "jobTitle") {
      await assertTitleDepartment(tx, data.departmentId ?? null, null);
      values.departmentId = data.departmentId ?? null;
    }
    const created = (await delegateOf(tx, k).create({ data: values, select: { id: true } })).id;
    if (k === "department" && data.headEmployeeId) await applyDepartmentHead(tx, created, data.headEmployeeId, session.user.id);
    return created;
  });
  done();
  return { id };
}

export async function updateCatalogItem(kind: CatalogKind, itemId: string, input: CatalogItemInput): Promise<void> {
  const { session } = await requireHrManage();
  const k = assertKind(kind);
  const id = assertId(itemId, `Mã ${CATALOG_LABEL[k].toLowerCase()}`);
  const data = parseInput(catalogItemSchema, input);
  await db.$transaction(async (tx) => {
    const current = await delegateOf(tx, k).findUnique({ where: { id }, select: { id: true } });
    if (!current) throw new ActionError(`${CATALOG_LABEL[k]} không tồn tại`);
    await assertNameFree(tx, k, data.name, id);
    const values: Record<string, unknown> = { name: data.name };
    if (data.sortOrder !== undefined) values.sortOrder = data.sortOrder;
    if (k === "department" && data.parentId !== undefined) {
      await assertParent(tx, id, data.parentId);
      values.parentId = data.parentId;
    }
    if (k === "level" && data.rank !== undefined) values.rank = data.rank;
    if (k === "jobTitle" && data.departmentId !== undefined) {
      const title = await tx.hrJobTitle.findUnique({ where: { id }, select: { departmentId: true } });
      await assertTitleDepartment(tx, data.departmentId, title?.departmentId ?? null);
      values.departmentId = data.departmentId;
    }
    await delegateOf(tx, k).update({ where: { id }, data: values });
    if (k === "department" && data.headEmployeeId !== undefined) await applyDepartmentHead(tx, id, data.headEmployeeId, session.user.id);
  });
  done();
}

/** Bật / tắt "Ngừng sử dụng" — mục ngừng không hiện trong ô chọn khi thêm mới, hồ sơ đang dùng vẫn hiển thị. */
export async function setCatalogItemActive(kind: CatalogKind, itemId: string, isActive: boolean): Promise<void> {
  await requireHrManage();
  const k = assertKind(kind);
  const id = assertId(itemId, `Mã ${CATALOG_LABEL[k].toLowerCase()}`);
  await db.$transaction(async (tx) => {
    const current = await delegateOf(tx, k).findUnique({ where: { id }, select: { id: true } });
    if (!current) throw new ActionError(`${CATALOG_LABEL[k]} không tồn tại`);
    await delegateOf(tx, k).update({ where: { id }, data: { isActive: isActive === true } });
  });
  done();
}

/** Xoá mục CHƯA được dùng. Đang dùng → từ chối ("Đang được dùng — chỉ ngừng sử dụng"). */
export async function deleteCatalogItem(kind: CatalogKind, itemId: string): Promise<void> {
  await requireHrManage();
  const k = assertKind(kind);
  const id = assertId(itemId, `Mã ${CATALOG_LABEL[k].toLowerCase()}`);
  try {
    await db.$transaction(async (tx) => {
      const current = await delegateOf(tx, k).findUnique({ where: { id }, select: { id: true } });
      if (!current) throw new ActionError(`${CATALOG_LABEL[k]} không tồn tại`);
      if ((await usageCount(tx, k, id)) > 0) throw new ActionError(HR_MSG.itemInUse);
      await delegateOf(tx, k).delete({ where: { id } });
    });
  } catch (err) {
    // Có người gán mục này đúng lúc xoá → FK Restrict chặn.
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2003" || err.code === "P2014")) {
      throw new ActionError(HR_MSG.itemInUse);
    }
    throw err;
  }
  done();
}
