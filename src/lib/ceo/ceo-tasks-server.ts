import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/work-item-access";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { currentAiState } from "@/lib/agent/pipeline";
import { periodBounds } from "@/lib/ceo/ceo-ops-model";
import { addDays, vnInstant } from "@/lib/calendar-time";
import {
  CEO_TASKS_CAP,
  CEO_DIMS,
  CEO_NONE,
  CEO_TASKS_INTERNAL,
  ceoClockOf,
  ceoPeopleFacts,
  completionMark,
  currentWeekRange,
  dueInstant,
  matchesCeoLink,
  performanceByPerson,
  periodInstantRange,
  splitPeriodSet,
  summarizeAgentCards,
  summarizeDelivery,
  taskCustomerId,
  type AgentTaskFact,
  type CeoDeliveryFact,
  type CeoDim,
  type CeoDueRange,
  type CeoLinkFilter,
  type CeoTasksData,
  type CeoTasksQuery,
  type PersonPerformance,
  type StatusChange,
} from "@/lib/ceo/ceo-tasks-model";

export type { CeoTasksData };

// Tab "Hiệu suất công việc" của Tổng quan CEO (OGS-191 → OGS-342) — đọc DB rồi gọi luật thuần ceo-tasks-model.ts. Server-only, KHÔNG
// "use server". OGS-342: tab (loadCeoTasksData) và trang Công việc (loadCeoLinkIds — link "Lọc từ CEO") đọc CÙNG tập việc
// (loadDeliveryFacts) rồi lọc bằng CÙNG hàm thuần (matchesCeoMetric / matchesCeoLink) → số trên tab = số việc mở ra.
// Mọi truy vấn đi qua `db` (đã có lớp lọc Riêng tư của db.ts) + readableWorkItemWhere (quyền xem việc của người gọi). Không dùng
// cached() hay client gốc không lọc, không thêm luật Riêng tư riêng (OGS-175 hoãn tới sau go live — bật lên thì số tự theo `db`).
// Người gọi (trang / action) phải qua cổng quyền trước: trang /ceo và action (requireCeoTasksViewer) cùng dùng luật CEO Command Center
// (OGS-337: canUseCeoRadar — chỉ CEO V6.3 có khoá ceo.radar).

/** Lỗi thiếu quyền (đã có bản dịch trong server-error-sources.ts). */
export const CEO_DENIED = "Bạn không có quyền xem Tổng quan CEO";

/** Cổng quyền của action: chưa đăng nhập / khoá → lỗi requireAuth; không phải CEO V6.3 có khoá ceo.radar (như trang /ceo) → ActionError(CEO_DENIED). */
export async function requireCeoTasksViewer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await canUseCeoRadar(session))) throw new ActionError(CEO_DENIED);
  return session;
}

const ID_CHUNK = 1000;
const OPEN_STATUSES: WorkItemStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"];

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

/** Việc của kỳ cho cảnh báo trễ hạn của tab AI (OGS-192 — loadMonthPeopleLateFacts). */
const PERIOD_SELECT = {
  id: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  updatedAt: true,
  assigneeId: true,
  assignee: NAMED,
  customerId: true,
  crmCustomerLinks: LINKED_CUSTOMER,
} satisfies Prisma.WorkItemSelect;

type PeriodRow = Prisma.WorkItemGetPayload<{ select: typeof PERIOD_SELECT }>;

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

// ---------- OGS-342: Tab 5 theo mockup + link "Lọc từ CEO" của trang Công việc ----------

const DELIVERY_SELECT = {
  id: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  updatedAt: true,
  assigneeId: true,
  assignee: NAMED,
  customerId: true,
  customer: NAMED,
  crmCustomerLinks: LINKED_CUSTOMER,
  projectGroup: PROJECT_OF,
  parent: { select: { projectGroup: PROJECT_OF } },
} satisfies Prisma.WorkItemSelect;

/** Kỳ rỗng (không ngày nào lọt vào) — cho link không theo kỳ (Quá hạn / Blocked / Chờ duyệt / 7 ngày). */
const NO_RANGE: CeoDueRange = { from: "9999-12-31", to: "0000-01-01" };

/** Hạn trong kỳ ở DB (rộng — model quyết định theo hạn thật dueInstant). Kỳ rỗng → không điều kiện nào. */
function dueInRangeWhere(range: CeoDueRange): Prisma.WorkItemWhereInput[] {
  if (range.from > range.to) return [];
  return [
    { deadline: { gte: dbDate(range.from), lte: dbDate(range.to) } },
    { deadlineAt: { gte: vnInstant(range.from, 0), lt: vnInstant(addDays(range.to, 1), 0) } },
  ];
}

