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
import { displayCode, legacyCode } from "@/lib/work-item-task-code";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { isTaskOverdue } from "@/lib/projects/project-code-model";
import { projectIssuedFrom } from "@/lib/projects/project-tabs";
import { loadProjectMoney, viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { contractValueOf } from "@/lib/crm/customer-overview-model";
import { loadProjectFinance, type CustomerFinance } from "@/lib/finance/customer-finance";
import { canIssueProjects, canViewAnnexes, issueHooks } from "@/lib/annexes/annex-server";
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
  renewAnnexProblem,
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
  /** Phụ lục đã cấp PRJ (PRJ cấp từ phụ lục). */
  annex: { id: string; number: string } | null;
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
      code: displayCode(t, legacyCode(t.space?.key, t.taskNumber)),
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
  files: AnnexFileRow[];
  finance: CustomerFinance;
}

/** Chỉ người xem được phụ lục (CEO / Finance — annexCan "view"); người khác → null (khung OGS-216 đã ẩn tab). */
export async function loadClientAnnexFiles(session: AuthSession, projectId: string): Promise<ClientAnnexFilesData | null> {
  if (!(await canViewAnnexes(session))) return null;
  const annexSelect = {
    number: true,
    signedFileUrl: true,
    signedAt: true,
    quote: { select: { version: true, fileUrl: true, ceoApprovedAt: true, confirmation: { select: { evidenceUrl: true, confirmedAt: true } } } },
  } as const;
  const [row, contracts, finance] = await Promise.all([
    db.spaceProject.findUnique({ where: { id: projectId }, select: { annex: { select: annexSelect }, issuedAnnex: { select: annexSelect }, contractId: true } }),
    db.finContract.findMany({
      where: { OR: [{ projectId }, { issuedProject: { id: projectId } }] },
      select: { id: true, code: true, title: true, signedFileUrl: true, docUrl: true, signedAt: true, signedDate: true },
      orderBy: { code: "asc" },
    }),
    loadProjectFinance(session.user.id, projectId),
  ]);
  const a = row?.annex ?? row?.issuedAnnex ?? null;
  const vn = (d: Date | null | undefined) => (d ? vnYmd(d) : null);
  const files = annexFileRows({
    annex: a
      ? {
          number: a.number,
          signedFileUrl: a.signedFileUrl,
          signedDate: vn(a.signedAt),
          quote: a.quote
            ? {
                version: a.quote.version,
                fileUrl: a.quote.fileUrl,
                approvedDate: vn(a.quote.ceoApprovedAt),
                confirmation: a.quote.confirmation ? { evidenceUrl: a.quote.confirmation.evidenceUrl, confirmedDate: vn(a.quote.confirmation.confirmedAt) } : null,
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
  return { files, finance };
}

// ---------- Đóng / Gia hạn (W21, form W20) ----------

async function assertCanManage(session: AuthSession): Promise<void> {
  if (!(await canIssueProjects(session))) throw lifecycleError(PROJECT_LIFECYCLE_MSG.forbidden, 403);
}

async function roleNameOf(userId: string): Promise<string> {
  const rows = await db.userRoleAssignment.findMany({ where: { userId }, select: { role: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => r.role.name).join(", ");
}

export interface LifecycleAnnexOption {
  id: string;
  number: string;
  signedFileUrl: string;
  signedAt: string | null;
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
  annexes: LifecycleAnnexOption[];
  services: { serviceId: string; picUserId: string | null }[];
  serviceOptions: { id: string; name: string }[];
  people: { id: string; name: string }[];
}

const ANNEX_OPTIONS_MAX = 200;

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
      annexes: [],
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
  const [openTasks, annexes, services, serviceOptions, people] = await Promise.all([
    epicIds.length ? db.workItem.count({ where: { AND: [IN_DELIVERY, visibleWorkWhere(), { parentId: { in: epicIds }, status: { notIn: ["DONE", "CANCELLED"] } }] } }) : 0,
    db.annex.findMany({
      where: {
        status: "SIGNED",
        projectId: null,
        signedFileUrl: { not: null },
        ...(facts.brandId ? { brandId: facts.brandId } : {}),
        ...(facts.customerId ? { clientId: facts.customerId } : {}),
      },
      select: { id: true, number: true, status: true, signedFileUrl: true, signedAt: true, projectId: true, clientId: true, brandId: true },
      orderBy: { signedAt: "desc" },
      take: ANNEX_OPTIONS_MAX,
    }),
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
    annexes: annexes
      .filter((a) => renewAnnexProblem(facts, { ...a, status: a.status as string }) === null)
      .map((a) => ({ id: a.id, number: a.number, signedFileUrl: a.signedFileUrl as string, signedAt: a.signedAt ? a.signedAt.toISOString() : null })),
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

/** POST /projects/<id>/renew { annex_id, start_date?, end_date?, services } — cấp PRJ mới nối PRJ cũ. */
export async function renewClientProjectFor(session: AuthSession, projectId: unknown, body: Record<string, unknown>) {
  await assertCanManage(session);
  if (!isId(projectId)) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  const parsed = parseRenewBody(body);
  if ("error" in parsed) throw lifecycleError(parsed.error, parsed.error === PROJECT_LIFECYCLE_MSG.bodyInvalid ? 400 : 422);
  const { hooks, finish } = issueHooks(session);
  const outcome = await renewClientProject(db, { projectId, userId: session.user.id, renew: parsed.value }, hooks);
  await finish();
  const created = await db.spaceProject.findUnique({ where: { id: outcome.projectId }, select: { id: true, spaceId: true, name: true, projectCode: true, contractStatus: true } });
  if (!created) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  refresh(created.spaceId, outcome.predecessorId);
  revalidatePath(`/finance/annexes/${parsed.value.annexId}`);
  return {
    project: { id: created.id, space_id: created.spaceId, name: created.name, code: created.projectCode, contract_status: created.contractStatus },
    predecessor_project_id: outcome.predecessorId,
    services: outcome.services,
    attached_tasks: outcome.attachedTasks,
  };
}
