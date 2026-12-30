import "server-only";
import { waitingOfRow } from "@/lib/work-waiting-model";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { readableWorkItemWhere } from "@/lib/authz";
import { IN_DELIVERY } from "@/lib/intake";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { vnToday, vnYmd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import { displayCode } from "@/lib/work-item-task-code";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { isTaskOverdue } from "@/lib/projects/project-code-model";
import { projectIssuedFrom } from "@/lib/projects/project-tabs";
import { loadProjectMoney, viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { contractValueOf } from "@/lib/crm/customer-overview-model";
import { loadProjectFinance, type CustomerFinance } from "@/lib/finance/customer-finance";
import { canIssueProjects, issueHooks, projectAnnexAccessFor, projectAnnexDetailFor, type AnnexDetailView, type ProjectAnnexAccess } from "@/lib/annexes/annex-server";
import { appendixTaskHook } from "@/lib/quotes/quote-server";
import { approvedQuoteOfBrand, finishQuoteIssue, type ApprovedQuoteOption } from "@/lib/projects/project-issue-server";
import { projectIssueError } from "@/lib/projects/project-issue-model";
import {
  PROJECT_LIFECYCLE_MSG,
  acceptanceSummary,
  annexFileRows,
  closeDecision,
  copiedServices,
  daysRunning,
  flattenTaskRows,
  lifecycleError,
  outstandingOf,
  parseRenewBody,
  serviceTaskCounts,
  type AcceptanceEntry,
  type AnnexFileRow,
  type ClientTaskRow,
} from "@/lib/projects/client-project-model";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import { itemDue, loadTaskRowFlags, ymdOfDate } from "@/lib/task-row/task-row-server";
import { closeClientProject, projectBrandCustomer, readProjectServices, renewClientProject } from "@/lib/projects/client-project-store";

// OGS-212 — lớp máy chủ của trang Dự án khách (4 tab W26) + Đóng / Gia hạn (W21, form W20). Server-only, KHÔNG "use server".
// Đọc: nơi gọi (trang dự án) đã kiểm người xem xem được dự án (getProjectDetail — OGS-174); ở đây chỉ cắt tiền theo quyền money.collected.view
// (OGS-170 — không có quyền thì KHÔNG trả Đã thu / Còn phải thu / Ngân sách / Giá trị dịch vụ / Chi tiết số liệu) và kiểm quyền xem phụ lục cho
// tab Phụ lục & file (annexCan "view" — khung OGS-216). Ghi (Đóng / Gia hạn): đúng quyền Cấp PRJ (annexCan "issue-project": CEO, Finance) →
// không có quyền 403. Dùng chung cho server action (src/actions/finance-projects.ts) và API /api/v1/projects/<id>/close|renew.

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const TASKS_MAX = 3000;

export interface ClientPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface ProjectLinkRef {
  id: string;
  spaceId: string;
  name: string;
  projectCode: string | null;
}

// ---------- Đầu trang + quyền ----------

export interface ClientProjectHead {
  customer: { id: string; name: string; spaceId: string } | null;
  brand: { id: string; name: string } | null;
  /** Phụ lục của PRJ (cấp từ phụ lục cũ, hoặc phụ lục theo dõi của PRJ cấp theo báo giá — số có thể trống). */
  annex: { id: string; number: string | null } | null;
  /** Hợp đồng đã cấp PRJ (PRJ cấp từ hợp đồng). */
  contract: { id: string; code: string; title: string } | null;
  contractStatus: string | null;
  predecessor: ProjectLinkRef | null;
  successor: ProjectLinkRef | null;
  /** CEO / Finance (quyền Cấp PRJ): thấy nút Đóng / gia hạn. */
  canManage: boolean;
  /** money.collected.view (OGS-170). */
  canSeeMoney: boolean;
  startDate: string | null;
  endDate: string | null;
  owner: ClientPerson | null;
  approvedBudget: number | null;
}

const LINK_SELECT = { select: { id: true, spaceId: true, name: true, projectCode: true } } as const;

export async function loadClientProjectHead(session: AuthSession, projectId: string): Promise<ClientProjectHead | null> {
  const [row, canManage, canSeeMoney] = await Promise.all([
    db.spaceProject.findUnique({
      where: { id: projectId },
      select: {
        contractStatus: true,
        startDate: true,
        endDate: true,
        approvedBudget: true,
        owner: PERSON,
        annexId: true,
        contractId: true,
        brand: { select: { id: true, name: true } },
        annex: { select: { id: true, number: true, brand: { select: { id: true, name: true } }, client: { select: { id: true, name: true, spaceId: true } } } },
        issuedAnnex: { select: { id: true, number: true, brand: { select: { id: true, name: true } }, client: { select: { id: true, name: true, spaceId: true } } } },
        contract: { select: { id: true, code: true, title: true } },
        predecessorProject: LINK_SELECT,
        successorProject: LINK_SELECT,
        crmCustomerLinks: { select: { customer: { select: { id: true, name: true, spaceId: true } } }, orderBy: [{ createdAt: "asc" }, { customerId: "asc" }], take: 1 },
      },
    }),
    canIssueProjects(session),
    viewerCanSeeMoney(session.user.id),
  ]);
  if (!row || !projectIssuedFrom({ annexId: row.annexId, contractId: row.contractId, issuedAnnexId: row.issuedAnnex?.id ?? null })) return null;
  const annex = row.annex ?? row.issuedAnnex;
  return {
    customer: row.crmCustomerLinks[0]?.customer ?? annex?.client ?? null,
    // OGS-218: Nhãn lưu ở dự án (PRJ cấp từ hợp đồng cũng có); dự án cũ trống → Nhãn của phụ lục.
    brand: row.brand ?? annex?.brand ?? null,
    annex: annex ? { id: annex.id, number: annex.number } : null,
    contract: row.contract,
    contractStatus: row.contractStatus,
    predecessor: row.predecessorProject,
    successor: row.successorProject,
    canManage,
    canSeeMoney,
    startDate: row.startDate ? row.startDate.toISOString().slice(0, 10) : null,
    endDate: row.endDate ? row.endDate.toISOString().slice(0, 10) : null,
    owner: row.owner,
    // Ngân sách = approvedBudget (OGS-170) — chỉ người xem được tiền.
    approvedBudget: canSeeMoney ? row.approvedBudget : null,
  };
}

// ---------- Tab Tổng quan ----------

export interface ClientOverviewData {
  /** Giá trị HĐ (chưa VAT, bỏ HĐ Hủy) — ai xem được dự án đều thấy (OGS-170). */
  contractValue: number;
  /** Chỉ người có quyền xem tiền — không có quyền thì KHÔNG có khoá. */
  received?: number;
  outstanding?: number;
  daysRunning: number | null;
  acceptance: AcceptanceEntry[];
  /** Chi tiết số liệu (hợp đồng / hóa đơn của PRJ) — chỉ người xem được tiền. */
  finance: CustomerFinance | null;
}

export async function loadClientOverview(session: AuthSession, projectId: string, head: ClientProjectHead): Promise<ClientOverviewData> {
  const [money, epics, finance] = await Promise.all([
    loadProjectMoney([projectId]),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), visibleWorkWhere(), { projectGroup: { projectId } }, { workItemType: { name: EPIC_TYPE_NAME } }] },
      select: { deliveryDate: true, acceptanceDate: true, acceptanceDocUrl: true },
    }),
    head.canSeeMoney ? loadProjectFinance(session.user.id, projectId) : Promise.resolve(null),
  ]);
  const m = money.get(projectId);
  const contractValue = m ? contractValueOf(m.contracts) : 0;
  const received = m?.received ?? 0;
  const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    contractValue,
    ...(head.canSeeMoney ? { received, outstanding: outstandingOf(contractValue, received) } : {}),
    daysRunning: daysRunning(head.startDate, vnToday()),
    acceptance: acceptanceSummary(epics.map((e) => ({ deliveryDate: ymd(e.deliveryDate), acceptanceDate: ymd(e.acceptanceDate), acceptanceDocUrl: e.acceptanceDocUrl }))),
    finance,
  };
}

