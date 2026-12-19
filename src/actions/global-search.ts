"use server";

// Tìm chung trên thanh trên (OGS-62): khách (tên, mã CUS / KH… — OGS-93: bỏ tìm theo Mã cũ), deal (tên, mã DEAL, khoá OGS-…), dự án (tên), task (tên,
// khoá theo space OGS-…). LỌC QUYỀN Ở SERVER cho cả dòng gợi ý lẫn số đếm — mỗi nhóm đếm bằng ĐÚNG điều kiện dùng để lấy dòng:
//  - Khách / Deal: chỉ space CRM người xem là thành viên (ADMIN: mọi space CRM) — cùng luật tab CRM (getCustomers / requireSales);
//    deal còn qua security level (readableWorkItemWhere) như tab Deal.
//  - Dự án: readableProjectWhere (thành viên space + luật Riêng tư / Công khai) — như trang dự án.
//  - Task: readableWorkItemWhere (thành viên space + security level) — như trang việc; chỉ việc đã vào làm (IN_DELIVERY).
// Không tìm theo mã TASK / PRJ (OGS-35 bổ sung). Logic thuần: src/lib/search/global-search-model.ts.

import { customerViewWhere } from "@/lib/tasks/work-view-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin, listReadableSpaceIds, readableWorkItemWhere } from "@/lib/authz";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { hrFinHiddenWhere } from "@/lib/hr-fin/hr-fin-access";
import { IN_DELIVERY } from "@/lib/intake";
import { taskCode } from "@/lib/crm/customer-work-model";
import { normalizeTaskCode } from "@/lib/work-item-task-code";
import {
  canSearch,
  customerHref,
  dealHref,
  isExactCodeMatch,
  normalizeSearchQuery,
  orderSearchGroups,
  parseSearchTaskKey,
  projectHref,
  rankSearchHits,
  SEARCH_ERROR,
  SEARCH_FETCH_LIMIT,
  SEARCH_GROUP_LABEL,
  SEARCH_GROUP_LIMIT,
  workItemHref,
  type GlobalSearchResult,
  type SearchGroup,
  type SearchGroupKey,
  type SearchHit,
} from "@/lib/search/global-search-model";

const DEAL_TYPE = "Deal";
const insensitive = "insensitive" as const;

/** Nạp dòng khớp + dòng đúng mã (có thể nằm ngoài SEARCH_FETCH_LIMIT dòng đầu) + tổng, cùng 1 điều kiện quyền. */
interface GroupQuery<Row> {
  rows: () => Promise<Row[]>;
  exactRows: (() => Promise<Row[]>) | null;
  count: () => Promise<number>;
  toHit: (row: Row) => SearchHit;
}

async function runGroup<Row>(key: SearchGroupKey, q: string, query: GroupQuery<Row>): Promise<SearchGroup> {
  const [rows, exact, total] = await Promise.all([query.rows(), query.exactRows ? query.exactRows() : [], query.count()]);
  const hits = rankSearchHits([...exact, ...rows].map(query.toHit), q, SEARCH_GROUP_LIMIT);
  return { key, label: SEARCH_GROUP_LABEL[key], total, hits };
}

/**
 * Tìm khách / deal / dự án / task người gọi xem được. Từ khoá dưới 2 ký tự → không tìm (groups rỗng). Kết quả: mỗi nhóm tối đa
 * 5 dòng (đúng mã đứng đầu) + tổng đã lọc quyền; nhóm không có dòng nào bị bỏ; nhóm có dòng đúng mã đứng đầu.
 */
