import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { db } from "@/lib/db";
import { isSystemAdmin } from "@/lib/permissions";
import { readableWorkItemWhere } from "@/lib/work-item-access";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { hasAnyPermission } from "@/lib/rbac/forbidden";
import { CEO_PAGE_PERMISSIONS } from "@/lib/ceo/ceo-overview-model";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { currentAiState } from "@/lib/agent/pipeline";
import { periodBounds } from "@/lib/ceo/ceo-ops-model";
import {
  CEO_TASKS_CAP,
  CEO_TASKS_INTERNAL,
  completionMark,
  currentWeekRange,
  dueInstant,
  formatDueVn,
  performanceByPerson,
  periodInstantRange,
  splitPeriodSet,
  summarizeAgentCards,
  summarizeCards,
  tableSlice,
  taskCustomerId,
  type AgentTaskFact,
  type CeoCustomerOption,
  type CeoTaskFact,
  type CeoTaskRowView,
  type CeoTasksData,
  type CeoTasksQuery,
  type CeoTasksTableView,
  type PersonPerformance,
  type StatusChange,
} from "@/lib/ceo/ceo-tasks-model";

export type { CeoCustomerOption, CeoTaskRowView, CeoTasksData, CeoTasksTableView };

// Tab "Tasks Performance" của Tổng quan CEO (OGS-191) — đọc DB rồi gọi luật thuần ceo-tasks-model.ts. Server-only, KHÔNG "use server".
// Mọi truy vấn đi qua `db` (đã có lớp lọc Riêng tư của db.ts) + readableWorkItemWhere (quyền xem việc của người gọi). Không dùng
// cached() hay client gốc không lọc, không thêm luật Riêng tư riêng (OGS-175 hoãn tới sau go live — bật lên thì số tự theo `db`).
// Người gọi (trang / action) phải qua cổng quyền trước: trang /ceo dùng requirePermissionOrForbidden(...CEO_PAGE_PERMISSIONS),
// action dùng requireCeoTasksViewer (cùng bộ quyền).

/** Lỗi thiếu quyền (đã có bản dịch trong server-error-sources.ts). */
export const CEO_DENIED = "Bạn không có quyền xem Tổng quan CEO";

/** Cổng quyền của action: chưa đăng nhập / khoá → lỗi requireAuth; thiếu cả ceo.overview lẫn ceo.view (như trang /ceo) → ActionError(CEO_DENIED). */
export async function requireCeoTasksViewer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await hasAnyPermission(session.user.id, CEO_PAGE_PERMISSIONS))) throw new ActionError(CEO_DENIED);
  return session;
}

const CUSTOMER_OPTION_CAP = 500;
const ID_CHUNK = 1000;

const dbDate = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

const NOT_DEAL_OR_EPIC: Prisma.WorkItemWhereInput = {
  OR: [{ typeId: null }, { workItemType: { name: { notIn: ["Deal", EPIC_TYPE_NAME] } } }],
};

/** Việc người xem đọc được, đã vào làm (không phải đề xuất / Đã bỏ), không phải Deal / Epic, không Huỷ. */
function baseWhere(session: AuthSession): Prisma.WorkItemWhereInput {
  return {
    AND: [
      readableWorkItemWhere(session),
      { spaceId: { not: null } },
      IN_DELIVERY,
      visibleWorkWhere(),
      NOT_DEAL_OR_EPIC,
      { status: { not: "CANCELLED" as WorkItemStatus } },
    ],
  };
}

/** Thu hẹp theo ô Khách ở DB (quyết định cuối ở model — khách gắn sớm nhất). */
function customerNarrow(customer: string): Prisma.WorkItemWhereInput {
  if (!customer) return {};
  if (customer === CEO_TASKS_INTERNAL) return { customerId: null };
  return { OR: [{ customerId: customer }, { customerId: null, crmCustomerLinks: { some: { customerId: customer } } }] };
}

const NAMED = { select: { id: true, name: true } } as const;
const PROJECT_OF = { select: { project: NAMED } } as const;
const LINKED_CUSTOMER = { select: { customer: NAMED }, orderBy: { createdAt: "asc" }, take: 1 } as const;

const PERIOD_SELECT = {
  id: true,
  title: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  updatedAt: true,
  taskCode: true,
  taskNumber: true,
  spaceId: true,
  space: { select: { key: true } },
  assigneeId: true,
  assignee: NAMED,
  reviewer: NAMED,
  customerId: true,
  customer: NAMED,
  crmCustomerLinks: LINKED_CUSTOMER,
  projectGroup: PROJECT_OF,
  parent: { select: { projectGroup: PROJECT_OF } },
  ...STAGE_SELECT,
} satisfies Prisma.WorkItemSelect;

type PeriodRow = Prisma.WorkItemGetPayload<{ select: typeof PERIOD_SELECT }>;

