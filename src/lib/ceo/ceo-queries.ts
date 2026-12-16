import "server-only";
import { Prisma, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { isSystemAdmin, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { loadDepartmentParents } from "@/lib/hr/queries";
import { withDescendants } from "@/lib/hr/hr-model";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { addDays, vnYmd, type Ymd } from "@/lib/calendar-time";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { workKindWhere, type WorkKind } from "@/lib/work-kind/work-kind-model";
import { canViewAllWorkItems } from "@/lib/all-work/all-work-access";
import { countUnassignedWork } from "@/lib/all-work/all-work-queries";
import {
  CEO_CANDIDATE_CAP,
  CEO_NO_REVIEW_REASON,
  CEO_NO_SPACE_REASON,
  CEO_PAGE_SIZE,
  closedTaskStatuses,
  isOpenDealWithoutDue,
  selectIds,
  summarizeCustomers,
  DEAL_TYPE_NAME,
  dealPicId,
  hasReviewStatus,
  paginate,
  PROJECT_STOPPED_STATUSES,
  REVIEW_STATUS,
  selectCardIds,
  TASK_STATUS_LABEL,
  type CardResult,
  type CeoFilters,
  type CeoListKind,
  type CeoReasonKey,
  type CeoListRow,
  type CeoQuery,
  type CustomerFacts,
  type CustomerSummary,
  type DealFacts,
  type PageSlice,
} from "@/lib/ceo/ceo-overview-model";

// Truy vấn Tổng quan CEO (OGS-36). Server-only, KHÔNG "use server" — người gọi (trang / src/actions/ceo-overview.ts) kiểm quyền
// "Xem Tổng quan CEO" trước. Mọi số chỉ đếm bản ghi người xem ĐANG được xem: work item qua readableWorkItemWhere (thành viên space +
// security level), dự án qua readableProjectWhere (thêm luật Riêng tư). Admin hệ thống xem được tất cả.
// HÀM CHUNG: cardIds() — thẻ đếm length, danh sách cắt trang, CSV lấy hết → 3 chỗ luôn khớp nhau.

const ALL_TASK_STATUSES: readonly string[] = Object.values(WorkItemStatus);

/** @db.Date ↔ "YYYY-MM-DD". */
const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);
const ymdOf = (d: Date | null): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);

function warnCapped(kind: string, n: number) {
  if (n > CEO_CANDIDATE_CAP) console.warn(`[ceo] thẻ ${kind} vượt trần ${CEO_CANDIDATE_CAP} ứng viên — chỉ dùng ${CEO_CANDIDATE_CAP} dòng đầu`);
}

/** Người thuộc phòng `teamId` hoặc phòng con (phòng chính hoặc kiêm nhiệm). Phòng không tồn tại → rỗng (đếm ra 0). */
async function teamUserIds(teamId: string): Promise<Set<string>> {
  const parents = await loadDepartmentParents();
  if (!parents.has(teamId)) return new Set();
  const deptIds = [...withDescendants([teamId], parents)];
  const rows = await db.employee.findMany({
    where: { userId: { not: null }, OR: [{ departmentId: { in: deptIds } }, { secondaryDepartments: { some: { departmentId: { in: deptIds } } } }] },
    select: { userId: true },
  });
  return new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])));
}

/** Bộ lọc đã giải (team → danh sách người). */
export async function resolveFilters(q: Pick<CeoQuery, "from" | "to" | "team" | "customer">): Promise<CeoFilters> {
  return {
    from: q.from,
    to: q.to,
    teamUserIds: q.team ? await teamUserIds(q.team) : null,
    customerId: q.customer || null,
  };
}

/** Người xem có được xem space nào không (admin luôn có). */
export async function hasAnySpace(session: AuthzSession): Promise<boolean> {
  if (isSystemAdmin(session)) return true;
  return (await db.spaceMember.count({ where: { userId: session.user.id } })) > 0;
}

/** Điều kiện chung của task / deal: người xem đọc được, thuộc 1 space. */
function baseItemWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  return { AND: [readableWorkItemWhere(session), { spaceId: { not: null } }] };
}

/** Lọc Team / Khách ở DB (thu hẹp ứng viên — quyết định cuối ở model). */
function personWhere(field: "assigneeId", f: CeoFilters): Prisma.WorkItemWhereInput[] {
  const out: Prisma.WorkItemWhereInput[] = [];
  if (f.teamUserIds) out.push({ [field]: { in: [...f.teamUserIds] } });
  if (f.customerId) out.push({ customerId: f.customerId });
  return out;
}

