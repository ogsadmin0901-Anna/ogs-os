"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { nextFinanceCode } from "@/lib/finance/finance-codes";
import { contractSchema, FIN_MSG, idSchema, legacyStatusProblem, parseFinanceInput, type ContractInput } from "@/lib/finance/finance-model";
import { contractEditProblem } from "@/lib/annexes/annex-model";
import { contractSnapshot, writeFinDeleteLog } from "@/lib/finance/fin-delete-log-server";

// Hợp đồng / Phụ lục CON### (OGS-69). Chỉ finance.manage. Hợp đồng KHÔNG bị khóa kỳ.
//  - Hợp đồng: dự án để trống được; OGS-368: không còn cấp PRJ từ hợp đồng (PRJ cấp theo báo giá CEO duyệt + email); hợp đồng đã gắn PRJ cũ thì
//    không đổi dự án / loại được.
//  - Phụ lục: bắt buộc hợp đồng gốc + dự án, gốc phải là Hợp đồng (không có phụ lục của phụ lục) và cùng dự án.
//  - Xóa bị chặn khi còn hóa đơn, phụ lục hoặc khoản chi gắn vào (khóa ngoại Restrict là chốt chặn cuối).
//  - OGS-438: xoá thành công → 1 dòng nhật ký xoá (nội dung cũ), cùng giao dịch.

type Tx = Prisma.TransactionClient;

async function assertContractRefs(tx: Tx, data: ContractInput, selfId: string | null): Promise<void> {
  const [project, costCenter] = await Promise.all([
    data.projectId ? tx.spaceProject.findUnique({ where: { id: data.projectId }, select: { id: true } }) : null,
    tx.finCostCenter.findUnique({ where: { id: data.costCenterId }, select: { id: true } }),
  ]);
  if (data.projectId && !project) throw new ActionError("Không tìm thấy dự án");
  if (!costCenter) throw new ActionError("Không tìm thấy Cost Center");
  if (data.partnerVendorId && !(await tx.finVendor.findUnique({ where: { id: data.partnerVendorId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy đối tác (nhà cung cấp)");
  }
  if (data.ownerId && !(await tx.user.findUnique({ where: { id: data.ownerId }, select: { id: true } }))) {
    throw new ActionError("Không tìm thấy người phụ trách");
  }
  if (data.kind === "ANNEX" && data.parentContractId) {
    if (data.parentContractId === selfId) throw new ActionError(FIN_MSG.annexSelfParent);
    const parent = await tx.finContract.findUnique({ where: { id: data.parentContractId }, select: { kind: true, projectId: true } });
    if (!parent) throw new ActionError("Không tìm thấy hợp đồng gốc");
    if (parent.kind !== "CONTRACT") throw new ActionError(FIN_MSG.annexOfAnnex);
    if (parent.projectId !== data.projectId) throw new ActionError(FIN_MSG.annexProjectMismatch);
  }
}

function contractData(data: ContractInput) {
  return {
    kind: data.kind,
    parentContractId: data.parentContractId,
    projectId: data.projectId,
    title: data.title,
    status: data.status,
    billingFrequency: data.billingFrequency,
    revenueRecognition: data.revenueRecognition,
    signedDate: data.signedDate,
    startDate: data.startDate,
    endDate: data.endDate,
    valueExVat: data.valueExVat,
    vatRate: data.vatRate,
    costCenterId: data.costCenterId,
    collectionRoute: data.collectionRoute,
    partnerVendorId: data.partnerVendorId,
    ownerId: data.ownerId,
    docUrl: data.docUrl,
    note: data.note,
  };
}

export async function createFinContract(input: unknown): Promise<{ id: string; code: string }> {
  const { session } = await requireFinanceManage();
  const data = parseFinanceInput(contractSchema, input);
  const legacy = legacyStatusProblem(null, data.status);
  if (legacy) throw new ActionError(legacy);
  const created = await db.$transaction(async (tx) => {
    await assertContractRefs(tx, data, null);
    const code = await nextFinanceCode(tx, "CON");
    return tx.finContract.create({ data: { ...contractData(data), code, createdById: session.user.id }, select: { id: true, code: true } });
  });
  revalidatePath("/finance", "layout");
  return created;
}

export async function updateFinContract(id: unknown, input: unknown): Promise<void> {
  await requireFinanceManage();
  const contractId = parseFinanceInput(idSchema, id);
  const data = parseFinanceInput(contractSchema, input);
  await db.$transaction(async (tx) => {
    const old = await tx.finContract.findUnique({
      where: { id: contractId },
      select: { projectId: true, status: true, issuedProject: { select: { id: true } }, _count: { select: { annexes: true } } },
    });
    if (!old) throw new ActionError(FIN_MSG.notFound);
    const legacy = legacyStatusProblem(old.status, data.status);
    if (legacy) throw new ActionError(legacy);
    // OGS-177: hợp đồng đã Cấp PRJ → giữ nguyên dự án đã cấp + loại Hợp đồng.
    const locked = contractEditProblem(old.issuedProject?.id ?? null, { kind: data.kind, projectId: data.projectId });
    if (locked) throw new ActionError(locked);
    // Hợp đồng đang có phụ lục: không thành Phụ lục được (phụ lục của phụ lục), không đổi dự án (phụ lục phải cùng dự án).
    if (old._count.annexes > 0 && (data.kind === "ANNEX" || old.projectId !== data.projectId)) throw new ActionError(FIN_MSG.contractHasAnnexes);
    await assertContractRefs(tx, data, contractId);
    await tx.finContract.update({ where: { id: contractId }, data: contractData(data) });
  });
  revalidatePath("/finance", "layout");
}

export async function deleteFinContract(id: unknown): Promise<void> {
  const { session } = await requireFinanceManage();
  const contractId = parseFinanceInput(idSchema, id);
  await db.$transaction(async (tx) => {
    const c = await tx.finContract.findUnique({
      where: { id: contractId },
      select: { _count: { select: { invoices: true, annexes: true, expenses: true } } },
    });
    if (!c) throw new ActionError(FIN_MSG.notFound);
    if (c._count.invoices + c._count.annexes + c._count.expenses > 0) throw new ActionError(FIN_MSG.deleteContract);
    await writeFinDeleteLog(tx, session.user.id, contractId, await contractSnapshot(tx, contractId));
    await tx.finContract.delete({ where: { id: contractId } });
  });
  revalidatePath("/finance", "layout");
}
