"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { securityLevelWhere } from "@/lib/permissions";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { dealAgeDays, sortDealStages, type DealChannel, type DealStatus } from "@/lib/crm/deal-model";
import { readableProjectIds } from "@/lib/projects/project-access";
import { customerCan } from "@/lib/crm/customer-permissions";
import { catalogKey } from "@/lib/crm/customer-catalog-model";
import { servingProfileStatus } from "@/lib/crm/customer-profile-model";

// Tab Deal trong hồ sơ khách (OGS-60 · CRM-04): đọc deal của khách (bảng + kanban).
// Thêm / sửa / đổi stage deal đi qua createWorkItem / updateWorkItem / moveWorkItemToStage (src/actions/work-items.ts) — quyền
// việc trong space CRM như cũ, luật Lost / mã DEAL / stageChangedAt nằm ở src/lib/crm/deal-server.ts.
// OGS-142: bỏ nút / hộp "Bàn giao dự án" — deal vào nhóm Thắng lần đầu tự tạo dự án PRJ (deal-server.ts planWonDealProject /
// runWonDealProject, mọi đường đổi stage). File này chỉ còn đọc kết quả sau khi Thắng (getDealWonResult).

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
  /** Dự án của deal (tự tạo khi Thắng / bàn giao cũ) — tên, mã ẩn khi người xem không xem được dự án. */
  handover: { projectId: string; code: string | null; name: string | null; spaceId: string; at: string | null } | null;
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
  /** Người phụ trách khách — PIC mặc định của dự án tự tạo khi deal Thắng (OGS-142). */
  customerOwnerId: string | null;
  dealTypeId: string | null;
  canCreate: boolean;
}

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Deal của khách mà người xem thấy (security level) + danh mục cho form. Tối đa 500 deal, mới nhất trước. */
export async function getCustomerDealTab(spaceId: string, customerId: string): Promise<DealTabData> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({ where: { id, spaceId: access.spaceId }, select: { code: true, ownerId: true } });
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
        handoverProject: { select: { name: true, spaceId: true, projectCode: true } },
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
            code: visibleProjects.has(d.handoverProjectId) ? d.handoverProject.projectCode : null,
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
    customerOwnerId: customer.ownerId,
    dealTypeId: dealType?.id ?? null,
    canCreate: access.hasSpace("issue.create"),
  };
}

// ========== Sau khi deal Thắng (OGS-142) ==========

export interface DealWonResult {
  /** Dự án của deal (tự tạo khi vào Thắng) — null = chưa có / người xem không xem được. `justCreated` = vừa tạo (≤ 2 phút). */
  project: { id: string; code: string | null; name: string; spaceId: string; justCreated: boolean } | null;
  /**
   * Hộp hỏi "Chuyển khách sang trạng thái đang phục vụ?" — null khi deal không gắn khách, khách đã ở trạng thái đó, danh mục không có
   * trạng thái "Active" hoặc người xem không sửa được khách. Đồng ý → updateCustomer(profileStatusId) (kiểm điều kiện Active như cũ).
   */
  customerPrompt: { customerId: string; customerName: string; statusId: string; statusName: string } | null;
}

const JUST_CREATED_MS = 2 * 60 * 1000;

/** Gọi ngay sau khi deal vào nhóm Thắng: dự án vừa tạo (để báo "Đã tạo dự án PRJ…") + có hỏi đổi trạng thái khách không. */
export async function getDealWonResult(dealId: string): Promise<DealWonResult> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, dealId, "read");
  const deal = await db.workItem.findUnique({
    where: { id: target.id },
    select: {
      handoverProjectId: true,
      handoverAt: true,
      handoverProject: { select: { id: true, name: true, projectCode: true, spaceId: true } },
      customer: { select: { id: true, name: true, spaceId: true, ownerId: true, profileStatus: { select: { name: true } } } },
    },
  });
  if (!deal) throw new ActionError("Deal không tồn tại");
  const visible = deal.handoverProjectId ? await readableProjectIds(session, [deal.handoverProjectId]) : new Set<string>();
  const p = deal.handoverProject;
  const justCreated = !!deal.handoverAt && Date.now() - deal.handoverAt.getTime() <= JUST_CREATED_MS;
  const project = p && visible.has(p.id) ? { id: p.id, code: p.projectCode, name: p.name, spaceId: p.spaceId, justCreated } : null;
  const c = deal.customer;
  if (!c) return { project, customerPrompt: null };
  const access = await requireSales(c.spaceId).catch(() => null);
  if (!access || !customerCan(access.hasSpace, access.userId, c.ownerId).edit) return { project, customerPrompt: null };
  const statuses = await db.crmProfileStatus.findMany({ where: { spaceId: c.spaceId, active: true }, select: { id: true, name: true } });
  const serving = servingProfileStatus(statuses);
  if (!serving || (c.profileStatus && catalogKey(c.profileStatus.name) === catalogKey(serving.name))) return { project, customerPrompt: null };
  return { project, customerPrompt: { customerId: c.id, customerName: c.name, statusId: serving.id, statusName: serving.name } };
}