export interface CeoDeliveryLoad {
  /** Phần Người (không Huỷ / Deal / Epic / Agent), đã gắn hạn thật, mốc xong, khách, dự án. */
  people: CeoDeliveryFact[];
  names: Record<CeoDim, Map<string, string>>;
  capped: boolean;
}

/**
 * Tập việc của Tab 5 (cũng là tập lọc của link sang trang Công việc): việc người xem đọc được (baseWhere) có hạn trong kỳ, HOẶC đang mở
 * (Quá hạn / Blocked / Chờ duyệt / 7 ngày tính mọi hạn). Xếp theo hạn tăng dần, trần CEO_TASKS_CAP.
 */
export async function loadDeliveryFacts(session: AuthSession, range: CeoDueRange): Promise<CeoDeliveryLoad> {
  const [agentIdSet, rows] = await Promise.all([
    getAgentAssigneeIds(),
    db.workItem.findMany({
      where: { AND: [baseWhere(session), { OR: [...dueInRangeWhere(range), { status: { in: OPEN_STATUSES } }] }] },
      select: DELIVERY_SELECT,
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      take: CEO_TASKS_CAP + 1,
    }),
  ]);
  warnCapped("việc của Hiệu suất công việc", rows.length);
  const used = rows.slice(0, CEO_TASKS_CAP);
  // Mốc xong chỉ cần cho việc Hoàn thành (Đúng hạn / Trễ).
  const doneIds = used.filter((r) => r.status === "DONE").map((r) => r.id);
  const changes = doneIds.length > 0 ? await statusChanges(doneIds) : new Map<string, StatusChange[]>();
  const names: CeoDeliveryLoad["names"] = { pic: new Map(), client: new Map(), project: new Map() };
  const facts: CeoDeliveryFact[] = used.map((r) => {
    const customer = r.customer ?? r.crmCustomerLinks[0]?.customer ?? null;
    const project = r.projectGroup?.project ?? r.parent?.projectGroup?.project ?? null;
    if (r.assignee) names.pic.set(r.assignee.id, r.assignee.name);
    if (customer) names.client.set(customer.id, customer.name);
    if (project) names.project.set(project.id, project.name);
    return {
      id: r.id,
      status: r.status,
      assigneeId: r.assigneeId,
      due: dueInstant(r),
      mark: completionMark(r.status, changes.get(r.id) ?? [], r.updatedAt),
      customerId: taskCustomerId({ customerId: r.customerId, linkedCustomerIds: r.crmCustomerLinks.map((l) => l.customer.id) }),
      projectId: project?.id ?? null,
    };
  });
  return { people: ceoPeopleFacts(facts, agentIdSet), names, capped: rows.length > CEO_TASKS_CAP };
}

/**
 * Số liệu Tab 5 của kỳ `range`: KPI, Delivery / bảng theo PIC · Khách · Dự án, Điểm nghẽn (phần Người) + 4 thẻ Agent (số hiện tại).
 * `now` = giờ tính Quá hạn / 7 ngày tới và tuần của "Đã phát hành tuần này".
 */
export async function loadCeoTasksData(session: AuthSession, range: CeoDueRange, now: Date): Promise<CeoTasksData> {
  const agentIds = [...(await getAgentAssigneeIds())];
  const [load, agentFacts] = await Promise.all([loadDeliveryFacts(session, range), loadAgentCardFacts(session, "", agentIds, now)]);
  return {
    range,
    summary: summarizeDelivery(load.people, range, ceoClockOf(now), load.names),
    agentCards: summarizeAgentCards(agentFacts, "", now),
    capped: load.capped,
  };
}

/**
 * Link "Lọc từ CEO" của trang Công việc: id các việc (phần Người) khớp bộ lọc — CÙNG tập việc + CÙNG hàm lọc với số trên tab. Xếp hạn
 * tăng dần; kèm tên PIC / Khách / Dự án đang lọc (cho chip). Người gọi là trang Công việc (trang đó áp tiếp quyền xem của chính nó).
 */
export async function loadCeoLinkIds(
  session: AuthSession,
  filter: CeoLinkFilter,
  now: Date,
): Promise<{ ids: string[]; names: Partial<Record<CeoDim, string | null>>; capped: boolean }> {
  const load = await loadDeliveryFacts(session, filter.range ?? NO_RANGE);
  const clock = ceoClockOf(now);
  const names: Partial<Record<CeoDim, string | null>> = {};
  for (const dim of CEO_DIMS) {
    const key = filter[dim];
    if (key !== null) names[dim] = key === CEO_NONE ? null : (load.names[dim].get(key) ?? null);
  }
  return { ids: load.people.filter((f) => matchesCeoLink(f, filter, clock)).map((f) => f.id), names, capped: load.capped };
}
