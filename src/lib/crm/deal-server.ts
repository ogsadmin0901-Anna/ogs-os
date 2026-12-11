import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import {
  DEAL_CODE_KEY,
  findSameNameProject,
  formatDealCode,
  handoverProjectPatch,
  lossReasonError,
  measureRangeError,
  type DealStatus,
  type HandoverValues,
} from "@/lib/crm/deal-model";
import { projectChatMemberIds, projectChatName } from "@/lib/projects/project-chat-model";
import { nextProjectCode } from "@/lib/projects/project-code";
import { DEAL_FIELD_KEYS, type UpdateWorkItemInput } from "@/lib/validations/work-item";

type DealFieldKey = (typeof DEAL_FIELD_KEYS)[number];

// Deal (OGS-60) phía máy chủ: cấp mã DEAL###, luật đổi stage (lý do mất bắt buộc khi vào nhóm Lost) — dùng chung cho
// tạo / sửa việc (work-items.ts), kéo thẻ (moveWorkItemToStage), nhập file Sale Funnel (crm-deal-import.ts).

type Client = Prisma.TransactionClient | typeof db;

/** Số lần thử tối đa khi số vừa cấp đã có deal dùng (mã DEAL đặt tay / dữ liệu cũ). */
const DEAL_CODE_ATTEMPTS = 50;

/**
 * Mã deal kế tiếp "DEAL007" của space — bộ đếm crm_code_counter (space, "DEAL"), CHỈ TĂNG (xoá deal không trả số về). Tăng bằng
 * 1 lệnh UPSERT (khoá dòng tới hết transaction) nên 2 người tạo cùng lúc không lấy trùng. Bộ đếm chưa có → bắt đầu từ số DEAL
 * lớn nhất đang có trong space. CHỈ gọi trong db.$transaction.
 */