const NOT_DEAL: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { name: { not: DEAL_TYPE_NAME } } }] };
/** Task = việc đã quyết định làm (không phải đề xuất Discovery / đề xuất PO chưa duyệt), không phải Deal. */
const taskWhere = (session: AuthzSession): Prisma.WorkItemWhereInput => ({
  AND: [baseItemWhere(session), IN_DELIVERY, visibleWorkWhere(), NOT_DEAL],
});

/** Ứng viên deal người xem đọc được, đã thu hẹp theo Team / Khách ở DB; `deadline` = điều kiện Hạn (có Hạn ≤ cuối kỳ | chưa có Hạn). */
async function dealCandidates(session: AuthzSession, f: CeoFilters, deadline: Prisma.WorkItemWhereInput["deadline"], kind: string): Promise<DealFacts[]> {
  const and: Prisma.WorkItemWhereInput[] = [baseItemWhere(session), { workItemType: { name: DEAL_TYPE_NAME } }, { deadline }];
  if (f.teamUserIds) {
    const team = [...f.teamUserIds];
    and.push({ OR: [{ ownerId: { in: team } }, { ownerId: null, assigneeId: { in: team } }] });
  }
  if (f.customerId) and.push({ customerId: f.customerId });
  const rows = await db.workItem.findMany({
    where: { AND: and },
    select: { id: true, status: true, deadline: true, ownerId: true, assigneeId: true, customerId: true, stage: { select: { name: true, phase: true } } },
    orderBy: [{ deadline: "asc" }, { id: "asc" }],
    take: CEO_CANDIDATE_CAP + 1,
  });
  warnCapped(kind, rows.length);
  return rows.slice(0, CEO_CANDIDATE_CAP).map((r) => ({
    id: r.id,
    status: r.status,
    deadline: ymdOf(r.deadline),
    stageName: r.stage?.name ?? null,
    stagePhase: r.stage?.phase ?? null,
    ownerId: r.ownerId,
    assigneeId: r.assigneeId,
    customerId: r.customerId,
  }));
}

async function dealIds(session: AuthzSession, f: CeoFilters, today: Ymd): Promise<string[]> {
  const facts = await dealCandidates(session, f, { not: null, lte: dbDate(f.to) }, "deals");
  return selectCardIds({ kind: "deals", rows: facts }, f, today);
}

/** OGS-135: số deal đang mở chưa có Hạn (dòng "chưa có ngày chốt" của thẻ Deal cần chốt — chỉ số, không có danh sách). */
async function dealsWithoutDueCount(session: AuthzSession, f: CeoFilters): Promise<number> {
  const facts = await dealCandidates(session, f, null, "deals-no-due");
  return selectIds(facts, (d) => isOpenDealWithoutDue(d, f)).length;
}

