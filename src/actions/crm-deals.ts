"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, getSpaceAccess } from "@/lib/authz";
import { securityLevelWhere } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import {
  dealAgeDays,
  findSameNameProject,
  handoverProjectName,
  sortDealStages,
  type DealChannel,
  type DealStatus,
  type HandoverValues,
} from "@/lib/crm/deal-model";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { HANDOVER_DONE, runHandover } from "@/lib/crm/deal-server";

// Tab Deal trong hồ sơ khách (OGS-60 · CRM-04): đọc deal của khách (bảng + kanban) và bàn giao deal Won sang dự án.
// Thêm / sửa / đổi stage deal đi qua createWorkItem / updateWorkItem / moveWorkItemToStage (src/actions/work-items.ts) — quyền
// việc trong space CRM như cũ, luật Lost / mã DEAL / stageChangedAt nằm ở src/lib/crm/deal-server.ts.
// Bàn giao: người sửa được deal; chọn dự án có sẵn = xem được dự án đó; tạo mới = có quyền tạo dự án ở space đích. Chỉ 1 lần /
// deal (khoá dòng deal + điều kiện handoverProjectId đang trống + unique) — người sau nhận "Deal đã bàn giao cho dự án X".

export interface DealPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface DealTabRow {
  id: string;
  /** Mã DEAL001 (null = deal cũ chưa chạy file SQL). */
  code: string | null;
  /** Mã việc "CRM-12". */
  key: string | null;
  title: string;
  serviceCategory: { id: string; name: string } | null;
  channel: DealChannel | null;
  leadSourceId: string | null;
  stage: { id: string; name: string; color: string } | null;
  status: DealStatus;
  /** Giá trị dự kiến — KHÔNG phải doanh thu. */
  value: number | null;
  currency: string;
  owner: DealPerson | null;
  expectedCloseDate: string | null;
  followUpDate: string | null;
  nextAction: string | null;
  quoteUrl: string | null;
  quoteVersion: string | null;
  lossReason: string | null;
  nmvTarget: number | null;
  approvedBudget: number | null;
  measureFrom: string | null;
  measureTo: string | null;
  createdAt: string;
  stageChangedAt: string | null;
  ageDays: number;
  /** Dự án đã bàn giao (tên ẩn khi người xem không xem được dự án). */
  handover: { projectId: string; name: string | null; spaceId: string; at: string | null } | null;
  /** Người xem sửa / kéo được deal này (server kiểm lại). */
  canEdit: boolean;
}

