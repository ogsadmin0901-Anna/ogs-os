import "server-only";
import { waitingOfRow } from "@/lib/work-waiting-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { IN_DELIVERY } from "@/lib/intake";
import { effectiveDeadline } from "@/lib/crm/customer-work-model";
import { displayCode } from "@/lib/work-item-task-code";
import { vnYmd } from "@/lib/calendar-time";
import { growthSourceOf } from "@/lib/crm/growth-source-model";
import { workAreaWhere, type ClientRow } from "@/lib/crm/clients-screen-model";
import type { WorkAreaValue } from "@/lib/tasks/task-area-model";
import type { TreeBrand, TreeProject, TreeTask, WorkTreeData } from "@/lib/crm/clients-work-tree-model";
import { loadTaskRowFlags } from "@/lib/task-row/task-row-server";
import { dueTimeOf } from "@/lib/work-item-deadline-model";

// OGS-247 — dữ liệu cây việc của tab "Danh mục việc" và "Vận hành thương mại" (màn Khách hàng V6.3) cho 1 hay nhiều khách. Server-only, KHÔNG
// "use server". Mở rộng cách đọc của tab Danh mục việc OGS-210 (src/actions/crm-customer-work-catalog.ts) cho nhiều khách:
//  - Khách: chỉ các khách trong `rows` (đã lọc theo phạm vi vai — loadClientRows). Khách ngoài phạm vi không bao giờ được đọc.
//  - Nhãn: CustomerBrand (chưa ẩn) của các khách đó. Dự án: gắn khách / cấp từ phụ lục của khách, chỉ dự án người xem đọc được.
//  - Việc: gắn khách HOẶC có nhãn của khách HOẶC thuộc dự án của khách (đã vào làm); luôn AND readableWorkItemWhere. Việc con đi theo việc cha.
//  - Nguồn tăng trưởng đọc từ work_item.source_of_growth (growthSourceOf).
// Không có tiền trong cây — cùng dữ liệu cho mọi vai (CEO / Finance mọi khách, Manager / Staff khách đội mình).
// OGS-356: tab Công việc chỉ lấy việc thuộc khối việc của vai (opts.areas — clientsWorkAreas: CEO mọi khối, Quản lý / Staff khối Client,
// Tài chính khối FIN); lọc ngay trong truy vấn, việc khối khác không bao giờ được đọc.

const PROJECT_MAX = 1000;
const TASK_MAX = 1500;
const LIVE_MAX = 300;

const PERSON = { select: { id: true, name: true } } as const;
const ANNEX_REF = { select: { brandId: true, clientId: true } } as const;

const TASK_SELECT = {
  id: true,
  title: true,
  taskNumber: true,
  taskCode: true,
  status: true,
  priority: true,
  deadline: true,
  deadlineAt: true,
  rolloverCount: true,
  spaceId: true,
  reporterId: true,
  area: true,
  workItemType: { select: { name: true } },
  space: { select: { key: true } },
  assignee: PERSON,
  brandId: true,
  sourceOfGrowth: true,
  // OGS-311: "Đang chờ" (nhãn trên dòng việc dùng chung).
  waitingForUserId: true,
  waitingForName: true,
  waitingWhat: true,
  waitingFollowUpDate: true,
  waitingForUser: { select: { name: true } },
  crmCustomerLinks: { select: { customerId: true } },
  parent: { select: { projectGroup: { select: { projectId: true } } } },
  subtasks: {
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, status: true, priority: true, deadline: true, rolloverCount: true, reporterId: true, assignee: PERSON },
  },
} satisfies Prisma.WorkItemSelect;

const ymdOrNull = (d: Date | null) => (d ? vnYmd(d) : null);
/** Cột @db.Date đọc ra UTC-midnight của đúng ngày lịch. */
const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export interface ClientsWorkTree extends WorkTreeData {
  /** Ca live (Lịch Livestream — tab Livestream): ca gắn các việc trong cây. */
  liveShifts: LiveShiftRow[];
}

