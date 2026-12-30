import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import {
  DEAL_CODE_KEY,
  formatDealCode,
  isWonTransition,
  lossReasonError,
  measureRangeError,
  wonProjectOwnerId,
  type DealStatus,
} from "@/lib/crm/deal-model";
import { createCustomerProject } from "@/lib/crm/customer-project-server";
import { getSpaceAccess, type AuthzSession } from "@/lib/authz";
import { getSpaceMemberRole } from "@/lib/permissions";
import { assertSpaceMemberUser } from "@/lib/work-item-access";
import { getAgentUserIds } from "@/lib/system-users-server";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { vnDateOnly } from "@/lib/vn-time";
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

// ---------- Deal Thắng tự tạo dự án (OGS-142 — thay nút "Bàn giao dự án" của OGS-60 bước 2) ----------

export const WON_PROJECT_DENIED = "Bạn không có quyền tạo dự án trong không gian này — deal chưa chuyển sang Thắng";

/** PIC dự án + Ngày bắt đầu nhập ở form / hộp chuyển Thắng (undefined = không gửi → người phụ trách khách / hôm nay). */
export interface WonProjectInput {
  ownerId?: string | null;
  startDate?: Date | null;
}

/** Đã kiểm xong (ngoài transaction) — runWonDealProject ghi trong transaction đổi stage. */
export interface WonProjectPlan {
  dealId: string;
  spaceId: string;
  me: string;
  ownerId: string | null;
  startDate: Date;
}

/**
 * Lần đổi stage này có làm deal vào nhóm Thắng lần đầu không (trước đó Đang mở / Thua, chưa có dự án) → kế hoạch tạo dự án; không →
 * null. Kiểm (chỉ đọc): người đổi tạo được việc ở space của deal (space CRM có mục Dự án); PIC gửi kèm phải là thành viên space,
 * không gửi → người phụ trách khách (còn là thành viên) → trống; Ngày bắt đầu không gửi → hôm nay (giờ VN).
 * `prevStageId` / `nextStageId` = stage trước / sau khi lưu. Deal đã Thắng từ trước (dữ liệu cũ) → không tạo bù.
 */
export async function planWonDealProject(
  session: AuthzSession,
  args: { dealId: string; spaceId: string | null; typeId: string | null; prevStageId: string | null; nextStageId: string | null; input?: WonProjectInput },
): Promise<WonProjectPlan | null> {
  if (!args.spaceId || args.prevStageId === args.nextStageId) return null;
  if (!(await isDealType(db, args.typeId))) return null;
  const [before, after] = await Promise.all([stageStatus(db, args.prevStageId), stageStatus(db, args.nextStageId)]);
  if (!isWonTransition(before, after)) return null;
  const deal = await db.workItem.findUnique({
    where: { id: args.dealId },
    select: { handoverProjectId: true, customer: { select: { ownerId: true } } },
  });
  if (!deal || deal.handoverProjectId) return null;
  const access = await getSpaceAccess(session, args.spaceId).catch(() => null);
  if (!access || !hasProjectsSpaceType(access.spaceType) || !access.canCreate) throw new ActionError(WON_PROJECT_DENIED);
  const chosen = args.input?.ownerId;
  if (chosen) {
    await assertSpaceMemberUser(args.spaceId, chosen, "Người phụ trách");
    if ((await getAgentUserIds()).has(chosen)) throw new ActionError("Người phụ trách phải là người thật — không chọn bot / agent");
  }
  const customerOwnerId = deal.customer?.ownerId ?? null;
  const ownerIsMember = customerOwnerId ? !!(await getSpaceMemberRole(args.spaceId, customerOwnerId)) : false;
  return {
    dealId: args.dealId,
    spaceId: args.spaceId,
    me: session.user.id,
    ownerId: wonProjectOwnerId(chosen, customerOwnerId, ownerIsMember),
    startDate: args.input?.startDate ?? vnDateOnly(),
  };
}

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Ghi trong CÙNG transaction với câu đổi stage (lỗi → deal không lưu Thắng): khoá dòng deal (FOR UPDATE) → deal đã có dự án thì thôi
 * (2 người chuyển Thắng cùng lúc: người sau chờ khoá rồi thấy dự án của người trước — chỉ 1 dự án); tạo dự án trong space CRM của
 * deal (createCustomerProject: KHÔNG cấp mã PRJ — OGS-368 mã PRJ chỉ cấp theo báo giá CEO duyệt + email khách đồng ý; gắn khách của deal, chép dịch vụ / kênh / NMV / ngân sách / kỳ đo, tên = tên deal);
 * lưu dự án vào deal (handoverProjectId — 1 deal tối đa 1 dự án, unique). Trả dự án vừa tạo (null = không tạo).
 */
export async function runWonDealProject(tx: Prisma.TransactionClient, plan: WonProjectPlan): Promise<{ id: string; name: string; projectCode: string | null } | null> {
  const locked = await tx.$queryRaw<{ handoverProjectId: string | null }[]>`
    SELECT "handoverProjectId" FROM "work_item" WHERE "id" = ${plan.dealId} FOR UPDATE`;
  if (!locked[0] || locked[0].handoverProjectId) return null;
  const deal = await tx.workItem.findUnique({
    where: { id: plan.dealId },
    select: {
      title: true, customerId: true, serviceCategoryId: true, channel: true, currency: true,
      nmvTarget: true, approvedBudget: true, measureFrom: true, measureTo: true,
    },
  });
  if (!deal) return null;
  const project = await createCustomerProject(tx, {
    spaceId: plan.spaceId,
    name: deal.title.trim().slice(0, 160) || "Dự án",
    createdById: plan.me,
    ownerId: plan.ownerId,
    startDate: plan.startDate,
    customerId: deal.customerId,
    serviceCategoryId: deal.serviceCategoryId,
    channel: deal.channel,
    issueCode: false,
    dealValues: {
      nmvTarget: deal.nmvTarget,
      approvedBudget: deal.approvedBudget,
      currency: deal.currency || "VND",
      measureFrom: ymd(deal.measureFrom),
      measureTo: ymd(deal.measureTo),
    },
  });
  const claimed = await tx.workItem.updateMany({
    where: { id: plan.dealId, handoverProjectId: null },
    data: { handoverProjectId: project.id, handoverAt: new Date() },
  });
  if (claimed.count !== 1) throw new ActionError("Deal đã có dự án — tải lại trang");
  await tx.taskActivity.create({
    data: { workItemId: plan.dealId, userId: plan.me, field: "handoverProjectId", oldValue: null, newValue: `${project.projectCode ?? ""} ${project.name}`.trim().slice(0, 500) },
  });
  return { id: project.id, name: project.name, projectCode: project.projectCode };
}
