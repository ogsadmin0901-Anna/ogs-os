import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere, workItemDeniedReason, type AuthzSession } from "@/lib/authz";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { getAgentAssigneeIds } from "@/lib/work-kind/work-kind-server";
import { hrFinHiddenSpaceWhere, hrFinHiddenWhere } from "@/lib/hr-fin/hr-fin-access";
import {
  ALL_WORK_PAGE_SIZE,
  ALL_WORK_SHORTCUTS,
  DEFAULT_ALL_WORK_QUERY,
  NONE,
  allWorkBaseWhere,
  allWorkOrderBy,
  allWorkWhere,
  withShortcut,
  workKey,
  type AllWorkCounts,
  type AllWorkGroupCount,
  type AllWorkOptions,
  type AllWorkPage,
  type AllWorkQuery,
  type AllWorkRow,
  type AllWorkShortcut,
} from "@/lib/all-work/all-work-model";

// Truy vấn màn "Tất cả việc" (OGS-141). Server-only, KHÔNG "use server" — người gọi (trang / src/actions/all-work.ts / Tổng quan CEO)
// đã kiểm quyền "Xem tất cả việc" (src/lib/all-work/all-work-access.ts). Lọc, xếp, cắt trang và đếm đều ở DB.
// OGS-148: quyền "Xem tất cả việc" KHÔNG mở space HR & FIN — mọi truy vấn ở đây AND thêm hrFinHiddenWhere(người xem) (chỉ Admin hệ thống +
// thành viên space đó thấy việc HR & FIN): danh sách, số đếm, nhóm, thẻ CEO "Chưa gán người", lựa chọn bộ lọc, trang chi tiết.
// OGS-174: "Xem tất cả việc" chỉ GOM việc người xem đã được thấy (spec mục 8) — CEO / Admin (phạm vi "all"): như OGS-141 (mọi việc trừ
// HR & FIN). Người khác: đúng tập readableWorkItemWhere (thành viên space + Mức bảo mật + vai trò × Không gian), không mở rộng.

/** Lớp chặn của người xem ở mọi truy vấn màn này (OGS-148 + OGS-174). */
function viewerWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  if (session.user.workScope.kind === "all") return { AND: [hrFinHiddenWhere(session)] };
  return { AND: [hrFinHiddenWhere(session), readableWorkItemWhere(session)] };
}

const NAMED = { select: { id: true, name: true } } as const;
const PROJECT_OF = { select: { project: NAMED } } as const;

const ROW_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true,
  taskCode: true,
  deadline: true,
  workItemType: { select: { name: true, icon: true, color: true } },
  space: { select: { id: true, name: true, key: true } },
  customer: NAMED,
  assignee: NAMED,
  projectGroup: PROJECT_OF,
  parent: { select: { projectGroup: PROJECT_OF } },
} satisfies Prisma.WorkItemSelect;

type RowData = Prisma.WorkItemGetPayload<{ select: typeof ROW_SELECT }>;

const ymdOf = (d: Date | null): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);
const named = (v: { id: string; name: string } | null | undefined) => (v ? { id: v.id, name: v.name } : null);

function toRow(r: RowData): AllWorkRow | null {
  if (!r.space) return null;
  return {
    id: r.id,
    key: workKey(r),
    title: r.title,
    type: r.workItemType,
    space: { id: r.space.id, name: r.space.name },
    customer: named(r.customer),
    project: named(r.projectGroup?.project ?? r.parent?.projectGroup?.project),
    assignee: named(r.assignee),
    status: r.status,
    priority: r.priority,
    deadline: ymdOf(r.deadline),
  };
}

interface Ctx {
  today: Ymd;
  agentIds: string[];
  /** Lớp chặn của người xem: HR & FIN (OGS-148) + bảng quyền V6.3 (OGS-174). */
  hidden: Prisma.WorkItemWhereInput;
}

async function contextFor(session: AuthzSession, now: Date): Promise<Ctx> {
  return { today: vnToday(now), agentIds: [...(await getAgentAssigneeIds())], hidden: viewerWhere(session) };
}

/** Điều kiện bộ lọc + lớp chặn HR & FIN. */
const whereOf = (q: AllWorkQuery, ctx: Ctx): Prisma.WorkItemWhereInput => ({ AND: [allWorkWhere(q, ctx), ctx.hidden] });

