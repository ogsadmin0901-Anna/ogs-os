import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import {
  getSpaceAccess,
  isId,
  readableWorkItemWhere,
  type AuthzSession,
  type SpaceAccessInfo,
} from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { AI_LABEL_PREFIX, currentAiState } from "@/lib/agent/pipeline";
import { isPlanStarted, STUCK_ACTIVITY_ARGS, stuckFromOf } from "@/lib/agent/direct-assign";
import { checkTargetDrops, checkTargetWrite, type PlanItemFacts, type PlanProjectRef } from "@/lib/agent/plan-scope";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { canBotMovePlan, isPlanStatus, PLAN_STATUSES, toPlanStatus, type PlanStatus } from "@/lib/projects/plan";
import { planItemOrigin, toPlanItemState } from "@/lib/projects/plan-item";
import { canEditOwned } from "@/lib/projects/model";
import { canAssignPlanner } from "@/lib/projects/plan-file-rules";
import type { PlanSheet } from "@/lib/projects/plan-file";
import { applyProjectTargets, targetRowsSchema } from "@/lib/projects/targets-write";
import { unknownProjectTargetIds } from "@/lib/projects/work-item-targets";
import { parseInput } from "@/lib/validations/goal";
import { notifyPlanProposals } from "@/lib/waiting/waiting-notify";
import { canViewProjectRow, projectViewSelect, readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE, toProjectVisibility } from "@/lib/projects/project-visibility";
import { canViewCustomerProject, customerProjectViewWhere } from "@/lib/tasks/work-view-model";

// Dự án cho agent (/api/agent/v1/projects): Agent PO đọc dự án chọn mình ở ô "Agent lên plan" (plannerId — PIC là người) + chỉ tiêu (đọc; ghi chỉ tiêu chỉ qua PUT /projects/<id>/targets khi plan đang lên), File plan (GET /projects/<id>/plan-file), lên plan
// (Epic + US qua POST / PATCH /tasks — lib/agent/task-write.ts) rồi nộp plan (POST /projects/<id>/plan). Quyền như người thật: bot phải
// xem được space của dự án (getSpaceAccess), việc chỉ trả cái bot xem được (readableWorkItemWhere). Duyệt từng việc PO đề xuất chỉ người
// làm trên web (lib/projects/plan-item.ts) — mỗi Epic / US trả planState / planNote / origin.

export const PROJECT_NOT_FOUND = "Dự án không tồn tại";
/** Khớp GROUPS_MAX của actions/projects.ts (linkProjectEpic cũng chặn — kiểm trước để không sinh Epic mồ côi). */
export const PROJECT_EPICS_MAX = 30;
const LIST_MAX = 100;
const STORIES_MAX = 1000;

const PROJECT_SELECT = {
  id: true,
  spaceId: true,
  name: true,
  ownerId: true,
  plannerId: true,
  createdById: true,
  productId: true,
  planStatus: true,
} satisfies Prisma.SpaceProjectSelect;

/** Dự án đã kiểm bot xem được — dùng cả cho luật phạm vi (PlanProjectRef) lẫn khi tạo Epic. */
export interface AgentProject extends PlanProjectRef {
  spaceId: string;
  ownerId: string | null;
  productId: string | null;
  createdById: string | null;
}

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

function toAgentProject(row: Prisma.SpaceProjectGetPayload<{ select: typeof PROJECT_SELECT }>): AgentProject {
  return { ...row, planStatus: toPlanStatus(row.planStatus) };
}

function projectUrl(spaceId: string, id: string): string {
  const path = `/spaces/${spaceId}/projects/${id}`;
  const root = process.env.NEXTAUTH_URL?.trim().replace(/\/+$/, "");
  return root ? `${root}${path}` : path;
}