export async function searchGlobal(query: unknown): Promise<GlobalSearchResult> {
  const session = await requireAuth();
  const q = normalizeSearchQuery(query);
  if (!canSearch(q)) return { query: q, groups: [] };

  try {
    const contains = { contains: q, mode: insensitive };
    const equals = { equals: q, mode: insensitive };
    const key = parseSearchTaskKey(q);
    const keyMatch: Prisma.WorkItemWhereInput | null = key ? { space: { key: { equals: key.key, mode: insensitive } }, taskNumber: key.number } : null;

    // Space CRM người gọi xem được (thành viên; ADMIN: mọi space CRM).
    const readable = await listReadableSpaceIds(session);
    const crmSpaces = await db.space.findMany({
      where: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) },
      select: { id: true },
    });
    const crmSpaceIds = crmSpaces.map((s) => s.id);
    // OGS-148: AND thêm lớp chặn HR & FIN (việc HR & FIN chỉ Admin hệ thống + thành viên space đó tìm thấy).
    const canWork: Prisma.WorkItemWhereInput = { AND: [readableWorkItemWhere(session), hrFinHiddenWhere(session)] };

    // ---------- Khách ----------
    // OGS-174: chỉ khách người xem mở được hồ sơ (Manager / Staff: team mình; People: không; CEO / Finance: mọi khách).
    const customerScope: Prisma.CrmCustomerWhereInput = { AND: [{ spaceId: { in: crmSpaceIds } }, customerViewWhere(session.user.workScope)] };
    const customerWhere: Prisma.CrmCustomerWhereInput = { AND: [customerScope, { OR: [{ name: contains }, { code: contains }] }] };
    const customerSelect = { id: true, name: true, code: true, spaceId: true, space: { select: { name: true } } } satisfies Prisma.CrmCustomerSelect;
    type CustomerRow = Prisma.CrmCustomerGetPayload<{ select: typeof customerSelect }>;
    const customers: GroupQuery<CustomerRow> = {
      rows: () => (crmSpaceIds.length ? db.crmCustomer.findMany({ where: customerWhere, select: customerSelect, orderBy: { name: "asc" }, take: SEARCH_FETCH_LIMIT }) : Promise.resolve([])),
      exactRows: crmSpaceIds.length
        ? () => db.crmCustomer.findMany({ where: { AND: [customerScope, { code: equals }] }, select: customerSelect, take: SEARCH_GROUP_LIMIT })
        : null,
      count: () => (crmSpaceIds.length ? db.crmCustomer.count({ where: customerWhere }) : Promise.resolve(0)),
      toHit: (c) => ({
        id: c.id,
        title: c.name,
        code: c.code,
        oldCode: null,
        meta: c.space.name,
        href: customerHref(c.spaceId, c.id),
        exact: isExactCodeMatch(q, [c.code]),
      }),
    };

    // ---------- Deal (việc loại Deal ở space CRM) ----------
    const dealScope: Prisma.WorkItemWhereInput = { AND: [canWork, { spaceId: { in: crmSpaceIds } }, { workItemType: { name: DEAL_TYPE } }] };
    const dealMatch: Prisma.WorkItemWhereInput[] = [{ title: contains }, { dealCode: contains }, ...(keyMatch ? [keyMatch] : [])];
    const dealWhere: Prisma.WorkItemWhereInput = { AND: [dealScope, { OR: dealMatch }] };
    const dealSelect = {
      id: true,
      title: true,
      dealCode: true,
      taskNumber: true,
      spaceId: true,
      customerId: true,
      customer: { select: { name: true } },
      space: { select: { key: true, name: true } },
    } satisfies Prisma.WorkItemSelect;
    type DealRow = Prisma.WorkItemGetPayload<{ select: typeof dealSelect }>;
    const deals: GroupQuery<DealRow> = {
      rows: () => (crmSpaceIds.length ? db.workItem.findMany({ where: dealWhere, select: dealSelect, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT }) : Promise.resolve([])),
      exactRows: crmSpaceIds.length
        ? () => db.workItem.findMany({ where: { AND: [dealScope, { OR: [{ dealCode: equals }, ...(keyMatch ? [keyMatch] : [])] }] }, select: dealSelect, take: SEARCH_GROUP_LIMIT })
        : null,
      count: () => (crmSpaceIds.length ? db.workItem.count({ where: dealWhere }) : Promise.resolve(0)),
      toHit: (d) => {
        const oldCode = taskCode(d.space?.key, d.taskNumber) || null;
        return {
          id: d.id,
          title: d.title,
          code: d.dealCode,
          oldCode,
          meta: [d.customer?.name, d.space?.name].filter(Boolean).join(" · ") || null,
          href: dealHref(d.spaceId ?? "", d.id, d.customerId),
          exact: isExactCodeMatch(q, [d.dealCode, oldCode]),
        };
      },
    };

    // ---------- Dự án ----------
    // Tên hoặc mã PRJ### (OGS-35 PRJ-01).
    const projectScope = await readableProjectWhere(session);
    const projectWhere: Prisma.SpaceProjectWhereInput = { AND: [projectScope, { OR: [{ name: contains }, { projectCode: equals }] }] };
    const projectSelect = { id: true, name: true, projectCode: true, spaceId: true, space: { select: { name: true } } } satisfies Prisma.SpaceProjectSelect;
    type ProjectRow = Prisma.SpaceProjectGetPayload<{ select: typeof projectSelect }>;
    const projects: GroupQuery<ProjectRow> = {
      rows: () => db.spaceProject.findMany({ where: projectWhere, select: projectSelect, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT }),
      exactRows: /^prj\d+$/i.test(q)
        ? () => db.spaceProject.findMany({ where: { AND: [projectScope, { projectCode: equals }] }, select: projectSelect, take: SEARCH_GROUP_LIMIT })
        : null,
      count: () => db.spaceProject.count({ where: projectWhere }),
      toHit: (p) => ({
        id: p.id,
        title: p.name,
        code: p.projectCode,
        oldCode: null,
        meta: p.space.name,
        href: projectHref(p.spaceId, p.id),
        exact: isExactCodeMatch(q, [p.projectCode]),
      }),
    };

    // ---------- Task (mọi việc không phải Deal, đã vào làm) ----------
    const notDeal: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { name: { not: DEAL_TYPE } } }] };
    const taskScope: Prisma.WorkItemWhereInput = { AND: [canWork, IN_DELIVERY, { spaceId: { not: null } }, notDeal] };
    // Mã TASK-#### (OGS-35): "task-7" / "TASK-0007" → đúng mã; mã cũ KEY-n vẫn tìm được (keyMatch).
    const taskCodeQ = normalizeTaskCode(q);
    const taskCodeMatch: Prisma.WorkItemWhereInput | null = taskCodeQ ? { taskCode: taskCodeQ } : null;
    const taskExact = [...(keyMatch ? [keyMatch] : []), ...(taskCodeMatch ? [taskCodeMatch] : [])];
    const taskWhere: Prisma.WorkItemWhereInput = { AND: [taskScope, { OR: [{ title: contains }, ...taskExact] }] };
    const taskSelect = {
      id: true,
      title: true,
      taskNumber: true,
      taskCode: true,
      spaceId: true,
      space: { select: { key: true, name: true } },
      workItemType: { select: { name: true } },
    } satisfies Prisma.WorkItemSelect;
    type TaskRow = Prisma.WorkItemGetPayload<{ select: typeof taskSelect }>;
    const tasks: GroupQuery<TaskRow> = {
      rows: () => db.workItem.findMany({ where: taskWhere, select: taskSelect, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT }),
      exactRows: taskExact.length ? () => db.workItem.findMany({ where: { AND: [taskScope, { OR: taskExact }] }, select: taskSelect, take: 1 }) : null,
      count: () => db.workItem.count({ where: taskWhere }),
      toHit: (t) => {
        const oldCode = taskCode(t.space?.key, t.taskNumber) || null;
        return {
          id: t.id,
          title: t.title,
          code: t.taskCode,
          oldCode,
          meta: [t.workItemType?.name, t.space?.name].filter(Boolean).join(" · ") || null,
          href: workItemHref(t.spaceId ?? "", t.id),
          exact: isExactCodeMatch(q, [oldCode, t.taskCode]) || (!!taskCodeQ && taskCodeQ === t.taskCode),
        };
      },
    };

    const groups = await Promise.all([
      runGroup("customer", q, customers),
      runGroup("deal", q, deals),
      runGroup("project", q, projects),
      runGroup("task", q, tasks),
    ]);
    return { query: q, groups: orderSearchGroups(groups) };
  } catch (err) {
    console.error("[global-search] lỗi tìm", { admin: isSystemAdmin(session), err });
    throw new ActionError(SEARCH_ERROR);
  }
}