const countOf = (q: AllWorkQuery, ctx: Ctx) => db.workItem.count({ where: whereOf(q, ctx) });

async function groupCounts(q: AllWorkQuery, ctx: Ctx): Promise<AllWorkGroupCount[]> {
  if (q.group === "none") return [];
  const where = whereOf(q, ctx);
  if (q.group === "assignee") {
    const rows = await db.workItem.groupBy({ by: ["assigneeId"], where, _count: { _all: true } });
    return rows.map((r) => ({ id: r.assigneeId, count: r._count._all }));
  }
  const rows = await db.workItem.groupBy({ by: ["customerId"], where, _count: { _all: true } });
  return rows.map((r) => ({ id: r.customerId, count: r._count._all }));
}

async function countsFor(q: AllWorkQuery, ctx: Ctx): Promise<AllWorkCounts> {
  const [total, shortcutCounts, people, agent, groups] = await Promise.all([
    countOf(q, ctx),
    Promise.all(ALL_WORK_SHORTCUTS.map((s) => countOf(withShortcut(q, s), ctx))),
    countOf({ ...q, kind: "people" }, ctx),
    countOf({ ...q, kind: "agent" }, ctx),
    groupCounts(q, ctx),
  ]);
  const shortcuts = Object.fromEntries(ALL_WORK_SHORTCUTS.map((s, i) => [s, shortcutCounts[i]])) as Record<AllWorkShortcut, number>;
  return { total, shortcuts, kinds: { people, agent, all: people + agent }, groups };
}

/** 1 trang (ALL_WORK_PAGE_SIZE dòng) từ vị trí `offset`; lần đầu (offset 0) kèm số đếm (tổng, lối tắt, Người / Agent AI, nhóm). */
export async function loadAllWorkPage(session: AuthzSession, q: AllWorkQuery, offset: number, now: Date = new Date()): Promise<AllWorkPage> {
  const ctx = await contextFor(session, now);
  const [data, counts] = await Promise.all([
    db.workItem.findMany({
      where: whereOf(q, ctx),
      select: ROW_SELECT,
      orderBy: allWorkOrderBy(q.group),
      skip: offset,
      take: ALL_WORK_PAGE_SIZE + 1,
    }),
    offset === 0 ? countsFor(q, ctx) : Promise.resolve(null),
  ]);
  const rows = data.slice(0, ALL_WORK_PAGE_SIZE).flatMap((r) => toRow(r) ?? []);
  return { today: ctx.today, offset, rows, hasMore: data.length > ALL_WORK_PAGE_SIZE, counts };
}

/** Số việc chưa gán người (việc của Người, chưa Xong / chưa Hủy) — thẻ Tổng quan CEO; cùng điều kiện với lối tắt "Chưa gán người". */
export async function countUnassignedWork(session: AuthzSession, now: Date = new Date()): Promise<number> {
  return countOf({ ...DEFAULT_ALL_WORK_QUERY, assignee: [NONE] }, await contextFor(session, now));
}

// ---------- Lựa chọn của bộ lọc ----------

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");

/**
 * Lựa chọn: người làm = tài khoản chưa khoá + người đang được giao việc (kể cả đã khoá), đánh dấu agent; khách = khách đang gắn ít nhất
 * 1 việc; dự án và không gian = tất cả (trừ không gian đã ngừng); freelancer = cả danh bạ (kể cả đã ẩn — OGS-145).
 */