/** Dự án + quyền của bot trong space của nó. Không có / không xem được space → cùng 1 câu 404. */
export async function loadAgentProject(session: AuthzSession, id: unknown): Promise<{ project: AgentProject; access: SpaceAccessInfo }> {
  if (!isId(id)) throw new AgentApiError(404, PROJECT_NOT_FOUND);
  const found = await db.spaceProject.findUnique({
    where: { id },
    select: { ...PROJECT_SELECT, ...projectViewSelect(session.user.id), crmCustomerLinks: { select: { customer: { select: { ownerId: true, teamId: true } } } } },
  });
  if (!found) throw new AgentApiError(404, PROJECT_NOT_FOUND);
  // OGS-170: dự án gắn khách ngoài phạm vi xem khách của người gọi (team khác / People) → 404 như không có. Không gắn khách → luật cũ.
  if (!canViewCustomerProject(session.user.workScope, found.crmCustomerLinks.map((l) => l.customer))) throw new AgentApiError(404, PROJECT_NOT_FOUND);
  const access = await getSpaceAccess(session, found.spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) throw new AgentApiError(404, PROJECT_NOT_FOUND);
    throw err;
  });
  // Dự án Riêng tư (EXC-1788): bot theo đúng luật của người thường — không có tên / không là PIC, người tạo, Agent lên plan → chặn.
  if (!canViewProjectRow(session, access, found)) throw new AgentApiError(403, PROJECT_PRIVATE_MESSAGE);
  const { visibility, members, crmCustomerLinks, ...row } = found;
  void visibility;
  void members;
  void crmCustomerLinks;
  return { project: toAgentProject(row), access };
}

/** Bot sửa được dự án (gắn Epic, chỉ tiêu của Epic) — như canEditProject của actions/projects.ts: "issue.edit", hoặc edit_own + tạo / PIC. */
export function canEditAgentProject(access: SpaceAccessInfo, botId: string, project: AgentProject): boolean {
  return canEditOwned(access, botId, [project.createdById, project.ownerId, project.plannerId]);
}

/**
 * Dự án của 1 work item nếu nó là Epic gắn dự án (null nếu không). Gọi SAU khi đã kiểm bot xem được item (resolveTaskId) — dự án
 * cùng space với Epic (linkProjectEpic kiểm) nên bot cũng xem được dự án.
 */
export async function projectOfEpic(workItemId: string): Promise<AgentProject | null> {
  const row = await db.workItem.findUnique({
    where: { id: workItemId },
    select: { workItemType: { select: { name: true } }, projectGroup: { select: { project: { select: PROJECT_SELECT } } } },
  });
  if (row?.workItemType?.name !== EPIC_TYPE_NAME || !row.projectGroup) return null;
  return toAgentProject(row.projectGroup.project);
}

export interface PlanItem {
  spaceId: string | null;
  isEpic: boolean;
  project: AgentProject | null;
  /** plan_state + đã vào làm + đang trong dây chuyền agent (luật phạm vi bot — plan-scope.ts). */
  facts: PlanItemFacts;
}

/**
 * Việc + dự án nó thuộc về: Epic gắn dự án → dự án đó; US / Task con trực tiếp của Epic gắn dự án → dự án của Epic. Kèm plan_state,
 * đã vào làm (nhãn ai:spec-san-sang trở đi; việc PO đề xuất còn chờ duyệt / cần sửa mà PO gắn "Cần người" lúc lên plan thì CHƯA —
 * isPlanStarted) và "trong dây chuyền" (có nhãn ai:* hoặc giao bot).
 */
export async function planItemOf(workItemId: string): Promise<PlanItem> {
  const row = await db.workItem.findUnique({
    where: { id: workItemId },
    select: {
      spaceId: true,
      parentId: true,
      planState: true,
      workItemType: { select: { name: true } },
      labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
      activities: STUCK_ACTIVITY_ARGS,
      assignee: { select: { agentTokens: { select: { id: true }, take: 1 } } },
    },
  });
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  const isEpic = row.workItemType?.name === EPIC_TYPE_NAME;
  const project = isEpic ? await projectOfEpic(workItemId) : row.parentId ? await projectOfEpic(row.parentId) : null;
  const aiState = currentAiState(row.labels.map((l) => l.name));
  const planState = toPlanItemState(row.planState);
  const facts: PlanItemFacts = {
    planState,
    started: isPlanStarted({ aiState, planState, stuckFrom: stuckFromOf(row.activities) }),
    pipeline: row.labels.length > 0 || (row.assignee?.agentTokens.length ?? 0) > 0,
  };
  return { spaceId: row.spaceId, isEpic, project, facts };
}

