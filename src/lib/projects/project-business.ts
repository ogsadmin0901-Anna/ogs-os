import "server-only";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { listReadableSpaceIds, type AuthzSession } from "@/lib/authz";
import { dateOnlyPatch, isDateOrderValid } from "@/lib/date-only";
import { isTaskOverdue, nextMilestone, nextTask, projectNextAction, type NextTaskCandidate } from "@/lib/projects/project-code-model";
import type { Ymd } from "@/lib/calendar-time";
import type {
  ProjectBusinessInfo,
  ProjectCustomerRef,
  ProjectMilestoneRef,
  ProjectNextAction,
  ProjectServiceCategoryRef,
} from "@/lib/projects/types";

// Thông tin kinh doanh của dự án (OGS-35 PRJ-01): nội bộ, dịch vụ / kênh, mục tiêu / KPI, NMV target / ngân sách / kỳ đo (nhập
// trực tiếp khi KHÔNG có deal nguồn — có deal thì lấy từ deal lúc bàn giao, không sửa ở dự án), khách chính, mốc tiếp theo, số việc
// quá hạn. Server-only — dùng ở src/actions/projects.ts.

const NUMBER_MAX = 1e13;
const ymdOf = (date: Date | null): Ymd | null => (date ? date.toISOString().slice(0, 10) : null);
const KPI_MAX = 5000;
const NOT_ACTIVE_SERVICE = "Dịch vụ không tồn tại hoặc đã ngừng dùng — chọn lại";
const FROM_DEAL = "Dự án có deal nguồn: NMV target / ngân sách / kỳ đo lấy từ deal — sửa ở deal trước khi bàn giao";
const MEASURE_ORDER = "Kỳ đo: ngày kết thúc phải từ ngày bắt đầu trở đi";

const money = z.number().finite().min(0, "Số tiền không được âm").max(NUMBER_MAX, "Số quá lớn").nullish();

/** Trường thêm vào schema Tạo / Sửa dự án (thiếu = giữ nguyên). */
export const projectBusinessShape = {
  isInternal: z.boolean().optional(),
  serviceCategoryId: z.string().trim().min(1).max(40).nullish(),
  channel: z.enum(["DIRECT", "PMAX"]).nullish(),
  goalKpi: z.string().max(KPI_MAX, `Mục tiêu / KPI tối đa ${KPI_MAX} ký tự`).nullish(),
  nmvTarget: money,
  approvedBudget: money,
  budgetCurrency: z.string().trim().max(10).nullish(),
  measureFrom: dateOnlyPatch,
  measureTo: dateOnlyPatch,
};

type BusinessInput = {
  isInternal?: boolean;
  serviceCategoryId?: string | null;
  channel?: "DIRECT" | "PMAX" | null;
  goalKpi?: string | null;
  nmvTarget?: number | null;
  approvedBudget?: number | null;
  budgetCurrency?: string | null;
  measureFrom?: Date | null;
  measureTo?: Date | null;
};

type BusinessCurrent = {
  serviceCategoryId: string | null;
  measureFrom: Date | null;
  measureTo: Date | null;
  /** Dự án đã nhận bàn giao từ deal. */
  hasSourceDeal: boolean;
};

/**
 * Input đã qua zod → data Prisma. `current` = null khi tạo mới. Dịch vụ mới chọn phải đang dùng (giữ nguyên dịch vụ cũ đã ngừng vẫn
 * được). Có deal nguồn → không nhận NMV / ngân sách / kỳ đo (báo lỗi, không lặng lẽ bỏ).
 */
export async function projectBusinessData(input: BusinessInput, current: BusinessCurrent | null): Promise<Prisma.SpaceProjectUncheckedUpdateInput> {
  const dealFields = [input.nmvTarget, input.approvedBudget, input.budgetCurrency, input.measureFrom, input.measureTo];
  if (current?.hasSourceDeal && dealFields.some((v) => v !== undefined)) throw new ActionError(FROM_DEAL);
  const from = input.measureFrom === undefined ? (current?.measureFrom ?? null) : input.measureFrom;
  const to = input.measureTo === undefined ? (current?.measureTo ?? null) : input.measureTo;
  if (!isDateOrderValid(from, to)) throw new ActionError(MEASURE_ORDER);
  if (input.serviceCategoryId && input.serviceCategoryId !== current?.serviceCategoryId) {
    const found = await db.crmServiceCategory.findFirst({ where: { id: input.serviceCategoryId, active: true }, select: { id: true } });
    if (!found) throw new ActionError(NOT_ACTIVE_SERVICE);
  }
  const budget = input.approvedBudget;
  return {
    isInternal: input.isInternal,
    serviceCategoryId: input.serviceCategoryId,
    channel: input.channel,
    goalKpi: input.goalKpi === undefined ? undefined : input.goalKpi?.trim() || null,
    nmvTarget: input.nmvTarget,
    approvedBudget: budget,
    // Ngân sách kèm tiền tệ (mặc định VND như bàn giao deal); xoá ngân sách → xoá tiền tệ.
    budgetCurrency: budget === undefined ? (input.budgetCurrency === undefined ? undefined : input.budgetCurrency || null) : budget === null ? null : input.budgetCurrency || "VND",
    measureFrom: input.measureFrom,
    measureTo: input.measureTo,
  };
}