// ---------- Việc của dự án (tab Dịch vụ + Việc) ----------

async function projectTasks(session: AuthSession, projectId: string) {
  const readable = readableWorkItemWhere(session);
  const epics = await db.workItem.findMany({
    where: { AND: [readable, visibleWorkWhere(), { projectGroup: { projectId } }, { workItemType: { name: EPIC_TYPE_NAME } }] },
    select: { id: true },
  });
  if (epics.length === 0) return [];
  return db.workItem.findMany({
    where: { AND: [readable, visibleWorkWhere(), IN_DELIVERY, { parentId: { in: epics.map((e) => e.id) } }] },
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      spaceId: true,
      taskCode: true,
      taskNumber: true,
      deadline: true,
      deadlineAt: true,
      rolloverCount: true,
      reporterId: true,
      area: true,
      workItemType: { select: { name: true } },
      serviceId: true,
      service: { select: { name: true } },
      assignee: PERSON,
      space: { select: { key: true } },
      // OGS-311: "Đang chờ" (nhãn trên dòng việc dùng chung).
      waitingForUserId: true,
      waitingForName: true,
      waitingWhat: true,
      waitingFollowUpDate: true,
      waitingForUser: { select: { name: true } },
      subtasks: {
        select: { id: true, title: true, status: true, priority: true, deadline: true, rolloverCount: true, reporterId: true, assignee: PERSON },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: TASKS_MAX,
  });
}

export interface ClientServiceRow {
  key: string;
  serviceName: string;
  pic: ClientPerson | null;
  open: number;
  overdue: number;
  /** Chỉ người có quyền xem tiền — không có quyền thì KHÔNG có khoá. */
  value?: number | null;
}

export async function loadClientServices(session: AuthSession, projectId: string, head: ClientProjectHead): Promise<ClientServiceRow[]> {
  const [services, tasks] = await Promise.all([readProjectServices(db, projectId), projectTasks(session, projectId)]);
  const now = new Date();
  const counts = serviceTaskCounts(tasks.map((t) => ({ serviceId: t.serviceId, open: !isClosedStatus(t.status), overdue: isTaskOverdue(t, now) })));
  return services.map((s) => {
    const c = counts.get(s.serviceId) ?? { open: 0, overdue: 0 };
    const row: ClientServiceRow = { key: s.id ?? `service-${s.serviceId}`, serviceName: s.serviceName, pic: s.pic, open: c.open, overdue: c.overdue };
    return head.canSeeMoney ? { ...row, value: s.value } : row;
  });
}

/** OGS-306: dòng bảng Việc + phần của dòng việc dùng chung (ưu tiên, hạn, loại việc, đã lưu trữ — riêng người xem, hiện Xoá). */
export type ClientTaskItem = ClientTaskRow<ClientPerson> &
  Pick<TaskRowItem, "kind" | "priority" | "deadline" | "deadlineTime" | "deadlineFromParent" | "typeName" | "archived" | "canDelete" | "rolloverCount" | "waiting">;

export interface ClientTasksData {
  rows: ClientTaskItem[];
  /** Điền sẵn hộp Tạo việc: Clients + khách + Nhãn + PRJ. */
  prefill: { spaceId: string; customerId: string; brandId: string | null; projectId: string } | null;
}

export async function loadClientTasks(session: AuthSession, projectId: string, head: ClientProjectHead): Promise<ClientTasksData> {
  const tasks = await projectTasks(session, projectId);
  const flags = await loadTaskRowFlags(
    session,
    tasks.map((t) => ({
      id: t.id,
      spaceId: t.spaceId ?? "",
      reporterId: t.reporterId,
      assigneeId: t.assignee?.id ?? null,
      typeName: t.workItemType?.name ?? null,
      area: t.area,
    })),
    tasks.flatMap((t) => t.subtasks.map((s) => ({ id: s.id, spaceId: t.spaceId ?? "", reporterId: s.reporterId, assigneeId: s.assignee?.id ?? null, area: t.area }))),
  );
  type Extra = Omit<ClientTaskItem, keyof ClientTaskRow<ClientPerson>>;
  const extras = new Map<string, Extra>();
  for (const t of tasks) {
    const due = itemDue(t);
    extras.set(t.id, {
      kind: "item",
      priority: t.priority,
      ...due,
      deadlineFromParent: false,
      typeName: t.workItemType?.name ?? null,
      archived: flags.archived.items.has(t.id),
      canDelete: flags.deletable.items.has(t.id),
      rolloverCount: t.rolloverCount,
      waiting: waitingOfRow(t),
    });
    for (const s of t.subtasks) {
      // Việc con chưa đặt hạn riêng → theo hạn việc cha (như màn Việc của tôi).
      const own = ymdOfDate(s.deadline);
      extras.set(s.id, {
        kind: "subtask",
        priority: s.priority,
        deadline: own ?? due.deadline,
        deadlineTime: own ? null : due.deadlineTime,
        deadlineFromParent: !own && due.deadline !== null,
        typeName: null,
        archived: flags.archived.subtasks.has(s.id),
        canDelete: flags.deletable.subtasks.has(s.id),
        rolloverCount: s.rolloverCount,
      });
    }
  }
  const flat = flattenTaskRows(
    tasks.map((t) => ({
      id: t.id,
      code: displayCode(t),
      title: t.title,
      status: t.status,
      serviceName: t.service?.name ?? null,
      pic: t.assignee,
      spaceId: t.spaceId,
      subtasks: t.subtasks.map((s) => ({ id: s.id, title: s.title, status: s.status, pic: s.assignee })),
    })),
  );
  const rows = flat.flatMap((r) => {
    const extra = extras.get(r.id);
    return extra ? [{ ...r, ...extra }] : [];
  });
  const prefill = head.customer ? { spaceId: head.customer.spaceId, customerId: head.customer.id, brandId: head.brand?.id ?? null, projectId } : null;
  return { rows, prefill };
}

// ---------- Tab Phụ lục & file ----------

export interface ClientAnnexFilesData {
  /** Bảng file — chỉ CEO / Finance ([] với người chỉ sửa được Project). */
  files: AnnexFileRow[];
  /** Hợp đồng & Thanh toán — null = người xem không phải CEO / Finance (chỉ thấy nhóm Hợp đồng & Phụ lục). */
  finance: CustomerFinance | null;
  /** Nhóm Hợp đồng & Phụ lục (OGS-368) — null = PRJ chưa có phụ lục theo dõi (PRJ cũ cấp từ hợp đồng). */
  annex: AnnexDetailView | null;
}

/**
 * CEO / Finance (annexCan "view"): đủ tab. OGS-368 mục 8: người sửa được Project (không phải CEO / Finance) chỉ thấy nhóm Hợp đồng & Phụ lục
 * (không bảng file, không Hợp đồng & Thanh toán). Người khác → null (khung OGS-216 đã ẩn tab).
 */
export async function loadClientAnnexFiles(session: AuthSession, projectId: string, access?: ProjectAnnexAccess): Promise<ClientAnnexFilesData | null> {
  const can = access ?? (await projectAnnexAccessFor(session, projectId));
  if (!can.annexGroup) return null;
  if (!can.finance) return { files: [], finance: null, annex: await projectAnnexDetailFor(session, projectId, can) };
  const annexSelect = {
    number: true,
    signedFileUrl: true,
    signedAt: true,
    signedDate: true,
    quote: { select: { version: true, fileUrl: true, ceoApprovedAt: true, confirmation: { select: { evidenceUrl: true, confirmedAt: true } } } },
  } as const;
  const [row, contracts, finance, annex] = await Promise.all([
    db.spaceProject.findUnique({
      where: { id: projectId },
      select: {
        annex: { select: annexSelect },
        issuedAnnex: { select: annexSelect },
        contractId: true,
        quoteVersion: true,
        customerEmailUrl: true,
        quoteConfirmation: { select: { confirmedAt: true } },
      },
    }),
    db.finContract.findMany({
      where: { OR: [{ projectId }, { issuedProject: { id: projectId } }] },
      select: { id: true, code: true, title: true, signedFileUrl: true, docUrl: true, signedAt: true, signedDate: true },
      orderBy: { code: "asc" },
    }),
    loadProjectFinance(session.user.id, projectId),
    projectAnnexDetailFor(session, projectId, can),
  ]);
  const a = row?.annex ?? row?.issuedAnnex ?? null;
  const vn = (d: Date | null | undefined) => (d ? vnYmd(d) : null);
  const files = annexFileRows({
    annex: a
      ? {
          number: a.number ?? "",
          signedFileUrl: a.signedFileUrl,
          signedDate: a.signedDate ? a.signedDate.toISOString().slice(0, 10) : vn(a.signedAt),
          quote: a.quote
            ? {
                version: a.quote.version,
                fileUrl: a.quote.fileUrl,
                approvedDate: vn(a.quote.ceoApprovedAt),
                // OGS-368: PRJ cấp theo báo giá → bằng chứng = link email khách đồng ý lưu ở PRJ.
                confirmation:
                  row?.customerEmailUrl || a.quote.confirmation
                    ? {
                        evidenceUrl: row?.customerEmailUrl ?? a.quote.confirmation?.evidenceUrl ?? null,
                        confirmedDate: vn(row?.quoteConfirmation?.confirmedAt ?? a.quote.confirmation?.confirmedAt),
                      }
                    : null,
              }
            : null,
        }
      : null,
    contracts: contracts.map((c) => ({
      id: c.id,
      code: c.code,
      title: c.title,
      fileUrl: c.signedFileUrl ?? c.docUrl,
      date: c.signedAt ? vnYmd(c.signedAt) : c.signedDate ? c.signedDate.toISOString().slice(0, 10) : null,
    })),
  });
  return { files, finance, annex };
}

// ---------- Đóng / Gia hạn (W21, form W20) ----------

async function assertCanManage(session: AuthSession): Promise<void> {
  if (!(await canIssueProjects(session))) throw lifecycleError(PROJECT_LIFECYCLE_MSG.forbidden, 403);
}

async function roleNameOf(userId: string): Promise<string> {
  const rows = await db.userRoleAssignment.findMany({ where: { userId }, select: { role: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => r.role.name).join(", ");
}


export interface LifecycleOptions {
  /** false → giao diện hiện "Vai trò {tên} không có quyền tạo PRJ." (máy chủ vẫn chặn khi gọi). */
  canIssue: boolean;
  roleName: string;
  project: ProjectLinkRef;
  customer: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  contractStatus: string | null;
  /** Lý do không đóng được (đã kết thúc / Status khác) — null = đóng được. */
  closeProblem: string | null;
  openTasks: number;
  successor: ProjectLinkRef | null;
  /** Báo giá CEO đã duyệt đúng phiên bản của Nhãn PRJ cũ (OGS-368 — gia hạn đi đúng luật Tạo Project). null = Nhãn chưa có / PRJ chưa có Nhãn. */
  quote: ApprovedQuoteOption | null;
  services: { serviceId: string; picUserId: string | null }[];
  serviceOptions: { id: string; name: string }[];
  people: { id: string; name: string }[];
}

/** Dữ liệu màn W21 + form W20 (mở hộp mới nạp). Không có quyền → chỉ trả canIssue false + tên vai trò. */
export async function lifecycleOptionsFor(session: AuthSession, projectId: unknown): Promise<LifecycleOptions> {
  if (!isId(projectId)) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  const [canIssue, roleName] = await Promise.all([canIssueProjects(session), roleNameOf(session.user.id)]);
  // Không có quyền: chỉ trả tên vai trò cho câu báo — không đọc / lộ thông tin dự án.
  if (!canIssue) {
    return {
      canIssue,
      roleName,
      project: { id: projectId, spaceId: "", name: "", projectCode: null },
      customer: null,
      brand: null,
      contractStatus: null,
      successor: null,
      closeProblem: null,
      openTasks: 0,
      quote: null,
      services: [],
      serviceOptions: [],
      people: [],
    };
  }
  const [row] = await Promise.all([
    db.spaceProject.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        spaceId: true,
        name: true,
        projectCode: true,
        contractStatus: true,
        annexId: true,
        contractId: true,
        brandId: true,
        brand: { select: { id: true, name: true } },
        annex: { select: { brandId: true, clientId: true, brand: { select: { id: true, name: true } } } },
        issuedAnnex: { select: { id: true, brandId: true, clientId: true, brand: { select: { id: true, name: true } } } },
        successorProject: LINK_SELECT,
        crmCustomerLinks: { select: { customerId: true, customer: { select: { id: true, name: true } } }, orderBy: [{ createdAt: "asc" }, { customerId: "asc" }], take: 1 },
        epics: { select: { workItemId: true } },
      },
    }),
  ]);
  if (!row) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  const issuedFrom = projectIssuedFrom({ annexId: row.annexId, contractId: row.contractId, issuedAnnexId: row.issuedAnnex?.id ?? null });
  if (!issuedFrom) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notClient, 422);
  const project = { id: row.id, spaceId: row.spaceId, name: row.name, projectCode: row.projectCode };
  const base = {
    canIssue,
    roleName,
    project,
    customer: row.crmCustomerLinks[0]?.customer ?? null,
    // OGS-218: Nhãn lưu ở dự án; dự án cũ trống → Nhãn của phụ lục.
    brand: row.brand ?? (row.annex ?? row.issuedAnnex)?.brand ?? null,
    contractStatus: row.contractStatus,
    successor: row.successorProject,
  };
  const facts = projectBrandCustomer(row);
  const epicIds = row.epics.map((e) => e.workItemId);
  const [openTasks, quote, services, serviceOptions, people] = await Promise.all([
    epicIds.length ? db.workItem.count({ where: { AND: [IN_DELIVERY, visibleWorkWhere(), { parentId: { in: epicIds }, status: { notIn: ["DONE", "CANCELLED"] } }] } }) : 0,
    facts.brandId ? approvedQuoteOfBrand(session, facts.brandId) : Promise.resolve(null),
    readProjectServices(db, row.id),
    db.crmServiceCategory.findMany({ where: { space: { type: "CRM" } }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.spaceMember.findMany({
      where: { spaceId: row.spaceId, user: { role: { not: "SYSTEM" }, accountStatus: { not: "LOCKED" } } },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  const copied = copiedServices(services.map((s) => ({ serviceId: s.serviceId, picUserId: s.pic?.id ?? null })));
  const keepIds = new Set(copied.map((s) => s.serviceId));
  const decision = closeDecision({ issuedFrom, contractStatus: row.contractStatus });
  return {
    ...base,
    closeProblem: decision.kind === "error" ? decision.message : null,
    openTasks,
    quote,
    services: copied,
    // Dịch vụ đang dùng + dịch vụ đã ngừng nhưng PRJ cũ còn giữ (chép nguyên được).
    serviceOptions: serviceOptions.filter((s) => s.active || keepIds.has(s.id)).map((s) => ({ id: s.id, name: s.name })),
    people: people.map((p) => p.user),
  };
}

function refresh(spaceId: string, projectId: string): void {
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
  revalidatePath(`/spaces/${spaceId}/projects/${projectId}`);
  revalidatePath("/finance", "layout");
}

/** POST /projects/<id>/close — Status HĐ → Đã kết thúc. */
export async function closeClientProjectFor(session: AuthSession, projectId: unknown) {
  await assertCanManage(session);
  if (!isId(projectId)) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  const out = await closeClientProject(db, { projectId, userId: session.user.id });
  refresh(out.spaceId, out.projectId);
  return { project_id: out.projectId, contract_status: out.contractStatus };
}

/**
 * POST /projects/<id>/renew { quote_id, quote_version, email_url, start_date?, end_date?, services } — cấp PRJ mới theo báo giá CEO đã duyệt +
 * link email khách đồng ý (OGS-368 — đúng luật Tạo Project), nối PRJ cũ.
 */
export async function renewClientProjectFor(session: AuthSession, projectId: unknown, body: Record<string, unknown>) {
  await assertCanManage(session);
  if (!isId(projectId)) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  const parsed = parseRenewBody(body);
  if ("error" in parsed) {
    if (parsed.field) throw projectIssueError(parsed.error, 422, parsed.field);
    throw lifecycleError(parsed.error, parsed.error === PROJECT_LIFECYCLE_MSG.bodyInvalid ? 400 : 422);
  }
  const now = new Date();
  const { hooks, finish } = issueHooks(session);
  const appendix = appendixTaskHook(session, now);
  const outcome = await renewClientProject(
    db,
    { projectId, userId: session.user.id, renew: parsed.value, today: vnToday(now), now },
    { ...hooks, createAppendixTask: appendix.create },
  );
  const customer = await db.spaceProject.findUnique({
    where: { id: outcome.projectId },
    select: { crmCustomerLinks: { select: { customer: { select: { id: true, spaceId: true } } }, take: 1 } },
  });
  const created = await finishQuoteIssue({ finishEpic: finish, finishAppendix: appendix.finish }, outcome, customer?.crmCustomerLinks[0]?.customer ?? { id: "", spaceId: "" });
  const old = await db.spaceProject.findUnique({ where: { id: outcome.predecessorId }, select: { spaceId: true } });
  if (old) refresh(old.spaceId, outcome.predecessorId);
  return {
    project: { id: created.project.id, space_id: created.project.space_id, name: created.project.name, code: created.project.code, contract_status: created.project.contract_status },
    predecessor_project_id: outcome.predecessorId,
    services: outcome.services,
    annex_id: created.annex_id,
    appendix_task: created.appendix_task,
    attached_tasks: outcome.attachedTasks,
  };
}