/** Mọi id trong `targetIds` phải là chỉ tiêu của dự án — ngược lại 400 kèm id lạ. */
export async function assertProjectTargets(projectId: string, targetIds: readonly string[]): Promise<void> {
  // Cùng phần kiểm với ô Chỉ tiêu trong khung chi tiết việc (EXC-1791 — actions/work-item-targets.ts).
  const unknown = await unknownProjectTargetIds(projectId, targetIds);
  if (unknown.length > 0) {
    throw new AgentApiError(400, `Chỉ tiêu không thuộc dự án: ${unknown.join(", ")} (xem targets ở GET /projects/${projectId})`);
  }
}

/** Thay cả bộ chỉ tiêu Epic phục vụ (đã kiểm assertProjectTargets). */
export async function replaceEpicTargets(epicId: string, targetIds: readonly string[]): Promise<void> {
  await db.$transaction([
    db.spaceProjectEpicTarget.deleteMany({ where: { epicId } }),
    db.spaceProjectEpicTarget.createMany({ data: targetIds.map((targetId) => ({ epicId, targetId })), skipDuplicates: true }),
  ]);
}

export function revalidateProjects(spaceId: string): void {
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
}

// ---------- Đọc ----------

/** `mine` → dự án chọn bot ở ô "Agent lên plan"; không có → mọi dự án trong space bot xem được. Mới nhất trước. */
export async function listAgentProjects(session: AuthzSession, opts: { mine: boolean }) {
  const rows = await db.spaceProject.findMany({
    // Dự án bot xem được (thành viên space + luật Riêng tư — EXC-1788).
    // OGS-170: + dự án gắn khách chỉ khi có khách trong phạm vi xem của người gọi (customerViewWhere); dự án không gắn khách giữ luật cũ.
    where: { AND: [await readableProjectWhere(session), customerProjectViewWhere(session.user.workScope), opts.mine ? { plannerId: session.user.id } : {}] },
    orderBy: [{ createdAt: "desc" }],
    take: LIST_MAX,
    select: {
      id: true,
      spaceId: true,
      name: true,
      startDate: true,
      endDate: true,
      planStatus: true,
      space: { select: { key: true } },
      product: { select: { name: true } },
      owner: { select: { username: true } },
      planner: { select: { username: true } },
      _count: { select: { epics: true, targets: true } },
      visibility: true,
      members: { select: { userId: true }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
    },
  });
  const canSua = await countNeedsChanges(session, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    spaceKey: r.space.key,
    startDate: ymd(r.startDate),
    endDate: ymd(r.endDate),
    productName: r.product?.name ?? null,
    ownerUsername: r.owner?.username ?? null,
    plannerUsername: r.planner?.username ?? null,
    planStatus: toPlanStatus(r.planStatus),
    epicCount: r._count.epics,
    targetCount: r._count.targets,
    /** Số Epic / US PO đề xuất người vừa "Góp ý" (planState can-sua) — PO sửa đúng các việc này (planNote ở GET /projects/<id>). */
    canSua: canSua.get(r.id) ?? 0,
    url: projectUrl(r.spaceId, r.id),
    /** EXC-1788: PUBLIC | PRIVATE. */
    visibility: toProjectVisibility(r.visibility),
    /** EXC-1788: id người tham gia. */
    memberIds: r.members.map((m) => m.userId),
  }));
}

