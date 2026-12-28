"use server";

// Tab "Danh mục việc" của hồ sơ khách (OGS-210 — thay tab Dự án & Việc của OGS-61). CHỈ ĐỌC + mở bản gốc; gắn / gỡ / tạo việc đi qua
// action có sẵn của OGS-61 (src/actions/crm-customer-work.ts — tự kiểm quyền).
// Dữ liệu (không đổi model):
//  - Nhãn: CustomerBrand của khách.
//  - Dự án: gắn khách (crm_customer_project) HOẶC cấp từ phụ lục (Annex) của khách (2 chiều: space_project.annex_id / annexes.project_id)
//    + dự án của việc trong cây; chỉ dự án người xem xem được (readableProjectWhere — Riêng tư / space khác bị bỏ).
//  - Việc: gắn khách (crm_customer_work_item) HOẶC có Nhãn của khách HOẶC thuộc dự án của khách (qua Epic, đã vào làm); luôn AND
//    readableWorkItemWhere (thành viên space + Mức bảo mật + quyền xem theo Không gian OGS-174). Việc con (bảng Subtask) đi theo việc cha.
// Quyền xem tab: như hồ sơ khách (requireSales + phạm vi khách OGS-174). Luật dựng cây / lọc: src/lib/crm/customer-work-catalog-model.ts.

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace, readableWorkItemWhere } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { customerCan } from "@/lib/crm/customer-permissions";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { IN_DELIVERY } from "@/lib/intake";
import { effectiveDeadline } from "@/lib/crm/customer-work-model";
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { projectBrandId, type CatalogBrand, type CatalogData, type CatalogProject, type CatalogTask } from "@/lib/crm/customer-work-catalog-model";

export interface CustomerWorkCatalog extends CatalogData {
  brands: CatalogBrand[];
  projects: CatalogProject[];
  tasks: CatalogTask[];
  /** Gắn / gỡ / tạo việc gắn khách — người xem sửa được khách. */
  canLink: boolean;
  /** Nút "Áp mẫu quy trình" (OGS-131): thành viên Clients có quyền tạo việc. */
  canApplyTemplate: boolean;
  /** Số việc chạm giới hạn đọc (cây có thể thiếu việc cũ). */
  truncated: boolean;
}

/** Giới hạn đọc (đủ cho 1 khách; tránh payload khổng lồ). */
const PROJECT_MAX = 300;
const TASK_MAX = 800;

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const ANNEX_REF = { select: { brandId: true, clientId: true } } as const;

const PROJECT_SELECT = {
  id: true,
  name: true,
  projectCode: true,
  spaceId: true,
  status: true,
  space: { select: { name: true } },
  owner: PERSON,
  brand: { select: { id: true, customerId: true } },
  annex: ANNEX_REF,
  issuedAnnex: ANNEX_REF,
} satisfies Prisma.SpaceProjectSelect;
type ProjectRow = Prisma.SpaceProjectGetPayload<{ select: typeof PROJECT_SELECT }>;

const TASK_SELECT = {
  id: true,
  title: true,
  taskNumber: true,
  taskCode: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  spaceId: true,
  space: { select: { key: true, name: true } },
  assigneeId: true,
  assignee: PERSON,
  brandId: true,
  parent: { select: { projectGroup: { select: { projectId: true } } } },
  subtasks: {
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, status: true, deadline: true, assigneeId: true, assignee: PERSON },
  },
} satisfies Prisma.WorkItemSelect;
type TaskRow = Prisma.WorkItemGetPayload<{ select: typeof TASK_SELECT }>;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

function toProject(p: ProjectRow, customerId: string, linkedIds: ReadonlySet<string>): CatalogProject {
  return {
    id: p.id,
    code: p.projectCode,
    name: p.name,
    spaceId: p.spaceId,
    spaceName: p.space.name,
    status: p.status,
    owner: p.owner,
    brandId: projectBrandId(p, customerId),
    linked: linkedIds.has(p.id),
  };
}