export async function loadAllWorkOptions(session: AuthzSession): Promise<AllWorkOptions> {
  const base: Prisma.WorkItemWhereInput = { AND: [allWorkBaseWhere(), viewerWhere(session)] };
  const [assigneeIds, customerIds, projects, spaces, agentIds, freelancers] = await Promise.all([
    db.workItem.groupBy({ by: ["assigneeId"], where: { AND: [base, { assigneeId: { not: null } }] } }),
    db.workItem.groupBy({ by: ["customerId"], where: { AND: [base, { customerId: { not: null } }] } }),
    db.spaceProject.findMany({ select: { id: true, name: true, space: { select: { name: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    db.space.findMany({ where: { AND: [{ type: { not: "DISCOVERY" } }, hrFinHiddenSpaceWhere(session)] }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    getAgentAssigneeIds(),
    db.freelancer.findMany({ select: { id: true, name: true, archivedAt: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 2000 }),
  ]);
  const assigned = assigneeIds.flatMap((r) => (r.assigneeId ? [r.assigneeId] : []));
  const [users, customers] = await Promise.all([
    db.user.findMany({ where: { OR: [{ locked: false }, { id: { in: assigned } }] }, select: { id: true, name: true } }),
    db.crmCustomer.findMany({
      where: { id: { in: customerIds.flatMap((r) => (r.customerId ? [r.customerId] : [])) } },
      select: { id: true, name: true },
    }),
  ]);
  return {
    assignees: users.map((u) => ({ id: u.id, name: u.name, isAgent: agentIds.has(u.id) })).sort(byName),
    customers: customers.sort(byName),
    projects: projects.map((p) => ({ id: p.id, name: p.name, hint: p.space.name })),
    spaces,
    freelancers: freelancers.map((f) => ({ id: f.id, name: f.name, archived: f.archivedAt !== null })).sort(byName),
  };
}

// ---------- Chi tiết chỉ xem ----------

const PERSON = { select: { id: true, name: true } } as const;

const DETAIL_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  taskNumber: true,
  taskCode: true,
  deadline: true,
  startDate: true,
  createdAt: true,
  updatedAt: true,
  spaceId: true,
  parentId: true,
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  securityLevel: { select: { name: true } },
  workItemType: { select: { name: true, icon: true, color: true } },
  space: { select: { id: true, name: true, key: true } },
  sprint: { select: { name: true } },
  customer: NAMED,
  // OGS-171: Không gian + đích (khách của việc Clients nằm ở bảng nối khách ↔ việc).
  area: true,
  brand: { select: { name: true } },
  service: { select: { name: true } },
  crmCustomerLinks: { select: { customer: NAMED }, orderBy: { createdAt: "asc" }, take: 1 },
  assignee: PERSON,
  reporter: PERSON,
  manager: PERSON,
  projectGroup: PROJECT_OF,
  parent: { select: { id: true, title: true, taskNumber: true, taskCode: true, space: { select: { key: true } }, projectGroup: PROJECT_OF } },
  subtasks: {
    select: { id: true, title: true, status: true, taskNumber: true, deadline: true, assignee: PERSON },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    take: 200,
  },
  comments: {
    select: { id: true, content: true, createdAt: true, author: PERSON },
    orderBy: [{ createdAt: "desc" }],
    take: 30,
  },
} satisfies Prisma.WorkItemSelect;

export type AllWorkDetailData = Prisma.WorkItemGetPayload<{ select: typeof DETAIL_SELECT }>;

/**
 * Việc theo id cho trang chi tiết chỉ xem — KHÔNG lọc thành viên space / Mức bảo mật (người gọi đã kiểm quyền "Xem tất cả việc"),
 * TRỪ space HR & FIN (OGS-148: chỉ Admin hệ thống + thành viên). Chỉ việc thuộc 1 space; không có / không được xem → null.
 */
export async function loadAllWorkDetail(session: AuthzSession, id: string): Promise<AllWorkDetailData | null> {
  return db.workItem.findFirst({ where: { AND: [{ id, spaceId: { not: null } }, viewerWhere(session)] }, select: DETAIL_SELECT });
}

/**
 * Người xem có mở được trang việc đầy đủ trong không gian không (lối thường — readableWorkItemWhere: thành viên space + Mức bảo mật,
 * Admin mọi space) và có quyền sửa không (workItemDeniedReason "edit"). Trang chỉ xem dùng để hiện / ẩn nút "Mở để sửa".
 */
export async function allWorkViewerAccess(
  session: AuthzSession,
  item: Pick<AllWorkDetailData, "id" | "spaceId" | "parentId" | "reporterId" | "assigneeId" | "ownerId">,
): Promise<{ canOpen: boolean; canEdit: boolean }> {
  const canOpen = (await db.workItem.count({ where: { AND: [{ id: item.id }, readableWorkItemWhere(session)] } })) > 0;
  if (!canOpen) return { canOpen, canEdit: false };
  return { canOpen, canEdit: (await workItemDeniedReason(session, item, "edit")) === null };
}