/** Số việc can-sua (Epic gắn dự án + US / Task con trực tiếp, bot xem được) theo từng dự án — 1 truy vấn cho cả danh sách. */
async function countNeedsChanges(session: AuthzSession, projectIds: readonly string[]): Promise<Map<string, number>> {
  if (projectIds.length === 0) return new Map();
  const ids = [...projectIds];
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        readableWorkItemWhere(session),
        { planState: "can-sua" },
        { OR: [{ projectGroup: { is: { projectId: { in: ids } } } }, { parent: { is: { projectGroup: { is: { projectId: { in: ids } } } } } }] },
      ],
    },
    select: { projectGroup: { select: { projectId: true } }, parent: { select: { projectGroup: { select: { projectId: true } } } } },
  });
  const counts = new Map<string, number>();
  for (const r of rows) {
    const pid = r.projectGroup?.projectId ?? r.parent?.projectGroup?.projectId;
    if (pid) counts.set(pid, (counts.get(pid) ?? 0) + 1);
  }
  return counts;
}

const STORY_SELECT = {
  title: true,
  status: true,
  taskNumber: true,
  parentId: true,
  workItemType: { select: { name: true } },
  assignee: { select: { username: true } },
  sprint: { select: { name: true } },
  labels: { select: { name: true } },
  planState: true,
  planNote: true,
} satisfies Prisma.WorkItemSelect;

/**
 * Nguồn + trạng thái duyệt của 1 Epic / US cho Agent PO (duyệt từng việc — lib/projects/plan-item.ts): planState null = việc người
 * tạo (origin "nguoi" — PO chỉ đọc để tránh trùng, không sửa / bỏ); khác null = việc PO đề xuất (origin "po").
 */
function planFields(row: { planState: string | null; planNote: string | null }) {
  const planState = toPlanItemState(row.planState);
  return { planState, planNote: row.planNote, origin: planItemOrigin(planState) };
}

/** Chi tiết dự án: File plan (tên, cỡ, các sheet) + chỉ tiêu + Epic theo thứ tự (kèm chỉ tiêu Epic phục vụ) + US / Task con trực tiếp bot xem được. */
export async function getAgentProject(session: AuthzSession, id: string) {
  const { project } = await loadAgentProject(session, id);
  const [row, links] = await Promise.all([
    db.spaceProject.findUniqueOrThrow({
      where: { id: project.id },
      select: {
        goalNote: true,
        startDate: true,
        endDate: true,
        planNote: true,
        planApprovedAt: true,
        planFile: { select: { fileName: true, fileSize: true, uploadedAt: true, sheets: true } },
        space: { select: { key: true } },
        product: { select: { id: true, name: true } },
        owner: { select: { username: true } },
        planner: { select: { username: true } },
        visibility: true,
        members: { select: { userId: true }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
        targets: {
          select: { id: true, name: true, unit: true, target: true, actual: true, status: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
    db.spaceProjectEpic.findMany({
      where: { projectId: project.id },
      orderBy: [{ sortOrder: "asc" }, { workItemId: "asc" }],
      select: { workItemId: true, targets: { select: { targetId: true } } },
    }),
  ]);
  const epicIds = links.map((l) => l.workItemId);
  const [epics, stories] = epicIds.length === 0 ? [[], []] : await Promise.all([
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { id: { in: epicIds }, workItemType: { name: EPIC_TYPE_NAME } }] },
      select: { id: true, title: true, status: true, taskNumber: true, planState: true, planNote: true },
    }),
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), IN_DELIVERY, { parentId: { in: epicIds } }] },
      orderBy: [{ createdAt: "asc" }],
      take: STORIES_MAX,
      select: STORY_SELECT,
    }),
  ]);
  const key = row.space.key;
  const code = (n: number | null) => (n != null ? `${key}-${n}` : null);
  const targetIds = new Set(row.targets.map((t) => t.id));
  const byId = new Map(epics.map((e) => [e.id, e]));
  return {
    id: project.id,
    name: project.name,
    spaceKey: key,
    url: projectUrl(project.spaceId, project.id),
    goalNote: row.goalNote,
    startDate: ymd(row.startDate),
    endDate: ymd(row.endDate),
    product: row.product,
    ownerUsername: row.owner?.username ?? null,
    plannerUsername: row.planner?.username ?? null,
    planStatus: project.planStatus,
    planNote: row.planNote,
    planApprovedAt: row.planApprovedAt?.toISOString() ?? null,
    /** EXC-1788: PUBLIC | PRIVATE. */
    visibility: toProjectVisibility(row.visibility),
    /** EXC-1788: id người tham gia. */
    memberIds: row.members.map((m) => m.userId),
    planFile: row.planFile && {
      name: row.planFile.fileName,
      size: row.planFile.fileSize,
      uploadedAt: row.planFile.uploadedAt.toISOString(),
      sheets: row.planFile.sheets as PlanSheet[],
    },
    targets: row.targets,
    epics: links.flatMap((link) => {
      const epic = byId.get(link.workItemId);
      if (!epic) return [];
      return [{
        code: code(epic.taskNumber),
        title: epic.title,
        status: epic.status,
        ...planFields(epic),
        targetIds: link.targets.map((t) => t.targetId).filter((t) => targetIds.has(t)),
        stories: stories.filter((s) => s.parentId === epic.id).map((s) => {
          const labels = s.labels.map((l) => l.name);
          return {
            code: code(s.taskNumber),
            title: s.title,
            type: s.workItemType?.name ?? null,
            status: s.status,
            assigneeUsername: s.assignee?.username ?? null,
            sprint: s.sprint?.name ?? null,
            aiState: currentAiState(labels),
            labels: labels.filter((n) => !n.startsWith(AI_LABEL_PREFIX)),
            ...planFields(s),
          };
        }),
      }];
    }),
  };
}