function toTask(row: TaskRow, opts: { readableProjects: ReadonlySet<string>; brandIds: ReadonlySet<string>; linkedIds: ReadonlySet<string> }): CatalogTask {
  const projectId = row.parent?.projectGroup?.projectId ?? null;
  return {
    id: row.id,
    code: displayCode(row),
    // Chỉ để ô tìm của danh mục khớp mã cũ — không hiện ra màn hình (OGS-331).
    legacyCode: legacyCode(row.space?.key, row.taskNumber),
    title: row.title,
    spaceId: row.spaceId ?? "",
    spaceName: row.space?.name ?? "",
    status: row.status,
    assigneeId: row.assigneeId,
    assignee: row.assignee,
    deadline: iso(row.deadline),
    deadlineAt: iso(row.deadlineAt),
    due: iso(effectiveDeadline(row)),
    projectId: projectId && opts.readableProjects.has(projectId) ? projectId : null,
    brandId: row.brandId && opts.brandIds.has(row.brandId) ? row.brandId : null,
    linked: opts.linkedIds.has(row.id),
    subtasks: row.subtasks.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      assigneeId: s.assigneeId,
      assignee: s.assignee,
      deadline: iso(s.deadline),
    })),
  };
}

/** Dữ liệu tab Danh mục việc: Nhãn + dự án + việc (kèm việc con) của khách mà người xem xem được. */
export async function getCustomerWorkCatalog(spaceId: string, customerId: string): Promise<CustomerWorkCatalog> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] },
    select: { id: true, spaceId: true, ownerId: true },
  });
  if (!customer) throw new ActionError("Khách hàng không thuộc space này");
  const session = await requireAuth();
  const [projectWhere, readableTasks] = [await readableProjectWhere(session), readableWorkItemWhere(session)];

  const [brands, projectLinks, taskLinks] = await Promise.all([
    db.customerBrand.findMany({ where: { customerId: customer.id }, select: { id: true, name: true, archivedAt: true }, orderBy: { name: "asc" } }),
    db.crmCustomerProject.findMany({ where: { customerId: customer.id }, select: { projectId: true }, take: PROJECT_MAX }),
    db.crmCustomerWorkItem.findMany({ where: { customerId: customer.id }, select: { workItemId: true }, take: TASK_MAX }),
  ]);
  const brandIds = new Set(brands.map((b) => b.id));
  const linkedProjectIds = new Set(projectLinks.map((l) => l.projectId));
  const linkedTaskIds = new Set(taskLinks.map((l) => l.workItemId));

  const projects = await db.spaceProject.findMany({
    where: {
      AND: [
        projectWhere,
        {
          OR: [
            { crmCustomerLinks: { some: { customerId: customer.id } } },
            { annex: { is: { clientId: customer.id } } },
            { issuedAnnex: { is: { clientId: customer.id } } },
          ],
        },
      ],
    },
    select: PROJECT_SELECT,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: PROJECT_MAX,
  });
  const projectIds = projects.map((p) => p.id);

  const taskOr: Prisma.WorkItemWhereInput[] = [{ crmCustomerLinks: { some: { customerId: customer.id } } }];
  if (brandIds.size > 0) taskOr.push({ brandId: { in: [...brandIds] } });
  if (projectIds.length > 0) taskOr.push({ AND: [IN_DELIVERY, { parent: { projectGroup: { projectId: { in: projectIds } } } }] });
  const taskRows = await db.workItem.findMany({
    where: { AND: [readableTasks, { OR: taskOr }] },
    select: TASK_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: TASK_MAX + 1,
  });
  const truncated = taskRows.length > TASK_MAX;
  const rows = truncated ? taskRows.slice(0, TASK_MAX) : taskRows;

  // Dự án của việc (qua Epic) chưa có trong danh sách (vd việc gắn khách nằm trong dự án không gắn khách) — chỉ dự án xem được.
  const known = new Set(projectIds);
  const extraIds = [...new Set(rows.map((r) => r.parent?.projectGroup?.projectId).filter((pid): pid is string => !!pid && !known.has(pid)))];
  const extra =
    extraIds.length === 0
      ? []
      : await db.spaceProject.findMany({ where: { AND: [projectWhere, { id: { in: extraIds } }] }, select: PROJECT_SELECT, orderBy: [{ name: "asc" }, { id: "asc" }] });
  const allProjects = [...projects, ...extra];
  const readableProjects = new Set(allProjects.map((p) => p.id));

  return {
    brands: brands.map((b) => ({ id: b.id, name: b.name, archived: b.archivedAt !== null })),
    projects: allProjects.map((p) => toProject(p, customer.id, linkedProjectIds)),
    tasks: rows.map((r) => toTask(r, { readableProjects, brandIds, linkedIds: linkedTaskIds })),
    canLink: customerCan(access.hasSpace, access.userId, customer.ownerId).edit,
    canApplyTemplate: await canAccessSpace(session, customer.spaceId, "create"),
    truncated,
  };
}