/** Khách người xem được chọn ở ô Khách (Admin: mọi khách; người khác: khách ở space mình là thành viên, theo bảng quyền V6.3). */
export async function loadCeoTasksCustomers(session: AuthSession): Promise<CeoCustomerOption[]> {
  const where: Prisma.CrmCustomerWhereInput = isSystemAdmin(session)
    ? {}
    : { AND: [{ space: { members: { some: { userId: session.user.id } } } }, customerViewWhere(session.user.workScope)] };
  return db.crmCustomer.findMany({ where, select: { id: true, name: true, code: true }, orderBy: { name: "asc" }, take: CUSTOMER_OPTION_CAP });
}

function chunks<T>(items: readonly T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Lịch sử đổi trạng thái của các việc (chỉ việc cần tính mốc). */
async function statusChanges(ids: readonly string[]): Promise<Map<string, StatusChange[]>> {
  const map = new Map<string, StatusChange[]>();
  for (const part of chunks(ids)) {
    const rows = await db.taskActivity.findMany({
      where: { workItemId: { in: part }, field: "status" },
      select: { workItemId: true, oldValue: true, newValue: true, createdAt: true },
    });
    for (const r of rows) {
      if (!r.newValue) continue;
      const list = map.get(r.workItemId) ?? [];
      list.push({ from: r.oldValue, to: r.newValue, at: r.createdAt });
      map.set(r.workItemId, list);
    }
  }
  return map;
}

function warnCapped(kind: string, n: number) {
  if (n > CEO_TASKS_CAP) console.warn(`[ceo-tasks] ${kind} vượt trần ${CEO_TASKS_CAP} việc — chỉ dùng ${CEO_TASKS_CAP} dòng đầu`);
}

/** OGS-331: chỉ mã TASK-#### — chưa có thì "" (giao diện hiện tên việc), không KEY-n / id. */
const codeOf = (r: PeriodRow): string => r.taskCode ?? "";
const hrefOf = (r: PeriodRow): string | null => (r.spaceId ? `/spaces/${r.spaceId}/work-items/${r.id}` : null);

function contextOf(r: PeriodRow): string | null {
  const project = r.projectGroup?.project ?? r.parent?.projectGroup?.project ?? null;
  const customer = r.customer ?? r.crmCustomerLinks[0]?.customer ?? null;
  const parts = [project?.name, customer?.name].filter((s): s is string => !!s);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function rowView(r: PeriodRow & { due: Date | null }): CeoTaskRowView {
  return {
    id: r.id,
    code: codeOf(r),
    title: r.title,
    href: hrefOf(r),
    assigneeName: r.assignee?.name ?? null,
    context: contextOf(r),
    due: r.due ? formatDueVn(r.due, !!r.deadlineAt) : "",
    status: r.status,
    reviewerName: r.reviewer?.name ?? null,
    stage: stageOfRow(r)?.key ?? null,
  };
}

function tableView(rows: readonly (PeriodRow & CeoTaskFact)[]): CeoTasksTableView {
  const slice = tableSlice(rows);
  return { rows: slice.rows.map(rowView), total: slice.total };
}

/** Việc của kỳ (có hạn trong tháng, hoặc trong năm khi xem cả năm — OGS-240) người xem đọc được, đã thu hẹp theo Khách. */
async function loadPeriodRows(session: AuthSession, query: CeoTasksQuery): Promise<PeriodRow[]> {
  const { from, to } = periodBounds(query.month);
  const range = periodInstantRange(query.month);
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        baseWhere(session),
        customerNarrow(query.customer),
        { OR: [{ deadline: { gte: dbDate(from), lte: dbDate(to) } }, { deadlineAt: { gte: range.start, lt: range.end } }] },
      ],
    },
    select: PERIOD_SELECT,
    orderBy: [{ deadline: "asc" }, { id: "asc" }],
    take: CEO_TASKS_CAP + 1,
  });
  warnCapped("việc của kỳ", rows.length);
  return rows.slice(0, CEO_TASKS_CAP);
}

const AGENT_SELECT = {
  id: true,
  status: true,
  customerId: true,
  crmCustomerLinks: { select: { customerId: true }, orderBy: { createdAt: "asc" }, take: 1 },
  ...STAGE_SELECT,
} satisfies Prisma.WorkItemSelect;