export interface DealTabData {
  deals: DealTabRow[];
  /** Pipeline Stage theo thứ tự cột kanban + Deal Status của từng stage. */
  stages: { id: string; name: string; color: string; status: DealStatus }[];
  serviceCategories: { id: string; name: string; active: boolean }[];
  leadSources: { id: string; name: string; active: boolean }[];
  /** Mã khách (Customer_ID) — chỉ đọc trong form. */
  customerCode: string | null;
  dealTypeId: string | null;
  canCreate: boolean;
}

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Deal của khách mà người xem thấy (security level) + danh mục cho form. Tối đa 500 deal, mới nhất trước. */
export async function getCustomerDealTab(spaceId: string, customerId: string): Promise<DealTabData> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({ where: { id, spaceId: access.spaceId }, select: { code: true } });
  if (!customer) throw new ActionError("Khách hàng không thuộc space này");
  const session = await requireAuth();
  const [rows, stages, categories, sources, dealType] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [{ spaceId: access.spaceId, customerId: id, workItemType: { name: "Deal" } }, securityLevelWhere(access.userId)] },
      select: {
        id: true, title: true, taskNumber: true, dealCode: true, status: true, dealValue: true, currency: true, createdAt: true,
        channel: true, leadSourceId: true, expectedCloseDate: true, followUpDate: true, nextAction: true, quoteUrl: true, quoteVersion: true,
        lossReason: true, nmvTarget: true, approvedBudget: true, measureFrom: true, measureTo: true, stageChangedAt: true,
        wonAt: true, lostAt: true, handoverProjectId: true, handoverAt: true, reporterId: true, assigneeId: true, ownerId: true,
        handoverProject: { select: { name: true, spaceId: true } },
        serviceCategory: { select: { id: true, name: true } },
        stage: { select: { id: true, name: true, color: true, phase: true } },
        owner: { select: { id: true, name: true, avatarUrl: true } },
        assignee: { select: { id: true, name: true, avatarUrl: true } },
        space: { select: { key: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    db.crmPipelineStage.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true, color: true, phase: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
    db.crmServiceCategory.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.crmLeadSource.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.workItemType.findFirst({ where: { spaceId: access.spaceId, name: "Deal" }, select: { id: true } }),
  ]);
  const visibleProjects = await readableProjectIds(session, rows.map((r) => r.handoverProjectId));
  const now = new Date();
  const deals: DealTabRow[] = rows.map((d) => {
    const status = dealOutcome(d.status, d.stage?.name, d.stage?.phase);
    return {
      id: d.id,
      code: d.dealCode,
      key: d.taskNumber && d.space ? `${d.space.key}-${d.taskNumber}` : null,
      title: d.title,
      serviceCategory: d.serviceCategory,
      channel: d.channel,
      leadSourceId: d.leadSourceId,
      stage: d.stage ? { id: d.stage.id, name: d.stage.name, color: d.stage.color } : null,
      status,
      value: d.dealValue,
      currency: d.currency || "VND",
      owner: d.owner ?? d.assignee,
      expectedCloseDate: ymd(d.expectedCloseDate),
      followUpDate: ymd(d.followUpDate),
      nextAction: d.nextAction,
      quoteUrl: d.quoteUrl,
      quoteVersion: d.quoteVersion,
      lossReason: d.lossReason,
      nmvTarget: d.nmvTarget,
      approvedBudget: d.approvedBudget,
      measureFrom: ymd(d.measureFrom),
      measureTo: ymd(d.measureTo),
      createdAt: d.createdAt.toISOString(),
      stageChangedAt: d.stageChangedAt?.toISOString() ?? null,
      ageDays: dealAgeDays({ createdAt: d.createdAt, status, wonAt: d.wonAt, lostAt: d.lostAt, stageChangedAt: d.stageChangedAt }, now),
      handover: d.handoverProjectId && d.handoverProject
        ? {
            projectId: d.handoverProjectId,
            name: visibleProjects.has(d.handoverProjectId) ? d.handoverProject.name : null,
            spaceId: d.handoverProject.spaceId,
            at: d.handoverAt?.toISOString() ?? null,
          }
        : null,
      canEdit: access.canOwn("issue.edit", d.reporterId, d.assigneeId, d.ownerId),
    };
  });
  return {
    deals,
    stages: sortDealStages(stages).map((s) => ({ id: s.id, name: s.name, color: s.color, status: dealOutcome("TODO", s.name, s.phase) })),
    serviceCategories: categories,
    leadSources: sources,
    customerCode: customer.code,
    dealTypeId: dealType?.id ?? null,
    canCreate: access.hasSpace("issue.create"),
  };
}

// ========== Bàn giao dự án (bước 2) ==========

export interface HandoverProjectOption {
  id: string;
  name: string;
  /** Mã PRJ### (null = dự án cũ chưa có mã). */
  code: string | null;
  spaceId: string;
  spaceName: string;
  nmvTarget: number | null;
  approvedBudget: number | null;
  measureFrom: string | null;
  measureTo: string | null;
}

export interface HandoverOptions {
  deal: { id: string; title: string } & HandoverValues;
  /** Khách của deal (null = deal chưa gắn khách → không có dự án có sẵn để chọn). */
  customer: { id: string; name: string } | null;
  /**
   * OGS-131: space chứa dự án khách = space CRM của deal ("Clients") — null khi người dùng không tạo được dự án ở đó (ẩn "Tạo dự án mới").
   * Không bao giờ là space khác (OGS AI OS).
   */
  space: { id: string; name: string } | null;
  /** Tên gợi ý cho dự án mới: "[Khách] · [Dịch vụ]". */
  suggestedName: string;
  /** Khách đã có dự án trong Clients chưa nhận bàn giao (người dùng xem được) — không có → chỉ hiện "Tạo dự án mới". */
  hasProjects: boolean;
}

const NOT_WON = "Chỉ bàn giao được deal đang ở nhóm Won (Sign off / Active / Inactive/ Closed)";
const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc bạn không xem được";
const SEARCH_MAX = 20;