// ---------- Nộp plan ----------

/**
 * Agent lên plan (plannerId) chuyển plan: null / can-sua → dang-len-plan → cho-duyet (canBotMovePlan). Không bao giờ lên da-duyet — chỉ người
 * (vai trò ADMIN) duyệt trên trang dự án. Ghi có điều kiện (updateMany where planStatus = from): người vừa đổi → 409.
 */
export async function movePlanForAgent(session: AuthzSession, id: string, to: unknown, canPlan: boolean) {
  if (!isPlanStatus(to)) throw new AgentApiError(400, `"to" phải là một trong: ${PLAN_STATUSES.join(", ")}`);
  if (to === "da-duyet") throw new AgentApiError(403, "Chỉ người duyệt plan (trên trang dự án) — bot không chuyển sang da-duyet được");
  if (!canPlan) throw new AgentApiError(403, "Token chưa bật canPlan — không lên plan được");
  const { project } = await loadAgentProject(session, id);
  if (project.plannerId !== session.user.id) throw new AgentApiError(403, `Bot không phải Agent lên plan của dự án "${project.name}"`);
  const from: PlanStatus | null = project.planStatus;
  if (!canBotMovePlan(from, to)) {
    throw new AgentApiError(
      409,
      `Không chuyển plan từ "${from ?? "chưa có"}" sang "${to}" (bot chỉ đi: chưa có / can-sua → dang-len-plan → cho-duyet)`,
    );
  }
  if (to === "dang-len-plan") {
    const [targetCount, planFile] = await Promise.all([
      db.spaceProjectTarget.count({ where: { projectId: project.id } }),
      db.spaceProjectPlanFile.findUnique({ where: { projectId: project.id }, select: { projectId: true } }),
    ]);
    if (!canAssignPlanner({ hasPlanFile: planFile !== null, targetCount })) {
      throw new AgentApiError(400, "Dự án chưa có File plan hay chỉ tiêu nào — chờ người tải File plan");
    }
  }
  if (to === "cho-duyet") {
    const epics = await db.spaceProjectEpic.count({ where: { projectId: project.id, workItem: { workItemType: { name: EPIC_TYPE_NAME } } } });
    if (epics === 0) throw new AgentApiError(400, "Dự án chưa có Epic nào — tạo Epic + US rồi mới nộp plan");
  }
  const { count } = await db.spaceProject.updateMany({ where: { id: project.id, planStatus: from }, data: { planStatus: to } });
  if (count === 0) throw new AgentApiError(409, "Plan vừa đổi trạng thái — nạp lại dự án (GET /projects/<id>) rồi thử tiếp");
  revalidateProjects(project.spaceId);
  // Agent PO nộp xong 1 lượt đề xuất → báo PIC dự án số việc chờ duyệt (lỗi chỉ ghi log, không làm hỏng lượt nộp).
  if (to === "cho-duyet") await notifyPlanProposals(project.id, session.user.id);
  return { id: project.id, from, to };
}