/** Việc Agent cho 4 thẻ (số hiện tại — không theo Tháng): đang mở, hoặc chuyển Hoàn thành trong tuần này. */
async function loadAgentCardFacts(session: AuthSession, customer: string, agentIds: readonly string[], now: Date): Promise<AgentTaskFact[]> {
  if (agentIds.length === 0) return [];
  const week = currentWeekRange(now);
  const doneInWeek: Prisma.WorkItemWhereInput = {
    status: "DONE" as WorkItemStatus,
    activities: { some: { field: "status", newValue: "DONE", createdAt: { gte: week.from, lt: week.to } } },
  };
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        baseWhere(session),
        customerNarrow(customer),
        { assigneeId: { in: [...agentIds] } },
        { OR: [{ status: { notIn: ["DONE", "CANCELLED"] as WorkItemStatus[] } }, doneInWeek] },
      ],
    },
    select: AGENT_SELECT,
    orderBy: { id: "asc" },
    take: CEO_TASKS_CAP + 1,
  });
  warnCapped("việc Agent", rows.length);
  const used = rows.slice(0, CEO_TASKS_CAP);
  const doneIds = used.filter((r) => r.status === "DONE").map((r) => r.id);
  const changes = doneIds.length > 0 ? await statusChanges(doneIds) : new Map<string, StatusChange[]>();
  return used.map((r) => {
    const doneAt = (changes.get(r.id) ?? [])
      .filter((c) => c.to === "DONE")
      .reduce<Date | null>((latest, c) => (!latest || c.at > latest ? c.at : latest), null);
    return {
      id: r.id,
      status: r.status,
      customerId: taskCustomerId({ customerId: r.customerId, linkedCustomerIds: r.crmCustomerLinks.map((l) => l.customerId) }),
      aiState: currentAiState(r.labels.map((l) => l.name)),
      stage: stageOfRow(r)?.key ?? null,
      doneAt,
    };
  });
}

/**
 * Toàn bộ số liệu của tab theo bộ lọc. `now` = giờ tính Trễ hạn (chưa có mốc mà hiện tại > hạn) và tuần của "Đã phát hành tuần này".
 */
export async function loadCeoTasksData(session: AuthSession, query: CeoTasksQuery, now: Date): Promise<CeoTasksData> {
  const agentIdSet = await getAgentAssigneeIds();
  const agentIds = [...agentIdSet];
  const [rows, agentFacts] = await Promise.all([loadPeriodRows(session, query), loadAgentCardFacts(session, query.customer, agentIds, now)]);
  const { people, agent } = await periodFacts(rows, query, agentIdSet);
  const names = namesOf(people);

  return {
    cards: summarizeCards(people, now),
    people: performanceByPerson(people, names, now),
    mine: tableView(people.filter((r) => r.assigneeId === session.user.id)),
    team: tableView(people),
    agent: tableView(agent),
    agentCards: summarizeAgentCards(agentFacts, query.customer, now),
  };
}

/** Gắn hạn thật, khách, mốc hoàn thành cho việc của kỳ rồi tách việc Người / Agent (splitPeriodSet). */
async function periodFacts(rows: readonly PeriodRow[], query: CeoTasksQuery, agentIdSet: ReadonlySet<string>) {
  const needMark = rows.filter((r) => r.status === "DONE" || r.status === "IN_REVIEW").map((r) => r.id);
  const changes = needMark.length > 0 ? await statusChanges(needMark) : new Map<string, StatusChange[]>();
  const facts = rows.map((r) => ({
    ...r,
    due: dueInstant(r),
    customerId: taskCustomerId({ customerId: r.customerId, linkedCustomerIds: r.crmCustomerLinks.map((l) => l.customer.id) }),
    mark: completionMark(r.status, changes.get(r.id) ?? [], r.updatedAt),
  }));
  return splitPeriodSet(facts, query, agentIdSet);
}

function namesOf(people: readonly PeriodRow[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const r of people) if (r.assignee) names.set(r.assignee.id, r.assignee.name);
  return names;
}

const OPEN_STATUSES: WorkItemStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"];

/**
 * OGS-192 (cảnh báo trễ hạn của tab AI-Powered Management): hiệu suất theo người của tháng — ĐÚNG tập việc + luật Trễ hạn của tab Tasks
 * Performance (Khách = Tất cả), kèm số việc còn mở mỗi người đang giữ (mọi hạn). Không có việc Agent. Người gọi đã qua cổng quyền CEO.
 */
export async function loadMonthPeopleLateFacts(
  session: AuthSession,
  month: CeoTasksQuery["month"],
  now: Date,
): Promise<(PersonPerformance & { openCount: number })[]> {
  const query: CeoTasksQuery = { month, customer: "" };
  const [agentIdSet, rows] = await Promise.all([getAgentAssigneeIds(), loadPeriodRows(session, query)]);
  const { people } = await periodFacts(rows, query, agentIdSet);
  const perf = performanceByPerson(people, namesOf(people), now);
  if (perf.length === 0) return [];
  const open = await db.workItem.groupBy({
    by: ["assigneeId"],
    where: { AND: [baseWhere(session), { assigneeId: { in: perf.map((p) => p.userId) } }, { status: { in: OPEN_STATUSES } }] },
    _count: { _all: true },
  });
  const openOf = new Map(open.map((o) => [o.assigneeId, o._count._all]));
  return perf.map((p) => ({ ...p, openCount: openOf.get(p.userId) ?? 0 }));
}