async function projectIds(session: AuthzSession, f: CeoFilters, today: Ymd): Promise<string[]> {
  const and: Prisma.SpaceProjectWhereInput[] = [
    await readableProjectWhere(session),
    { status: { notIn: [...PROJECT_STOPPED_STATUSES] } },
    { OR: [{ startDate: null }, { startDate: { lte: dbDate(f.to) } }] },
    { OR: [{ endDate: null }, { endDate: { gte: dbDate(f.from) } }] },
  ];
  if (f.teamUserIds) and.push({ ownerId: { in: [...f.teamUserIds] } });
  // Khách ↔ Dự án qua bảng nối (OGS-61).
  if (f.customerId) and.push({ crmCustomerLinks: { some: { customerId: f.customerId } } });
  const rows = await db.spaceProject.findMany({
    where: { AND: and },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      ownerId: true,
      // Chỉ cần biết dự án có gắn khách đang lọc không → chỉ đọc đúng dòng đó.
      crmCustomerLinks: f.customerId ? { where: { customerId: f.customerId }, select: { customerId: true } } : false,
    },
    orderBy: [{ endDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: CEO_CANDIDATE_CAP + 1,
  });
  warnCapped("projects", rows.length);
  const facts = rows.slice(0, CEO_CANDIDATE_CAP).map((r) => ({
    id: r.id,
    status: r.status,
    startDate: ymdOf(r.startDate),
    endDate: ymdOf(r.endDate),
    ownerId: r.ownerId,
    customerIds: (r.crmCustomerLinks ?? []).map((l) => l.customerId),
  }));
  return selectCardIds({ kind: "projects", rows: facts }, f, today);
}

/**
 * OGS-118: thẻ Task chỉ tính việc của NGƯỜI (người làm là người thật / chưa có người làm) — thẻ, danh sách, CSV cùng 1 hàm nên khớp nhau.
 * Việc của Agent AI đếm riêng (`workKind` = "agent") cho dòng phụ của Admin.
 */
async function taskIds(session: AuthzSession, kind: "overdue" | "review", f: CeoFilters, today: Ymd, workKind: WorkKind = "people"): Promise<string[]> {
  const agentIds = [...(await getAgentAssigneeIds())];
  const and: Prisma.WorkItemWhereInput[] = [taskWhere(session), workKindWhere(workKind, agentIds), ...personWhere("assigneeId", f)];
  if (kind === "overdue") {
    const lastDay = addDays(today, -1) < f.to ? addDays(today, -1) : f.to;
    and.push({ status: { notIn: closedTaskStatuses(ALL_TASK_STATUSES) as WorkItemStatus[] } });
    and.push({ deadline: { gte: dbDate(f.from), lte: dbDate(lastDay) } });
  } else {
    and.push({ status: REVIEW_STATUS as WorkItemStatus });
  }
  const rows = await db.workItem.findMany({
    where: { AND: and },
    select: { id: true, status: true, deadline: true, assigneeId: true, customerId: true },
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: CEO_CANDIDATE_CAP + 1,
  });
  warnCapped(kind, rows.length);
  const facts = rows.slice(0, CEO_CANDIDATE_CAP).map((r) => ({ ...r, deadline: ymdOf(r.deadline) }));
  return selectCardIds({ kind, rows: facts }, f, today);
}

/**
 * HÀM CHUNG của 1 thẻ: ID duy nhất (đã xếp) người xem được xem, khớp định nghĩa spec mục 6 — hoặc "Chưa có" kèm lý do.
 * Thẻ, danh sách và CSV đều gọi hàm này.
 */
export async function cardIds(session: AuthzSession, kind: CeoListKind, f: CeoFilters, today: Ymd, anySpace?: boolean): Promise<CardResult> {
  if (!(anySpace ?? (await hasAnySpace(session)))) return { available: false, reason: CEO_NO_SPACE_REASON, reasonKey: "CEO_NO_SPACE_REASON" };
  switch (kind) {
    case "deals":
      return { available: true, ids: await dealIds(session, f, today) };
    case "projects":
      return { available: true, ids: await projectIds(session, f, today) };
    case "overdue":
      return { available: true, ids: await taskIds(session, "overdue", f, today) };
    case "review":
      if (!hasReviewStatus(ALL_TASK_STATUSES)) return { available: false, reason: CEO_NO_REVIEW_REASON, reasonKey: "CEO_NO_REVIEW_REASON" };
      return { available: true, ids: await taskIds(session, "review", f, today) };
  }
}

// ---------- Dòng danh sách ----------

const ITEM_ROW_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  deadline: true,
  spaceId: true,
  ownerId: true,
  assigneeId: true,
  space: { select: { key: true, name: true } },
  owner: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  stage: { select: { name: true } },
} satisfies Prisma.WorkItemSelect;

/** Đọc dòng theo `ids` (giữ thứ tự `ids`). Bản ghi bị xoá / mất quyền giữa chừng → không có dòng (lọc lại bằng điều kiện xem). */
async function loadRows(session: AuthzSession, kind: CeoListKind, ids: readonly string[]): Promise<CeoListRow[]> {
  if (ids.length === 0) return [];
  const order = new Map(ids.map((id, i) => [id, i]));
  const sortRows = (rows: CeoListRow[]) => rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  if (kind === "projects") {
    const rows = await db.spaceProject.findMany({
      where: { AND: [await readableProjectWhere(session), { id: { in: [...ids] } }] },
      select: { id: true, name: true, status: true, endDate: true, spaceId: true, space: { select: { name: true } }, owner: { select: { name: true } } },
    });
    return sortRows(
      rows.map((r) => ({
        id: r.id,
        code: null,
        title: r.name,
        spaceName: r.space.name,
        picName: r.owner?.name ?? null,
        due: ymdOf(r.endDate),
        status: GOAL_STATUS_META[r.status as keyof typeof GOAL_STATUS_META]?.label ?? r.status,
        href: `/spaces/${r.spaceId}/projects/${r.id}`,
      })),
    );
  }
  const rows = await db.workItem.findMany({
    where: { AND: [baseItemWhere(session), { id: { in: [...ids] } }] },
    select: ITEM_ROW_SELECT,
  });
  return sortRows(
    rows.map((r) => {
      const isDeal = kind === "deals";
      const picId = isDeal ? dealPicId(r) : r.assigneeId;
      const pic = [r.owner, r.assignee].find((u) => u && u.id === picId) ?? null;
      return {
        id: r.id,
        code: r.space && r.taskNumber ? `${r.space.key}-${r.taskNumber}` : null,
        title: r.title,
        spaceName: r.space?.name ?? "",
        picName: pic?.name ?? null,
        due: ymdOf(r.deadline),
        status: isDeal ? (r.stage?.name ?? "Open") : (TASK_STATUS_LABEL[r.status] ?? r.status),
        href: `/spaces/${r.spaceId}/work-items/${r.id}`,
      };
    }),
  );
}