export interface LiveShiftRow {
  id: string;
  /** "YYYY-MM-DD" giờ VN. */
  day: string;
  /** "HH:mm–HH:mm" giờ VN. */
  time: string;
  brandName: string | null;
  pic: { id: string; name: string } | null;
  title: string;
}

/** Cây việc của các khách `customerIds` (đều phải nằm trong `rows`). */
export async function loadClientsWorkTree(
  session: AuthSession,
  rows: readonly ClientRow[],
  customerIds: readonly string[],
  opts: { withLive?: boolean; areas?: readonly WorkAreaValue[] | null } = {},
): Promise<ClientsWorkTree> {
  const inScope = new Map(rows.map((r) => [r.id, r]));
  const ids = customerIds.filter((id) => inScope.has(id));
  if (ids.length === 0) return { brands: [], projects: [], tasks: [], truncated: false, liveShifts: [] };
  const idSet = new Set(ids);
  const projectWhere = await readableProjectWhere(session);

  const [brandRows, projectRows] = await Promise.all([
    db.customerBrand.findMany({ where: { customerId: { in: ids }, archivedAt: null }, select: { id: true, name: true, customerId: true } }),
    db.spaceProject.findMany({
      where: {
        AND: [
          projectWhere,
          {
            OR: [
              { crmCustomerLinks: { some: { customerId: { in: ids } } } },
              { annex: { is: { clientId: { in: ids } } } },
              { issuedAnnex: { is: { clientId: { in: ids } } } },
            ],
          },
        ],
      },
      select: {
        id: true,
        name: true,
        projectCode: true,
        brand: { select: { id: true, customerId: true } },
        annex: ANNEX_REF,
        issuedAnnex: ANNEX_REF,
        crmCustomerLinks: { where: { customerId: { in: ids } }, select: { customerId: true }, take: 1 },
      },
      take: PROJECT_MAX,
    }),
  ]);
  const brands: TreeBrand[] = brandRows.map((b) => ({ id: b.id, name: b.name, customerId: b.customerId, customerName: inScope.get(b.customerId)!.name }));
  const brandIds = brands.map((b) => b.id);
  const brandCustomer = new Map(brands.map((b) => [b.id, b.customerId]));
  // Nhãn của dự án: nhãn lưu ở PRJ (OGS-218) → nhãn theo phụ lục; chỉ nhãn của các khách đang xem.
  const projectBrand = (p: (typeof projectRows)[number]): string | null => {
    if (p.brand) return idSet.has(p.brand.customerId) ? p.brand.id : null;
    for (const a of [p.annex, p.issuedAnnex]) if (a && idSet.has(a.clientId)) return a.brandId;
    return null;
  };
  const projectCustomer = new Map<string, string | null>();
  const projects: TreeProject[] = projectRows.map((p) => {
    const brandId = projectBrand(p);
    projectCustomer.set(p.id, p.crmCustomerLinks[0]?.customerId ?? (brandId ? (brandCustomer.get(brandId) ?? null) : null));
    return { id: p.id, code: p.projectCode, name: p.name, brandId };
  });
  const projectIds = projects.map((p) => p.id);

  const taskOr: Prisma.WorkItemWhereInput[] = [{ crmCustomerLinks: { some: { customerId: { in: ids } } } }];
  if (brandIds.length > 0) taskOr.push({ brandId: { in: brandIds } });
  if (projectIds.length > 0) taskOr.push({ AND: [IN_DELIVERY, { parent: { projectGroup: { projectId: { in: projectIds } } } }] });
  const areaWhere: Prisma.WorkItemWhereInput = opts.areas ? workAreaWhere(opts.areas) : {};
  const taskRows = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), areaWhere, { OR: taskOr }] },
    select: TASK_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: TASK_MAX + 1,
  });
  const truncated = taskRows.length > TASK_MAX;
  const kept = truncated ? taskRows.slice(0, TASK_MAX) : taskRows;
  const knownProjects = new Set(projectIds);
  const brandSet = new Set(brandIds);
  // OGS-306: cờ Lưu trữ (riêng người xem) + Xoá cho mọi việc / việc con của danh sách trong 1 lượt (dòng việc dùng chung).
  const flags = await loadTaskRowFlags(
    session,
    kept.map((r) => ({
      id: r.id,
      spaceId: r.spaceId ?? "",
      reporterId: r.reporterId,
      assigneeId: r.assignee?.id ?? null,
      typeName: r.workItemType?.name ?? null,
      area: r.area,
    })),
    kept.flatMap((r) =>
      r.subtasks.map((s) => ({ id: s.id, spaceId: r.spaceId ?? "", reporterId: s.reporterId, assigneeId: s.assignee?.id ?? null, area: r.area })),
    ),
  );

  const tasks: TreeTask[] = kept.map((r) => {
    const code = displayCode(r);
    const rawProject = r.parent?.projectGroup?.projectId ?? null;
    const projectId = rawProject && knownProjects.has(rawProject) ? rawProject : null;
    const brandId = r.brandId && brandSet.has(r.brandId) ? r.brandId : null;
    const linked = r.crmCustomerLinks.find((l) => idSet.has(l.customerId))?.customerId ?? null;
    return {
      id: r.id,
      code,
      title: r.title,
      spaceId: r.spaceId ?? "",
      status: r.status,
      assignee: r.assignee,
      due: ymdOrNull(effectiveDeadline(r)),
      customerId: linked ?? (brandId ? (brandCustomer.get(brandId) ?? null) : null) ?? (projectId ? (projectCustomer.get(projectId) ?? null) : null),
      projectId,
      brandId,
      source: growthSourceOf(r.sourceOfGrowth),
      priority: r.priority,
      deadlineTime: r.deadlineAt ? dueTimeOf(r.deadlineAt) : null,
      typeName: r.workItemType?.name ?? null,
      archived: flags.archived.items.has(r.id),
      canDelete: flags.deletable.items.has(r.id),
      rolloverCount: r.rolloverCount,
      waiting: waitingOfRow(r),
      subtasks: r.subtasks.map((s, i) => ({
        id: s.id,
        code: code ? `${code}.${i + 1}` : "",
        title: s.title,
        status: s.status,
        assignee: s.assignee,
        due: dateOnly(s.deadline),
        priority: s.priority,
        archived: flags.archived.subtasks.has(s.id),
        canDelete: flags.deletable.subtasks.has(s.id),
        rolloverCount: s.rolloverCount,
      })),
    };
  });

  const liveShifts = opts.withLive ? await loadLiveShifts(tasks, brands) : [];
  return { brands, projects, tasks, truncated, liveShifts };
}

const HM = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

/** Ca live (time_block.isLiveShift) gắn các việc Livestream trong cây — bảng "Lịch Livestream". */
async function loadLiveShifts(tasks: readonly TreeTask[], brands: readonly TreeBrand[]): Promise<LiveShiftRow[]> {
  const live = tasks.filter((t) => t.source === "livestream");
  if (live.length === 0) return [];
  const taskById = new Map(live.map((t) => [t.id, t]));
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const rows = await db.timeBlock.findMany({
    where: { isLiveShift: true, workItemId: { in: live.map((t) => t.id) } },
    select: { id: true, title: true, startAt: true, endAt: true, workItemId: true, user: PERSON },
    orderBy: { startAt: "asc" },
    take: LIVE_MAX,
  });
  return rows.map((r) => {
    const task = r.workItemId ? taskById.get(r.workItemId) : undefined;
    return {
      id: r.id,
      day: vnYmd(r.startAt),
      time: `${HM.format(r.startAt)}–${HM.format(r.endAt)}`,
      brandName: task?.brandId ? (brandName.get(task.brandId) ?? null) : null,
      pic: r.user,
      title: r.title,
    };
  });
}