// ---------- File plan + chỉ tiêu (Agent lên plan) ----------

/**
 * Nội dung File plan đã chuyển sang chữ lúc tải lên (cột text / truncated — không đọc lại file). Chỉ Agent lên plan của dự án (token canPlan).
 * Không có file → 404.
 */
export async function getAgentPlanFile(session: AuthzSession, id: string, canPlan: boolean) {
  const { project } = await loadAgentProject(session, id);
  if (!canPlan) throw new AgentApiError(403, "Token chưa bật canPlan — không đọc File plan được");
  if (project.plannerId !== session.user.id) {
    throw new AgentApiError(403, `Bot không phải Agent lên plan của dự án "${project.name}" — chỉ đọc File plan của dự án chọn mình ở ô "Agent lên plan"`);
  }
  const file = await db.spaceProjectPlanFile.findUnique({
    where: { projectId: project.id },
    select: { fileName: true, sheets: true, text: true, truncated: true },
  });
  if (!file) throw new AgentApiError(404, "Dự án chưa có File plan");
  return { name: file.fileName, sheets: file.sheets as PlanSheet[], text: file.text, truncated: file.truncated };
}

/**
 * Agent lên plan thay bộ chỉ tiêu: có id = sửa (giữ số thực tế — không bao giờ ghi actual), không id = thêm, dòng không gửi = xoá — trừ
 * chỉ tiêu đã có số thực tế / đã gắn Epic: bỏ những dòng đó → 409 (checkTargetDrops).
 * Chỉ Agent lên plan của dự án (checkTargetWrite) — không còn khoá theo trạng thái plan. Trả bộ chỉ tiêu mới.
 */
export async function saveAgentTargets(session: AuthzSession, id: string, rawTargets: unknown, canPlan: boolean) {
  const { project } = await loadAgentProject(session, id);
  const denied = checkTargetWrite({ isAdmin: session.user.role === "ADMIN", canPlan, botId: session.user.id }, project);
  if (denied) throw new AgentApiError(denied.status, denied.message);
  if (!Array.isArray(rawTargets)) throw new AgentApiError(400, `Thiếu "targets" — mảng [{id?, name, unit, target}]`);
  const targets = parseInput(z.object({ targets: targetRowsSchema }), { targets: rawTargets }).targets;
  // Bot không được xoá chỉ tiêu người đã nhập số thực tế / đã gắn Epic (checkTargetDrops); baseIds = dòng vừa đọc, nên chỉ tiêu người
  // khác thêm sau lần đọc này không bị xoá.
  const existing = await db.spaceProjectTarget.findMany({
    where: { projectId: project.id },
    select: { id: true, name: true, actual: true, _count: { select: { epics: true } } },
  });
  const dropDenied = checkTargetDrops(
    existing.map((t) => ({ id: t.id, name: t.name, actual: t.actual, epicCount: t._count.epics })),
    targets.flatMap((t) => (t.id ? [t.id] : [])),
  );
  if (dropDenied) throw new AgentApiError(dropDenied.status, dropDenied.message);
  await applyProjectTargets({ projectId: project.id, targets, baseIds: existing.map((t) => t.id), updatedById: session.user.id });
  revalidateProjects(project.spaceId);
  return {
    targets: await db.spaceProjectTarget.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true, unit: true, target: true, actual: true, status: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
  };
}