export interface CeoListPage extends Omit<PageSlice<CeoListRow>, "items"> {
  rows: CeoListRow[];
}

/** 1 trang danh sách chung của thẻ `kind`. "Chưa có" → null. */
export async function cardListPage(session: AuthzSession, kind: CeoListKind, f: CeoFilters, today: Ymd, page: number): Promise<{ result: CardResult; page: CeoListPage | null }> {
  const result = await cardIds(session, kind, f, today);
  if (!result.available) return { result, page: null };
  const slice = paginate(result.ids, page, CEO_PAGE_SIZE);
  return { result, page: { rows: await loadRows(session, kind, slice.items), page: slice.page, pageCount: slice.pageCount, total: slice.total } };
}

/** Mọi dòng của thẻ (Xuất CSV). Đọc theo lô để không tạo câu IN quá dài. */
export async function cardAllRows(session: AuthzSession, kind: CeoListKind, f: CeoFilters, today: Ymd): Promise<{ result: CardResult; rows: CeoListRow[] }> {
  const result = await cardIds(session, kind, f, today);
  if (!result.available) return { result, rows: [] };
  const rows: CeoListRow[] = [];
  const CHUNK = 1000;
  for (let i = 0; i < result.ids.length; i += CHUNK) rows.push(...(await loadRows(session, kind, result.ids.slice(i, i + CHUNK))));
  return { result, rows };
}

// ---------- Khối Khách hàng (OGS-135) ----------

/** Space CRM người xem được xem (admin: mọi space CRM). Nhận theo loại space, không theo tên (OGS-131). */
async function readableCrmSpaces(session: AuthzSession): Promise<{ id: string; createdAt: number }[]> {
  const where: Prisma.SpaceWhereInput = isSystemAdmin(session)
    ? { type: "CRM" }
    : { type: "CRM", members: { some: { userId: session.user.id } } };
  const rows = await db.space.findMany({ where, select: { id: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, createdAt: r.createdAt.getTime() }));
}

/**
 * Khối Khách hàng: khách ở mọi space CRM người xem được xem (cùng phạm vi với ô chọn Khách của thanh lọc), áp bộ lọc Team (PIC khách
 * thuộc team) / Khách ở DB; đếm ở summarizeCustomers (model).
 */
export async function loadCustomerSummary(session: AuthzSession, f: CeoFilters): Promise<CustomerSummary> {
  const spaces = await readableCrmSpaces(session);
  const spaceIds = spaces.map((s) => s.id);
  if (spaceIds.length === 0) return summarizeCustomers([], [], [], f);
  const and: Prisma.CrmCustomerWhereInput[] = [{ spaceId: { in: spaceIds } }];
  if (f.teamUserIds) and.push({ ownerId: { in: [...f.teamUserIds] } });
  if (f.customerId) and.push({ id: f.customerId });
  const [rows, catalog] = await Promise.all([
    db.crmCustomer.findMany({
      where: { AND: and },
      select: {
        id: true,
        spaceId: true,
        createdAt: true,
        profileStatusId: true,
        ownerId: true,
        owner: { select: { name: true } },
        leadSource: { select: { name: true } },
      },
      orderBy: { id: "asc" },
      take: CEO_CANDIDATE_CAP + 1,
    }),
    db.crmProfileStatus.findMany({
      where: { spaceId: { in: spaceIds } },
      select: { id: true, spaceId: true, name: true, order: true, active: true, color: true },
    }),
  ]);
  warnCapped("customers", rows.length);
  const facts: CustomerFacts[] = rows.slice(0, CEO_CANDIDATE_CAP).map((r) => ({
    id: r.id,
    spaceId: r.spaceId,
    createdYmd: vnYmd(r.createdAt),
    statusId: r.profileStatusId,
    ownerId: r.ownerId,
    ownerName: r.owner?.name ?? null,
    sourceName: r.leadSource?.name ?? null,
  }));
  return summarizeCustomers(facts, catalog, spaces, f);
}