export async function nextDealCode(tx: Prisma.TransactionClient, spaceId: string): Promise<string> {
  const key = DEAL_CODE_KEY;
  const pattern = `^${key}[0-9]+$`;
  for (let i = 0; i < DEAL_CODE_ATTEMPTS; i++) {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
      VALUES (
        ${spaceId}, ${key},
        COALESCE((SELECT MAX(CAST(substr("dealCode", ${key.length + 1}::int) AS BIGINT))::int FROM "work_item"
                  WHERE "spaceId" = ${spaceId} AND "dealCode" ~ ${pattern}), 0) + 1,
        now()
      )
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = "crm_code_counter"."value" + 1, "updatedAt" = now()
      RETURNING "value"`;
    const code = formatDealCode(Number(rows[0].value));
    const taken = await tx.workItem.findFirst({ where: { spaceId, dealCode: code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new Error("Không cấp được mã deal — thử lại");
}

/** Deal Status của 1 stage (null = không có stage → Open). */
export async function stageStatus(client: Client, stageId: string | null | undefined): Promise<DealStatus> {
  if (!stageId) return "OPEN";
  const stage = await client.crmPipelineStage.findUnique({ where: { id: stageId }, select: { name: true, phase: true } });
  return dealOutcome("TODO", stage?.name, stage?.phase);
}

/** Stage đầu tiên của space (Pitching) — deal tạo mới không chọn stage thì vào đây. */
export async function firstStageId(client: Client, spaceId: string): Promise<string | null> {
  const stage = await client.crmPipelineStage.findFirst({ where: { spaceId }, orderBy: [{ order: "asc" }, { id: "asc" }], select: { id: true } });
  return stage?.id ?? null;
}

/**
 * Luật Lost (spec OGS-60 mục 5, 9): deal đang / sắp ở stage nhóm Lost (Cancel) thì lý do mất phải có. `reason` = lý do SAU
 * khi lưu (gửi mới hoặc đang có). Thiếu → ActionError, không ghi gì.
 */
export async function assertDealLossReason(client: Client, stageId: string | null | undefined, reason: string | null | undefined): Promise<DealStatus> {
  const status = await stageStatus(client, stageId);
  const error = lossReasonError(status, reason);
  if (error) throw new ActionError(error);
  return status;
}

/** Item là loại "Deal". */
export async function isDealType(client: Client, typeId: string | null | undefined): Promise<boolean> {
  if (!typeId) return false;
  const type = await client.workItemType.findUnique({ where: { id: typeId }, select: { name: true } });
  return type?.name === "Deal";
}

// ---------- Trường deal khi tạo / sửa việc ----------

export const DEAL_ONLY_FIELDS = "Các trường Service Category, Kênh, báo giá, lý do mất, NMV, ngân sách, kỳ đo chỉ dùng cho Deal";
const SERVICE_CATEGORY_NOT_FOUND = "Service Category không tồn tại trong space này hoặc đã ngừng dùng";

type DealFieldInput = Partial<Pick<UpdateWorkItemInput, DealFieldKey>>;

const hasDealFields = (input: DealFieldInput): boolean => DEAL_FIELD_KEYS.some((k) => input[k] !== undefined);

/** Service Category phải thuộc space và đang dùng — trừ khi giữ nguyên mục deal đang có. */
async function assertServiceCategory(client: Client, spaceId: string | null, id: string | null | undefined, currentId?: string | null): Promise<void> {
  if (!id || id === currentId) return;
  const found = spaceId ? await client.crmServiceCategory.findFirst({ where: { id, spaceId, active: true }, select: { id: true } }) : null;
  if (!found) throw new ActionError(SERVICE_CATEGORY_NOT_FOUND);
}

/** Trường deal đã whitelist → data Prisma (undefined = không đổi). Service Category đã kiểm cùng space trước đó. */
function dealFieldData(p: DealFieldInput) {
  return {
    serviceCategoryId: p.serviceCategoryId,
    channel: p.channel,
    expectedCloseDate: p.expectedCloseDate,
    followUpDate: p.followUpDate,
    nextAction: p.nextAction,
    quoteUrl: p.quoteUrl,
    quoteVersion: p.quoteVersion,
    lossReason: p.lossReason,
    nmvTarget: p.nmvTarget,
    approvedBudget: p.approvedBudget,
    measureFrom: p.measureFrom,
    measureTo: p.measureTo,
  };
}

function assertMeasureRange(from: Date | null | undefined, to: Date | null | undefined): void {
  const error = measureRangeError(from ?? null, to ?? null);
  if (error) throw new ActionError(error);
}

/**
 * Tạo việc (createWorkItem): loại khác Deal mà gửi trường deal → lỗi. Deal: stage mặc định = stage đầu (Pitching), kiểm lý do
 * mất / kỳ đo / Service Category, người phụ trách deal (ownerId) = người được giao, ghi thời điểm vào stage. Mã DEAL cấp trong
 * transaction tạo (nextDealCode). Trả null khi không phải Deal.
 */
export async function dealCreatePlan(
  client: Client,
  args: { spaceId: string; isDeal: boolean; input: DealFieldInput; stageId: string | null; assigneeId: string | null; now?: Date },
): Promise<{ stageId: string | null; data: Partial<Prisma.WorkItemUncheckedCreateInput> } | null> {
  const { spaceId, isDeal, input } = args;
  if (!isDeal) {
    if (hasDealFields(input)) throw new ActionError(DEAL_ONLY_FIELDS);
    return null;
  }
  await assertServiceCategory(client, spaceId, input.serviceCategoryId);
  assertMeasureRange(input.measureFrom, input.measureTo);
  const stageId = args.stageId ?? (await firstStageId(client, spaceId));
  await assertDealLossReason(client, stageId, input.lossReason);
  return {
    stageId,
    data: {
      ...dealFieldData(input),
      ownerId: args.assigneeId,
      stageChangedAt: stageId ? args.now ?? new Date() : null,
    },
  };
}

/**
 * Sửa việc (updateWorkItem): trường deal chỉ cho Deal; đổi stage → ghi stageChangedAt + luật Lost (lý do sau khi lưu phải có);
 * xoá lý do khi deal đang ở Cancel cũng bị chặn; kỳ đo theo giá trị sau khi lưu; đổi người được giao → người phụ trách deal
 * (ownerId) đổi theo. `nextStageId` / `nextAssigneeId` / `nextTypeId` đã kiểm cùng space (undefined = không đổi).
 */
export async function dealUpdatePatch(
  client: Client,
  workItemId: string,
  spaceId: string | null,
  patch: DealFieldInput,
  next: { stageId: string | null | undefined; assigneeId: string | null | undefined; typeId: string | null | undefined },
  now: Date = new Date(),
): Promise<Prisma.WorkItemUncheckedUpdateInput> {
  const anyDeal = hasDealFields(patch);
  if (!anyDeal && next.stageId === undefined && next.assigneeId === undefined && next.typeId === undefined) return {};
  const row = await client.workItem.findUnique({
    where: { id: workItemId },
    select: { typeId: true, stageId: true, lossReason: true, measureFrom: true, measureTo: true, serviceCategoryId: true },
  });
  if (!row) return {};
  const isDeal = await isDealType(client, next.typeId === undefined ? row.typeId : next.typeId);
  if (!isDeal) {
    if (anyDeal) throw new ActionError(DEAL_ONLY_FIELDS);
    return {};
  }
  const stageId = next.stageId === undefined ? row.stageId : next.stageId;
  const stageChanged = stageId !== row.stageId;
  if (stageChanged || patch.lossReason !== undefined) {
    await assertDealLossReason(client, stageId, patch.lossReason === undefined ? row.lossReason : patch.lossReason);
  }
  if (patch.measureFrom !== undefined || patch.measureTo !== undefined) {
    assertMeasureRange(patch.measureFrom === undefined ? row.measureFrom : patch.measureFrom, patch.measureTo === undefined ? row.measureTo : patch.measureTo);
  }
  await assertServiceCategory(client, spaceId, patch.serviceCategoryId, row.serviceCategoryId);
  return {
    ...dealFieldData(patch),
    ...(stageChanged ? { stageChangedAt: now } : {}),
    ...(next.assigneeId !== undefined ? { ownerId: next.assigneeId } : {}),
  };
}

// ---------- Bàn giao dự án (OGS-60 bước 2) ----------

export const HANDOVER_DONE = (name: string | null) => (name ? `Deal đã bàn giao cho dự án “${name}”` : "Deal đã bàn giao cho một dự án");
export const PROJECT_TAKEN = "Dự án này đã nhận bàn giao từ deal khác — chọn dự án khác hoặc tạo mới";

/** `customerId` (dự án mới — OGS-131): khách của deal → gắn dự án mới với khách (CrmCustomerProject) trong cùng giao dịch. */
export type HandoverTarget =
  | { mode: "existing"; projectId: string }
  | { mode: "new"; spaceId: string; name: string; customerId?: string | null };

/**
 * Ghi bàn giao trong 1 transaction (người gọi ĐÃ kiểm quyền sửa deal + xem dự án / tạo dự án ở space đích, deal đang Won):
 * khoá dòng deal (FOR UPDATE) → deal đã có dự án thì báo "Deal đã bàn giao cho dự án X" (2 người gửi cùng lúc: người sau chờ
 * khoá rồi nhận câu này); tạo dự án mới (kiểm trùng tên lần nữa dưới khoá theo space, kèm nhóm chat như createProject) hoặc
 * dùng dự án có sẵn; chép NMV / ngân sách / kỳ đo (trường deal có giá trị) sang dự án; lưu dự án vào deal với điều kiện
 * handoverProjectId đang trống. Dự án đã nhận bàn giao từ deal khác → unique chặn (PROJECT_TAKEN).
 */
export async function runHandover(
  dealId: string,
  me: string,
  values: HandoverValues,
  target: HandoverTarget,
): Promise<{ id: string; name: string; spaceId: string }> {
  const patch = handoverProjectPatch(values);
  const projectData = {
    ...(patch.nmvTarget !== undefined ? { nmvTarget: patch.nmvTarget } : {}),
    ...(patch.approvedBudget !== undefined ? { approvedBudget: patch.approvedBudget, budgetCurrency: patch.budgetCurrency } : {}),
    ...(patch.measureFrom ? { measureFrom: new Date(`${patch.measureFrom}T00:00:00Z`) } : {}),
    ...(patch.measureTo ? { measureTo: new Date(`${patch.measureTo}T00:00:00Z`) } : {}),
  };
  try {
    return await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ handoverProjectId: string | null }[]>`
        SELECT "handoverProjectId" FROM "work_item" WHERE "id" = ${dealId} FOR UPDATE`;
      if (locked[0]?.handoverProjectId) {
        const p = await tx.spaceProject.findUnique({ where: { id: locked[0].handoverProjectId }, select: { name: true } });
        throw new ActionError(HANDOVER_DONE(p?.name ?? null));
      }
      // Dịch vụ / kênh của deal (OGS-35 PRJ-01): dự án mới nhận luôn; dự án có sẵn chỉ nhận khi đang trống (không ghi đè).
      const deal = await tx.workItem.findUnique({ where: { id: dealId }, select: { serviceCategoryId: true, channel: true } });
      let project: { id: string; name: string; spaceId: string };
      if (target.mode === "existing") {
        const current = await tx.spaceProject.findUnique({ where: { id: target.projectId }, select: { serviceCategoryId: true, channel: true } });
        project = await tx.spaceProject.update({
          where: { id: target.projectId },
          data: {
            ...projectData,
            ...(current && !current.serviceCategoryId && deal?.serviceCategoryId ? { serviceCategoryId: deal.serviceCategoryId } : {}),
            ...(current && !current.channel && deal?.channel ? { channel: deal.channel } : {}),
          },
          select: { id: true, name: true, spaceId: true },
        });
      } else {
        await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`project-name:${target.spaceId}`}))`;
        const names = await tx.spaceProject.findMany({ where: { spaceId: target.spaceId }, select: { id: true, name: true } });
        const same = findSameNameProject(target.name, names);
        if (same) throw new ActionError(`Space đích đã có dự án “${same.name}” — chọn “Chọn dự án có sẵn” để dùng dự án đó`);
        project = await tx.spaceProject.create({
          data: {
            spaceId: target.spaceId,
            name: target.name,
            // Mã PRJ### (OGS-35) — cùng bộ đếm với "Tạo dự án".
            projectCode: await nextProjectCode(tx, target.spaceId),
            createdById: me,
            visibility: "PUBLIC",
            serviceCategoryId: deal?.serviceCategoryId ?? null,
            channel: deal?.channel ?? null,
            ...projectData,
            members: { createMany: { data: [{ userId: me }] } },
          },
          select: { id: true, name: true, spaceId: true },
        });
        // OGS-131: dự án khách tạo trong Clients gắn luôn khách của deal (tab "Dự án & Việc" của hồ sơ khách thấy ngay).
        if (target.customerId) {
          await tx.crmCustomerProject.create({ data: { customerId: target.customerId, projectId: project.id, createdById: me } });
        }
        // Như createProject: mỗi dự án có 1 nhóm chat riêng (EXC-1561).
        await tx.chatChannel.create({
          data: {
            name: projectChatName(target.name),
            type: "PRIVATE",
            kind: "project",
            createdById: me,
            projectId: project.id,
            members: { createMany: { data: projectChatMemberIds(me).map((userId) => ({ userId })) } },
          },
          select: { id: true },
        });
      }
      const claimed = await tx.workItem.updateMany({
        where: { id: dealId, handoverProjectId: null },
        data: { handoverProjectId: project.id, handoverAt: new Date() },
      });
      if (claimed.count !== 1) throw new ActionError(HANDOVER_DONE(null));
      return project;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(PROJECT_TAKEN);
    throw err;
  }
}