const DEAL_HANDOVER_SELECT = {
  id: true, title: true, spaceId: true, status: true, currency: true, nmvTarget: true, approvedBudget: true, measureFrom: true, measureTo: true,
  handoverProjectId: true, handoverProject: { select: { name: true } }, stage: { select: { name: true, phase: true } },
  customerId: true, customer: { select: { id: true, name: true } }, serviceCategory: { select: { name: true } },
} satisfies Prisma.WorkItemSelect;
type DealHandoverRow = Prisma.WorkItemGetPayload<{ select: typeof DEAL_HANDOVER_SELECT }>;

const handoverValues = (d: DealHandoverRow): HandoverValues => ({
  nmvTarget: d.nmvTarget,
  approvedBudget: d.approvedBudget,
  currency: d.currency || "VND",
  measureFrom: ymd(d.measureFrom),
  measureTo: ymd(d.measureTo),
});

/** Deal sửa được + đang Won + chưa bàn giao. */
async function loadHandoverDeal(dealId: unknown) {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, dealId, "edit");
  const deal = await db.workItem.findUnique({ where: { id: target.id }, select: DEAL_HANDOVER_SELECT });
  if (!deal) throw new ActionError("Deal không tồn tại");
  if (deal.handoverProjectId) {
    const visible = await readableProjectIds(session, [deal.handoverProjectId]);
    throw new ActionError(HANDOVER_DONE(visible.has(deal.handoverProjectId) ? deal.handoverProject?.name ?? null : null));
  }
  if (dealOutcome(deal.status, deal.stage?.name, deal.stage?.phase) !== "WON") throw new ActionError(NOT_WON);
  return { session, deal };
}

type Session = Awaited<ReturnType<typeof requireAuth>>;

/**
 * OGS-131: dự án nhận bàn giao = dự án khách trong space CRM của deal ("Clients"), đã gắn đúng khách của deal, chưa nhận bàn giao.
 * Deal chưa gắn khách → không dự án nào. Không bao giờ là dự án ở space khác (OGS AI OS).
 */
function handoverProjectWhere(deal: DealHandoverRow): Prisma.SpaceProjectWhereInput {
  if (!deal.spaceId || !deal.customerId) return { id: { in: [] } };
  return { spaceId: deal.spaceId, crmCustomerLinks: { some: { customerId: deal.customerId } }, handoverDeal: { is: null } };
}

/** Space CRM của deal nếu người dùng tạo được dự án ở đó (space có mục Dự án + quyền tạo); không → null. */
async function handoverSpace(session: Session, deal: DealHandoverRow): Promise<{ id: string; name: string } | null> {
  if (!deal.spaceId) return null;
  const access = await getSpaceAccess(session, deal.spaceId).catch(() => null);
  if (!access || !hasProjectsSpaceType(access.spaceType) || !access.canCreate) return null;
  return db.space.findUnique({ where: { id: access.spaceId }, select: { id: true, name: true } });
}

/** Mở hộp thoại bàn giao: số liệu deal sẽ chép, khách của deal, space Clients (tạo dự án mới), tên gợi ý, khách đã có dự án chưa. */
export async function getHandoverOptions(dealId: string): Promise<HandoverOptions> {
  const { session, deal } = await loadHandoverDeal(dealId);
  const [space, projectCount] = await Promise.all([
    handoverSpace(session, deal),
    db.spaceProject.count({ where: { AND: [await readableProjectWhere(session), handoverProjectWhere(deal)] } }),
  ]);
  const customer = deal.customer ? { id: deal.customer.id, name: deal.customer.name } : null;
  return {
    deal: { id: deal.id, title: deal.title, ...handoverValues(deal) },
    customer,
    space,
    suggestedName: handoverProjectName(customer?.name, deal.serviceCategory?.name, deal.title).slice(0, 160),
    hasProjects: projectCount > 0,
  };
}

const searchSchema = z.string().max(160).optional();

/**
 * Ô "Chọn dự án có sẵn" (OGS-131): dự án khách trong space Clients của deal, đã gắn khách của deal, người dùng xem được, chưa nhận bàn
 * giao — tìm theo tên hoặc mã PRJ.
 */