// ---------- Lựa chọn của thanh lọc ----------

export interface CeoFilterOptions {
  teams: { id: string; name: string; parentId: string | null; isActive: boolean; sortOrder: number }[];
  customers: { id: string; name: string; code: string | null }[];
}

/** Trần số khách trong ô chọn. */
const CUSTOMER_OPTION_CAP = 3000;

/** Team = phòng ban HR; Khách = khách ở các space người xem được xem (không lộ khách space khác). */
export async function loadFilterOptions(session: AuthzSession): Promise<CeoFilterOptions> {
  const customerWhere: Prisma.CrmCustomerWhereInput = isSystemAdmin(session) ? {} : { space: { members: { some: { userId: session.user.id } } } };
  const [teams, customers] = await Promise.all([
    db.hrDepartment.findMany({ select: { id: true, name: true, parentId: true, isActive: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.crmCustomer.findMany({ where: customerWhere, select: { id: true, name: true, code: true }, orderBy: { name: "asc" }, take: CUSTOMER_OPTION_CAP }),
  ]);
  return { teams, customers };
}

// ---------- Tổng quan (4 thẻ) ----------

/** Số của 1 thẻ gửi xuống giao diện (không gửi danh sách ID). */
export type CardSummary = { available: true; count: number } | { available: false; reasonKey: CeoReasonKey };

export interface CeoOverview {
  /** "hh:mm" giờ VN lúc tính. */
  updatedAt: string;
  cards: Record<CeoListKind, CardSummary>;
  /** OGS-118: số Task của Agent AI (quá hạn / chờ duyệt) — chỉ Admin; người khác null. Thẻ chính chỉ tính việc của Người. */
  agentTasks?: { overdue: number; review: number | null } | null;
  /** OGS-135: deal đang mở chưa có Hạn (dòng "chưa có ngày chốt" của thẻ Deal cần chốt); null = thẻ "Chưa có". */
  dealsWithoutDue: number | null;
  /** OGS-135: khối Khách hàng. */
  customers: CustomerSummary;
  /**
   * OGS-141: thẻ "Việc chưa gán người" — việc của Người chưa có người làm, chưa Xong / Hủy, ở MỌI space (toàn công ty, không theo kỳ /
   * bộ lọc của trang). Cùng điều kiện với lối tắt "Chưa gán người" của màn Tất cả việc. null = người xem không có quyền "Xem tất cả việc".
   */
  unassignedTasks: number | null;
}

const summary = (r: CardResult): CardSummary => (r.available ? { available: true, count: r.ids.length } : { available: false, reasonKey: r.reasonKey });

/** Khối Khách hàng + 4 thẻ (thẻ Task có 2 vế: quá hạn + chờ duyệt). Thẻ thu không có nguồn → giao diện tự hiện "Chưa có". */
export async function loadOverview(session: AuthzSession, f: CeoFilters, today: Ymd, clock: string): Promise<CeoOverview> {
  const anySpace = await hasAnySpace(session);
  const [[deals, projects, overdue, review], customers, dealsWithoutDue, unassignedTasks] = await Promise.all([
    Promise.all((["deals", "projects", "overdue", "review"] as const).map((k) => cardIds(session, k, f, today, anySpace))),
    loadCustomerSummary(session, f),
    anySpace ? dealsWithoutDueCount(session, f) : Promise.resolve(null),
    canViewAllWorkItems(session).then((ok) => (ok ? countUnassignedWork(session) : null)),
  ]);
  const agentTasks = isSystemAdmin(session)
    ? await Promise.all([
        taskIds(session, "overdue", f, today, "agent"),
        hasReviewStatus(ALL_TASK_STATUSES) ? taskIds(session, "review", f, today, "agent") : Promise.resolve(null),
      ]).then(([o, r]) => ({ overdue: o.length, review: r ? r.length : null }))
    : null;
  return {
    updatedAt: clock,
    cards: { deals: summary(deals), projects: summary(projects), overdue: summary(overdue), review: summary(review) },
    agentTasks,
    dealsWithoutDue,
    customers,
    unassignedTasks,
  };
}
