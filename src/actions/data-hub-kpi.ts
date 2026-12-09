"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { requireKpiManage } from "@/lib/data-hub/data-hub-access";
import {
  effectiveFromError,
  kpiInputSchema,
  kpiSnapshotInputSchema,
  kpiUsageInputSchema,
  kpiVersionInputSchema,
  nextVersionNo,
  planSnapshot,
  versionLabel,
} from "@/lib/data-hub/kpi-model";

// Data Hub → Từ điển KPI & Công thức (OGS-83 · 07.4). Chỉ quyền datahub.kpi.manage (CEO / Admin) — kiểm ở server. Luật phiên bản /
// chốt số: kpi-model.ts. Phiên bản và số đã chốt KHÔNG có đường sửa / xoá (DB còn trigger chặn sửa — prisma/sql/2026-12-10-ogs83-…).
// Tạo phiên bản / chốt số khoá dòng KPI (FOR UPDATE) → 2 người bấm cùng lúc không ra 2 bản cùng số hay 2 số cùng kỳ.

const PAGE = "/data-hub";

function isUniqueError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

async function lockKpi(tx: Prisma.TransactionClient, kpiId: string): Promise<{ code: string }> {
  const rows = await tx.$queryRaw<{ code: string }[]>`SELECT "code" FROM "kpi_definition" WHERE "id" = ${kpiId} FOR UPDATE`;
  if (!rows[0]) throw new ActionError("KPI không tồn tại");
  return rows[0];
}

export async function createKpi(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireKpiManage();
  const data = parseInput(kpiInputSchema, input);
  try {
    const row = await db.kpiDefinition.create({ data: { ...data, createdById: session.user.id }, select: { id: true, code: true } });
    revalidatePath(PAGE);
    return row;
  } catch (err) {
    if (isUniqueError(err)) throw new ActionError(`Mã KPI ${data.code} đã có trong từ điển`);
    throw err;
  }
}

/** Sửa thông tin chung của KPI (tên, định nghĩa chung, nguồn, grain, múi giờ). Định nghĩa / công thức theo kỳ → tạo phiên bản mới. */
export async function updateKpi(kpiId: string, input: unknown): Promise<void> {
  await requireKpiManage();
  const id = assertId(kpiId, "Mã KPI");
  const data = parseInput(kpiInputSchema, input);
  try {
    await db.kpiDefinition.update({ where: { id }, data });
  } catch (err) {
    if (isUniqueError(err)) throw new ActionError(`Mã KPI ${data.code} đã có trong từ điển`);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") throw new ActionError("KPI không tồn tại");
    throw err;
  }
  revalidatePath(PAGE);
}

export async function createKpiVersion(kpiId: string, input: unknown): Promise<{ versionNo: number }> {
  const { session } = await requireKpiManage();
  const id = assertId(kpiId, "Mã KPI");
  const data = parseInput(kpiVersionInputSchema, input);
  const versionNo = await db.$transaction(async (tx) => {
    await lockKpi(tx, id);
    const [versions, snapshots] = await Promise.all([
      tx.kpiVersion.findMany({ where: { kpiId: id }, select: { id: true, versionNo: true, effectiveFrom: true } }),
      tx.kpiSnapshot.findMany({ where: { kpiId: id }, select: { period: true } }),
    ]);
    const error = effectiveFromError(data.effectiveFrom, versions, snapshots.map((s) => s.period));
    if (error) throw new ActionError(error);
    const no = nextVersionNo(versions.map((v) => v.versionNo));
    await tx.kpiVersion.create({
      data: { kpiId: id, versionNo: no, definition: data.definition, formula: data.formula, effectiveFrom: data.effectiveFrom, createdById: session.user.id },
    });
    return no;
  });
  revalidatePath(PAGE);
  return { versionNo };
}

/** Chốt số 1 kỳ — ghi kèm phiên bản có hiệu lực trong kỳ (bắt buộc). Kỳ đã chốt → lỗi (không sửa số quá khứ). */
export async function lockKpiSnapshot(kpiId: string, input: unknown): Promise<{ period: string; version: string }> {
  const { session } = await requireKpiManage();
  const id = assertId(kpiId, "Mã KPI");
  const data = parseInput(kpiSnapshotInputSchema, input);
  const result = await db.$transaction(async (tx) => {
    await lockKpi(tx, id);
    const [versions, snapshots] = await Promise.all([
      tx.kpiVersion.findMany({ where: { kpiId: id }, select: { id: true, versionNo: true, effectiveFrom: true } }),
      tx.kpiSnapshot.findMany({ where: { kpiId: id }, select: { period: true } }),
    ]);
    const plan = planSnapshot(data.period, versions, snapshots.map((s) => s.period));
    if (!plan.ok) throw new ActionError(plan.error);
    await tx.kpiSnapshot.create({
      data: { kpiId: id, period: data.period, value: new Prisma.Decimal(data.value), versionId: plan.versionId, note: data.note, lockedById: session.user.id },
    });
    return { period: data.period, version: versionLabel(plan.versionNo) };
  });
  revalidatePath(PAGE);
  return result;
}

export async function addKpiUsage(kpiId: string, input: unknown): Promise<void> {
  const { session } = await requireKpiManage();
  const id = assertId(kpiId, "Mã KPI");
  const data = parseInput(kpiUsageInputSchema, input);
  const exists = await db.kpiDefinition.count({ where: { id } });
  if (!exists) throw new ActionError("KPI không tồn tại");
  try {
    await db.kpiUsage.create({ data: { kpiId: id, name: data.name, path: data.path, createdById: session.user.id } });
  } catch (err) {
    if (isUniqueError(err)) throw new ActionError("Đường dẫn này đã có trong danh sách nơi dùng của KPI");
    throw err;
  }
  revalidatePath(PAGE);
}

export async function removeKpiUsage(usageId: string): Promise<void> {
  await requireKpiManage();
  const id = assertId(usageId, "Mã nơi dùng");
  const res = await db.kpiUsage.deleteMany({ where: { id } });
  if (res.count === 0) throw new ActionError("Nơi dùng không còn");
  revalidatePath(PAGE);
}