export async function searchHandoverProjects(dealId: string, query?: string): Promise<HandoverProjectOption[]> {
  const { session, deal } = await loadHandoverDeal(dealId);
  const q = parseInput(searchSchema, query)?.trim() ?? "";
  const rows = await db.spaceProject.findMany({
    where: {
      AND: [
        await readableProjectWhere(session),
        handoverProjectWhere(deal),
        q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { projectCode: { contains: q, mode: "insensitive" } }] } : {},
      ],
    },
    select: {
      id: true, name: true, projectCode: true, spaceId: true, space: { select: { name: true } },
      nmvTarget: true, approvedBudget: true, measureFrom: true, measureTo: true,
    },
    orderBy: { updatedAt: "desc" },
    take: SEARCH_MAX,
  });
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    code: p.projectCode,
    spaceId: p.spaceId,
    spaceName: p.space.name,
    nmvTarget: p.nmvTarget,
    approvedBudget: p.approvedBudget,
    measureFrom: ymd(p.measureFrom),
    measureTo: ymd(p.measureTo),
  }));
}

const handoverSchema = z.discriminatedUnion("mode", [
  z.strictObject({ dealId: z.string().min(1).max(40), mode: z.literal("existing"), projectId: z.string().min(1).max(40) }),
  z.strictObject({
    dealId: z.string().min(1).max(40),
    mode: z.literal("new"),
    /** Bỏ qua (OGS-131): dự án mới luôn tạo ở space CRM của deal ("Clients"). Giữ để lời gọi cũ không lỗi. */
    spaceId: z.string().max(40).optional(),
    name: z.string().trim().min(1, "Nhập tên dự án").max(160, "Tên dự án tối đa 160 ký tự"),
  }),
]);

export type HandoverInput = z.input<typeof handoverSchema>;

export type HandoverResult =
  | { status: "done"; project: { id: string; name: string; spaceId: string } }
  /** Tạo mới trùng tên dự án có sẵn trong space đích — không tạo; gợi ý chọn dự án đó (null = có nhưng người dùng không xem được). */
  | { status: "duplicate"; project: HandoverProjectOption | null; name: string };

/**
 * Bàn giao deal Won sang dự án (chỉ 1 lần): chọn dự án có sẵn (dự án Clients của khách deal — OGS-131) hoặc tạo dự án mới trong space
 * CRM của deal, gắn khách của deal, mã PRJ kế tiếp (kiểm trùng tên trong space đích), chép NMV
 * target / ngân sách / kỳ đo của deal sang dự án (ghi đè trường deal có giá trị), lưu dự án vào deal. Hai người gửi cùng lúc:
 * khoá dòng deal trong transaction — người sau nhận "Deal đã bàn giao cho dự án X".
 */
export async function handoverDeal(input: HandoverInput): Promise<HandoverResult> {
  const data = parseInput(handoverSchema, input);
  const { session, deal } = await loadHandoverDeal(data.dealId);
  const me = session.user.id;
  let targetSpaceId: string | null = null;
  if (data.mode === "existing") {
    const project = await db.spaceProject.findFirst({
      where: { AND: [await readableProjectWhere(session), handoverProjectWhere(deal), { id: data.projectId }] },
      select: { id: true },
    });
    if (!project) throw new ActionError(PROJECT_NOT_FOUND);
  } else {
    const access = deal.spaceId ? await getSpaceAccess(session, deal.spaceId).catch(() => null) : null;
    if (!access || !hasProjectsSpaceType(access.spaceType)) throw new ActionError("Space này không có mục Dự án");
    if (!access.canCreate) throw new ActionError("Bạn không có quyền tạo dự án trong space này");
    targetSpaceId = access.spaceId;
    const existing = await db.spaceProject.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true } });
    const same = findSameNameProject(data.name, existing);
    if (same) {
      const visible = (await readableProjectIds(session, [same.id])).has(same.id);
      const option = visible
        ? (await searchHandoverProjects(deal.id, same.name)).find((p) => p.id === same.id) ?? null
        : null;
      return { status: "duplicate", project: option, name: visible ? same.name : data.name };
    }
  }

  const result = await runHandover(
    deal.id,
    me,
    handoverValues(deal),
    data.mode === "existing" || !targetSpaceId
      ? { mode: "existing", projectId: data.mode === "existing" ? data.projectId : "" }
      : { mode: "new", spaceId: targetSpaceId, name: data.name, customerId: deal.customerId },
  );

  await db.taskActivity
    .create({ data: { workItemId: deal.id, userId: me, field: "handoverProjectId", oldValue: null, newValue: result.name.slice(0, 500) } })
    .catch(() => {});
  if (deal.spaceId) revalidatePath(`/spaces/${deal.spaceId}`, "layout");
  revalidatePath(`/spaces/${result.spaceId}/projects`, "layout");
  if (data.mode === "new") revalidatePath("/chat", "layout");
  return { status: "done", project: result };
}