/** Dịch vụ chọn được: danh mục đang dùng của các space CRM người xem thấy (thường 1 space CRM). */
export async function serviceCategoryOptions(session: AuthzSession): Promise<ProjectServiceCategoryRef[]> {
  const readable = await listReadableSpaceIds(session);
  return db.crmServiceCategory.findMany({
    where: { active: true, space: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
}

/** Select dùng chung cho danh sách / trang dự án. */
export const PROJECT_BUSINESS_SELECT = {
  projectCode: true,
  isInternal: true,
  // Khách chính = khách gắn sớm nhất (OGS-61); đếm để hiện "+N".
  crmCustomerLinks: {
    select: { customer: { select: { id: true, name: true, code: true, spaceId: true } } },
    orderBy: [{ createdAt: "asc" }, { customerId: "asc" }],
    take: 1,
  },
  _count: { select: { crmCustomerLinks: true } },
} satisfies Prisma.SpaceProjectSelect;

export function customerRefOf(row: {
  crmCustomerLinks: { customer: { id: string; name: string; code: string | null; spaceId: string } }[];
  _count: { crmCustomerLinks: number };
}): ProjectCustomerRef | null {
  const first = row.crmCustomerLinks[0]?.customer;
  return first ? { ...first, more: Math.max(0, row._count.crmCustomerLinks - 1) } : null;
}

/**
 * Số việc quá hạn (chưa đóng, hạn đã qua — GMT+7) theo Epic, mốc tiếp theo và việc cần làm tiếp theo (OGS-274) theo dự án.
 * `epicIdsByProject` chỉ gồm epic người xem thấy; `taskWhere` = điều kiện việc người xem thấy (như đếm tiến độ) — việc Riêng tư người
 * xem không thấy không vào được việc tiếp theo nên không lộ tên. 1 truy vấn việc + 1 truy vấn Epic cho cả danh sách.
 */
export async function projectDeadlineFacts(
  epicIdsByProject: ReadonlyMap<string, readonly string[]>,
  taskWhere: Prisma.WorkItemWhereInput,
  now: Date = new Date(),
): Promise<{ overdue: Map<string, number>; milestones: Map<string, ProjectMilestoneRef>; nextActions: Map<string, ProjectNextAction> }> {
  const allEpicIds = [...new Set([...epicIdsByProject.values()].flat())];
  const overdue = new Map<string, number>();
  const milestones = new Map<string, ProjectMilestoneRef>();
  const nextActions = new Map<string, ProjectNextAction>();
  if (allEpicIds.length === 0) return { overdue, milestones, nextActions };
  const [tasks, epics] = await Promise.all([
    // Chỉ việc chưa đóng có hạn — ít hơn nhiều so với mọi việc.
    db.workItem.findMany({
      where: {
        AND: [
          taskWhere,
          { parentId: { in: allEpicIds }, status: { notIn: ["DONE", "CANCELLED"] } },
          { OR: [{ deadlineAt: { not: null } }, { deadline: { not: null } }] },
        ],
      },
      select: { id: true, title: true, parentId: true, status: true, deadline: true, deadlineAt: true },
    }),
    db.workItem.findMany({
      where: { id: { in: allEpicIds }, deliveryDate: { not: null } },
      select: { id: true, title: true, status: true, deliveryDate: true },
    }),
  ]);
  const overdueByEpic = new Map<string, number>();
  const tasksByEpic = new Map<string, NextTaskCandidate[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    if (isTaskOverdue(t, now)) overdueByEpic.set(t.parentId, (overdueByEpic.get(t.parentId) ?? 0) + 1);
    tasksByEpic.set(t.parentId, [...(tasksByEpic.get(t.parentId) ?? []), t]);
  }
  const epicById = new Map(epics.map((e) => [e.id, { id: e.id, title: e.title, status: e.status, deliveryDate: ymdOf(e.deliveryDate) }]));
  for (const [projectId, ids] of epicIdsByProject) {
    overdue.set(projectId, ids.reduce((sum, id) => sum + (overdueByEpic.get(id) ?? 0), 0));
    const next = nextMilestone(ids.flatMap((id) => epicById.get(id) ?? []));
    const milestone = next?.deliveryDate ? { epicId: next.id, title: next.title, date: next.deliveryDate } : null;
    if (milestone) milestones.set(projectId, milestone);
    const action = projectNextAction(nextTask(ids.flatMap((id) => tasksByEpic.get(id) ?? [])), milestone, now);
    if (action) nextActions.set(projectId, action);
  }
  return { overdue, milestones, nextActions };
}

/** Thông tin kinh doanh cho Tổng quan dự án. */
export async function loadProjectBusiness(projectId: string): Promise<ProjectBusinessInfo> {
  const row = await db.spaceProject.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      serviceCategory: { select: { id: true, name: true } },
      channel: true,
      goalKpi: true,
      nmvTarget: true,
      approvedBudget: true,
      budgetCurrency: true,
      measureFrom: true,
      measureTo: true,
      handoverDeal: { select: { id: true, dealCode: true, title: true, spaceId: true } },
    },
  });
  const deal = row.handoverDeal;
  return {
    sourceDeal: deal && deal.spaceId ? { id: deal.id, code: deal.dealCode, title: deal.title, spaceId: deal.spaceId } : null,
    serviceCategory: row.serviceCategory,
    channel: row.channel,
    goalKpi: row.goalKpi,
    nmvTarget: row.nmvTarget,
    approvedBudget: row.approvedBudget,
    budgetCurrency: row.budgetCurrency,
    measureFrom: ymdOf(row.measureFrom),
    measureTo: ymdOf(row.measureTo),
  };
}
