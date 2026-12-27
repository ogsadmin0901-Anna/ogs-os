import "server-only";
import { db } from "@/lib/db";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { assertSpaceAccess, assertWorkItemAccess } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { AgentApiError } from "@/lib/agent/api";
import { doneReopenBlock, isOpenWorkStatus } from "@/lib/agent/done-guard-model";
import { markdownToHtml } from "@/lib/agent/markdown";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import { vnToday } from "@/lib/agent/sprint-scope";
import { getTaskDetail, resolveTaskId } from "@/lib/agent/tasks";
import { editableRef, resolveTaskRef, type TaskRef } from "@/lib/agent/task-ref";
import { parseSubtaskPatch, type SubtaskPatch } from "@/lib/agent/subtask-write-model";
import { canWriteTasks, checkCreateScope, checkSpecWrite, checkUpdateScope, NO_TASK_WRITE, type PlanWriter, type ScopeDenied } from "@/lib/agent/plan-scope";
import { botPlanStateAfterEdit, planStateActivity, toPlanItemState, type PlanItemState } from "@/lib/projects/plan-item";
import {
  adoptProjectForEpic,
  assertAdoptCreate,
  assertAdoptUpdate,
  createDiscoveryForAgent,
  existingAdoptEpic,
  recordAdoptEpic,
} from "@/lib/agent/task-write-discovery";
import {
  assertProjectTargets,
  canEditAgentProject,
  loadAgentProject,
  planItemOf,
  projectOfEpic,
  PROJECT_EPICS_MAX,
  replaceEpicTargets,
  revalidateProjects,
  type AgentProject,
} from "@/lib/agent/projects";
import { handbackBlockReason, handbackTarget, isStartWorkBody } from "@/lib/agent/direct-work-model";
import { directHoldReasonFor } from "@/lib/agent/direct-work";
import { createWorkItem, deleteWorkItem, updateSubItem, updateWorkItem } from "@/actions/work-items";
import { linkProjectEpic } from "@/actions/projects";
import { updateWorkItemRepos } from "@/actions/work-item-repos";
import { loadRepoRegistry } from "@/lib/agent/repos";
import {
  isEpicTypeName,
  parseAdoptCreate,
  parseAdoptUpdate,
  parseCreateTask,
  parseUpdateTask,
  TaskInputError,
  unusableRepoKeys,
  type CreateTaskBody,
  type SprintRef,
  type TaskFields,
} from "@/lib/agent/task-write-model";

// Tạo / sửa / xoá task qua /api/agent/v1. Ai được làm gì (lib/agent/plan-scope.ts, có test):
//  - Bot vai trò hệ thống ADMIN (trợ lý của sếp): tạo / sửa / xoá mọi việc.
//  - Token canPlan (Agent PO): tạo / sửa Epic của dự án bot lên plan + US / Task con trực tiếp của Epic đó, theo plan_state TỪNG việc
//    (việc bot tạo trong dự án = "de-xuat" chờ người duyệt; việc người tạo: không sửa; bot sửa xong việc "can-sua" → tự về "de-xuat";
//    "planState": "da-bo" = bỏ việc mình đề xuất). KHÔNG xoá được gì.
//  - Bot khác (PM-AI / DEV-AI dây chuyền): không gọi được — vẫn giữ luật "dây chuyền không xoá gì". Riêng PATCH { assignee } của bot
//    đang là người làm: giao lại cho người cùng space (handBack — xong việc giao thẳng).
//  - Discovery (lib/agent/task-write-discovery.ts): `discovery: true` tạo mục Discovery (PROPOSED); `adoptFor` = đường riêng đưa mục
//    người quyết "Làm ngay" vào dự án (Epic cha / Epic mới / spec / bot Dev / hạn) — đi qua khoá cấu trúc plan (checkAdoptScope).
// Mọi thao tác đi qua đúng server action của người (createWorkItem / updateWorkItem / deleteWorkItem / linkProjectEpic /
// updateWorkItemRepos): kiểm quyền space, ghi activity, thông báo như người thật.

export const writerOf = (session: AuthSession, canPlan: boolean): PlanWriter => ({
  isAdmin: session.user.role === "ADMIN",
  canPlan,
  botId: session.user.id,
});

function assertWriter(writer: PlanWriter) {
  if (!canWriteTasks(writer)) throw new AgentApiError(403, NO_TASK_WRITE);
}

export function assertScope(denied: ScopeDenied | null) {
  if (denied) throw new AgentApiError(denied.status, denied.message);
}

export function inputError(err: unknown): never {
  if (err instanceof TaskInputError) throw new AgentApiError(400, err.message);
  throw err;
}

/** Space theo mã + bot tạo việc được trong đó — kiểm TRƯỚC khi tra loại / sprint / người (không lộ dữ liệu space bot không vào được).
 *  Không có space / không có quyền → cùng 1 câu 404. */
export async function spaceIdByKey(session: AuthSession, key: string): Promise<string> {
  const notFound = new AgentApiError(404, `Không có space "${key}" hoặc bot không tạo việc được ở đó`);
  const space = await db.space.findUnique({ where: { key }, select: { id: true } });
  if (!space) throw notFound;
  await assertSpaceAccess(session, space.id, "create").catch((err: unknown) => {
    if (err instanceof ActionError) throw notFound;
    throw err;
  });
  return space.id;
}

export async function typeIdByName(spaceId: string, name: string): Promise<string> {
  const types = await db.workItemType.findMany({ where: { spaceId }, select: { id: true, name: true } });
  const hit = types.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!hit) throw new AgentApiError(400, `Space không có loại "${name}". Có: ${types.map((t) => t.name).join(", ")}`);
  return hit.id;
}

async function userIdByUsername(username: string): Promise<string> {
  const user = await db.user.findUnique({ where: { username }, select: { id: true, locked: true } });
  if (!user || user.locked) throw new AgentApiError(400, `Không có người dùng "${username}" (hoặc đã khoá)`);
  return user.id;
}

async function sprintId(spaceId: string, ref: Exclude<SprintRef, null>): Promise<string> {
  if ("current" in ref) {
    const today = vnToday(new Date());
    const sprint = await db.sprint.findFirst({
      where: { spaceId, status: { not: "COMPLETED" }, OR: [{ status: "ACTIVE" }, { startDate: { lte: today }, endDate: { gte: today } }] },
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      select: { id: true },
    });
    if (!sprint) throw new AgentApiError(400, "Space chưa có sprint tuần này");
    return sprint.id;
  }
  const sprints = await db.sprint.findMany({ where: { spaceId, status: { not: "COMPLETED" } }, select: { id: true, name: true } });
  const hit = sprints.find((s) => s.name.toLowerCase() === ref.name.toLowerCase());
  if (!hit) throw new AgentApiError(400, `Không có sprint "${ref.name}" (chưa đóng). Có: ${sprints.map((s) => s.name).join(", ") || "không có"}`);
  return hit.id;
}

/** Đổi mã / tên / username sang id cho server action. Chỉ có key nào thì trả key đó (labels / targets / repos ghi riêng). */
export async function resolveFields(session: AuthSession, spaceId: string, f: TaskFields) {
  const out: Record<string, unknown> = {};
  if (f.title !== undefined) out.title = f.title;
  if (f.descriptionMarkdown !== undefined) out.description = f.descriptionMarkdown === null ? null : markdownToHtml(f.descriptionMarkdown);
  if (f.type !== undefined) out.typeId = await typeIdByName(spaceId, f.type);
  if (f.status !== undefined) out.status = f.status;
  if (f.priority !== undefined) out.priority = f.priority;
  if (f.assignee !== undefined) out.assigneeId = f.assignee === null ? null : await userIdByUsername(f.assignee);
  // Người phụ trách: người thật / thành viên space / chưa khoá — kiểm ở createWorkItem / updateWorkItem (assertOptionalManagerUser).
  if (f.manager !== undefined) out.managerId = f.manager === null ? null : await userIdByUsername(f.manager);
  if (f.parent !== undefined) out.parentId = f.parent === null ? null : await resolveTaskId(session, f.parent);
  if (f.sprint !== undefined) out.sprintId = f.sprint === null ? null : await sprintId(spaceId, f.sprint);
  if (f.points !== undefined) out.points = f.points;
  if (f.estimate !== undefined) out.estimate = f.estimate;
  if (f.deadline !== undefined) out.deadline = f.deadline;
  if (f.startDate !== undefined) out.startDate = f.startDate;
  if (f.endDate !== undefined) out.endDate = f.endDate;
  return out;
}

/** Tên trường như trong body (descriptionMarkdown → description) — cho luật khoá plan. */
const bodyFieldNames = (f: TaskFields): string[] => Object.keys(f).map((k) => (k === "descriptionMarkdown" ? "description" : k));

// ---------- Nhãn thường (labels) ----------

/** Nhãn chưa có trong space thì phải được tạo nhãn (như createLabel của người: quyền tạo trong space). Kiểm TRƯỚC khi ghi gì. */
async function assertCanCreateLabels(session: AuthSession, spaceId: string, names: readonly string[] | undefined) {
  if (!names?.length) return;
  const existing = await db.label.count({ where: { spaceId, name: { in: [...names] } } });
  if (existing < names.length) await assertSpaceAccess(session, spaceId, "create");
}

/** Gắn nhãn thường (tạo nhãn trong space lần đầu dùng). `replace` = gỡ các nhãn thường khác của việc; nhãn `ai:*` giữ nguyên. */
async function applyLabels(workItemId: string, spaceId: string, names: readonly string[], replace: boolean) {
  const labels = await Promise.all(
    names.map((name) =>
      db.label.upsert({ where: { spaceId_name: { spaceId, name } }, create: { spaceId, name }, update: {}, select: { id: true } }),
    ),
  );
  const keep = labels.map((l) => l.id);
  const stale = replace
    ? await db.label.findMany({
        where: { workItems: { some: { id: workItemId } }, id: { notIn: keep }, NOT: { name: { startsWith: AI_LABEL_PREFIX } } },
        select: { id: true },
      })
    : [];
  if (keep.length === 0 && stale.length === 0) return;
  await db.workItem.update({ where: { id: workItemId }, data: { labels: { disconnect: stale, connect: keep.map((id) => ({ id })) } } });
}

// ---------- Repo của việc (repos) ----------

/** `repos` phải là key repo đang dùng (bảng agent_repo) — kiểm TRƯỚC khi ghi gì; 400 nêu đúng key sai. [] = bỏ hết, không cần kiểm. */
export async function assertUsableRepos(keys: readonly string[] | undefined) {
  if (!keys?.length) return;
  const bad = unusableRepoKeys(keys, (await loadRepoRegistry()).rows);
  if (bad.length > 0) throw new AgentApiError(400, `Không có repo đang dùng: ${bad.join(", ")} (xem GET /api/agent/v1/repos)`);
}

// ---------- Tạo ----------

/**
 * `project` khi tạo Epic: kiểm đủ TRƯỚC khi tạo (không sinh Epic mồ côi) — bot xem được dự án, cùng space với `space`, được tạo việc
 * + sửa dự án (gắn Epic = sửa dự án, như linkProjectEpic). Sức chứa (PROJECT_EPICS_MAX, chỉ tiêu) kiểm riêng ở assertEpicCapacity.
 */
export async function projectForNewEpic(session: AuthSession, input: CreateTaskBody & { project: string }, spaceId: string): Promise<AgentProject> {
  const { project, access } = await loadAgentProject(session, input.project);
  if (project.spaceId !== spaceId) throw new AgentApiError(400, `Dự án "${project.name}" không thuộc space ${input.space}`);
  if (!access.canCreate) throw new AgentApiError(403, "Bot không có quyền tạo việc trong space này");
  if (!canEditAgentProject(access, session.user.id, project)) throw new AgentApiError(403, `Bot không có quyền sửa dự án "${project.name}"`);
  return project;
}

/** Dự án còn chỗ thêm Epic (chưa đủ PROJECT_EPICS_MAX) và chỉ tiêu gửi kèm thuộc dự án. */
async function assertEpicCapacity(project: AgentProject, targets: readonly string[]): Promise<void> {
  if ((await db.spaceProjectEpic.count({ where: { projectId: project.id } })) >= PROJECT_EPICS_MAX) {
    throw new AgentApiError(400, `Mỗi dự án tối đa ${PROJECT_EPICS_MAX} epic`);
  }
  await assertProjectTargets(project.id, targets);
}

/** Gắn Epic vừa tạo vào dự án (server action của người) + chỉ tiêu. Lỗi → báo rõ Epic đã tạo, vẫn ở Backlog. */
async function linkNewEpic(project: AgentProject, epicId: string, code: string, targets: readonly string[] | undefined) {
  try {
    await linkProjectEpic({ projectId: project.id, epicId });
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
    throw new AgentApiError(409, `Đã tạo ${code} nhưng chưa gắn được vào dự án: ${actionErrorMessage(err, err.message)} — Epic vẫn ở Backlog`);
  }
  if (targets?.length) await replaceEpicTargets(epicId, targets);
}

const isDiscoveryBody = (body: unknown): boolean =>
  typeof body === "object" && body !== null && (body as Record<string, unknown>).discovery !== undefined;

export async function createTaskForAgent(session: AuthSession, body: unknown, opts: { canPlan: boolean }) {
  const writer = writerOf(session, opts.canPlan);
  assertWriter(writer);
  if (isDiscoveryBody(body)) return createDiscoveryForAgent(session, body);
  let input: CreateTaskBody;
  let adoptFor: string | undefined;
  try {
    const adopt = parseAdoptCreate(body);
    input = adopt ? adopt.input : parseCreateTask(body);
    adoptFor = adopt?.adoptFor;
  } catch (err) {
    inputError(err);
  }
  const spaceId = await spaceIdByKey(session, input.space);
  const kind = input.type !== undefined && isEpicTypeName(input.type) ? "epic" : "story";
  const project = input.project !== undefined ? await projectForNewEpic(session, { ...input, project: input.project }, spaceId) : null;
  const parentId = kind === "story" && input.parent ? await resolveTaskId(session, input.parent) : null;
  const parentProject = parentId ? await projectOfEpic(parentId) : null;
  let adoptItemId: string | null = null;
  if (adoptFor !== undefined) {
    // Epic mới cho mục Discovery "Làm ngay": luật riêng (kể cả plan đã duyệt / chưa có plan) thay cho khoá cấu trúc. Mỗi mục 1 Epic:
    // đã tạo lần trước (còn trong dự án) → trả lại Epic đó, không tạo thêm.
    const adoptProject = adoptProjectForEpic(project);
    adoptItemId = await assertAdoptCreate(session, writer, adoptFor, adoptProject);
    const reuse = await existingAdoptEpic(session, adoptItemId, adoptProject.id);
    if (reuse) return getTaskDetail(session, reuse);
  } else {
    const parentPlanState = parentId ? toPlanItemState((await db.workItem.findUnique({ where: { id: parentId }, select: { planState: true } }))?.planState) : null;
    assertScope(checkCreateScope(writer, { kind, project: kind === "epic" ? project : parentProject, hasParent: input.parent != null, parentPlanState }));
  }
  // Sau bước dùng lại Epic của adoptFor: bộ chạy thử lại khi dự án đã đủ epic vẫn nhận lại Epic đã tạo, không 400.
  if (project) await assertEpicCapacity(project, input.targets ?? []);
  await assertCanCreateLabels(session, spaceId, input.labels);
  await assertUsableRepos(input.repos);

  const fields = await resolveFields(session, spaceId, input);
  // Sản phẩm mặc định = sản phẩm của dự án (như addProjectGroup / addProjectTask trên trang dự án).
  const productId = (project ?? parentProject)?.productId ?? undefined;
  const item = await createWorkItem({ ...fields, title: input.title, spaceId, ...(productId ? { productId } : {}) } as Parameters<typeof createWorkItem>[0]);
  const code = `${input.space}-${item.taskNumber}`;
  if (project) {
    // Epic bot tạo cho dự án = việc PO đề xuất (chờ duyệt). Epic cho mục Discovery "Làm ngay": người đã quyết làm → đã duyệt (spec 4.5,
    // không đổi luồng adopt). Đặt TRƯỚC khi gắn dự án (linkProjectEpic trong route agent tự gán de-xuat cho Epic còn null); gắn hỏng → trả
    // về null (Epic ở lại Backlog, không bị giữ). US / Task con: createWorkItem tự gán de-xuat lúc tạo.
    const state: PlanItemState = adoptItemId ? "da-duyet" : "de-xuat";
    await setPlanState(item.id, null, state, session.user.id);
    try {
      await linkNewEpic(project, item.id, code, input.targets);
    } catch (err) {
      await setPlanState(item.id, state, null, session.user.id);
      throw err;
    }
  }
  if (adoptItemId) await recordAdoptEpic(adoptItemId, code, session.user.id);
  if (input.labels?.length) await applyLabels(item.id, spaceId, input.labels, false);
  // Repo đã kiểm ở trên; việc vừa tạo nên ghi thẳng (như nhãn khi tạo) — không để quyền "sửa việc của mình" làm hỏng giữa chừng.
  if (input.repos?.length) await db.workItem.update({ where: { id: item.id }, data: { repoKeys: input.repos }, select: { id: true } });
  if (project || parentProject) revalidateProjects(spaceId);
  return getTaskDetail(session, code);
}

// ---------- Sửa ----------

/**
 * OGS-314: API cho agent / MCP đổi việc (hoặc việc con) đang Xong sang trạng thái mở → 409 DONE_REOPEN_MESSAGE. Chỉ người mở lại bằng tay
 * (bỏ tick, Hoàn tác, sửa trạng thái trên Ogs OS, "Yêu cầu sửa tiếp"). Dùng chung PATCH /tasks/<mã> và công cụ MCP update_task.
 */
export async function assertNotDoneReopen(ref: { kind: "workItem" | "subtask"; id: string }, next: string | null | undefined): Promise<void> {
  if (!isOpenWorkStatus(next)) return;
  const row =
    ref.kind === "subtask"
      ? await db.subtask.findUnique({ where: { id: ref.id }, select: { status: true } })
      : await db.workItem.findUnique({ where: { id: ref.id }, select: { status: true } });
  const block = doneReopenBlock(row?.status, next);
  if (block) throw new AgentApiError(409, block);
}

export async function updateTaskForAgent(session: AuthSession, code: string, body: unknown, opts: { canPlan: boolean }) {
  const writer = writerOf(session, opts.canPlan);
  // Mã subtask (subtask giao thẳng cho bot = 1 việc như task): chỉ đổi người làm / repo / trạng thái — đường riêng bên dưới.
  const sub = await subtaskRefOf(session, code);
  if (sub) return updateSubtaskForAgent(session, writer, sub, code, body);
  // Bắt tay làm việc giao thẳng (body chỉ { status: "IN_PROGRESS" }): bot đang là người làm → TO DO thành IN PROGRESS (startWork).
  if (!writer.isAdmin && isStartWorkBody(body)) {
    const started = await startWork(session, code);
    if (started) return started;
  }
  // Giao việc lại cho người (body chỉ { assignee }): mở riêng cho bot đang là người làm, kể cả bot không sửa task được (handBack).
  const backTo = writer.isAdmin ? null : handbackTarget(body);
  if (backTo !== null) {
    const handed = await handBack(session, writer, code, backTo);
    if (handed) return handed;
  }
  assertWriter(writer);
  let input: TaskFields;
  let adoptFor: string | undefined;
  try {
    const adopt = parseAdoptUpdate(body, code);
    input = adopt ? adopt.fields : parseUpdateTask(body);
    adoptFor = adopt?.adoptFor;
  } catch (err) {
    inputError(err);
  }
  if (adoptFor !== undefined) return adoptUpdate(session, writer, code, input);
  const id = await resolveTaskId(session, code);
  // OGS-314: việc đã Xong → bot không đổi về trạng thái mở (chỉ người mở lại bằng tay) — kiểm TRƯỚC khi ghi.
  if (input.status !== undefined) await assertNotDoneReopen({ kind: "workItem", id }, input.status);
  const item = await planItemOf(id);
  if (!item.spaceId) throw new AgentApiError(400, "Task không thuộc space nào");
  const spaceId = item.spaceId;
  const kind = item.isEpic ? "epic" : "story";
  // Đổi cha: Epic cha mới cũng phải là Epic của dự án bot lên plan (bot không ADMIN), và không được là plan đang chờ duyệt (mọi bot).
  const newParentProject =
    input.parent === undefined ? undefined : input.parent === null ? null : await projectOfEpic(await resolveTaskId(session, input.parent));
  assertScope(
    checkUpdateScope(writer, {
      kind,
      project: item.project,
      fields: bodyFieldNames(input),
      changesKind: input.type !== undefined && isEpicTypeName(input.type) !== item.isEpic,
      newParentProject,
      item: item.facts,
    }),
  );
  // plan_state sau khi sửa: việc can-sua → de-xuat (PO sửa xong); "da-bo" chỉ cho việc de-xuat / can-sua. Kiểm TRƯỚC khi ghi.
  const nextPlan = botPlanStateAfterEdit(item.facts.planState, input.planState, item.project?.plannerId === session.user.id);
  if ("error" in nextPlan) throw new AgentApiError(item.facts.planState === "da-bo" ? 409 : 403, nextPlan.error);

  // Kiểm hết TRƯỚC khi ghi: quyền sửa việc (labels / targets / repos không đi qua updateWorkItem), chỉ tiêu thuộc dự án, quyền tạo
  // nhãn, repo đang dùng.
  if (input.labels !== undefined || input.targets !== undefined || input.repos !== undefined) await assertWorkItemAccess(session, id, "edit");
  if (input.targets !== undefined && item.project) {
    const { project, access } = await loadAgentProject(session, item.project.id);
    if (!canEditAgentProject(access, session.user.id, project)) throw new AgentApiError(403, `Bot không có quyền sửa dự án "${project.name}"`);
    await assertProjectTargets(project.id, input.targets);
  }
  await assertCanCreateLabels(session, spaceId, input.labels);
  await assertUsableRepos(input.repos);

  const fields = await resolveFields(session, spaceId, input);
  if (Object.keys(fields).length > 0) await updateWorkItem(id, fields);
  if (input.targets !== undefined) await replaceEpicTargets(id, input.targets);
  if (input.labels !== undefined) await applyLabels(id, spaceId, input.labels, true);
  if (input.repos !== undefined) await updateWorkItemRepos(id, input.repos);
  await setPlanState(id, item.facts.planState, nextPlan.to, session.user.id);
  if (item.project || newParentProject) revalidateProjects(spaceId);
  return getTaskDetail(session, code);
}

/**
 * Bot đổi plan_state của việc (từ `from` → `to`; bằng nhau thì thôi) + 1 dòng lịch sử. Ghi có điều kiện (where plan_state = from): người
 * vừa duyệt / bỏ việc cùng lúc thì giữ quyết định của người. Góp ý (planNote) giữ lại để người xem lại.
 */
export async function setPlanState(id: string, from: PlanItemState | null, to: PlanItemState | null, actorId: string): Promise<void> {
  if (from === to) return;
  const { count } = await db.workItem.updateMany({ where: { id, planState: from }, data: { planState: to } });
  if (count === 0) return;
  await db.taskActivity.create({ data: planStateActivity(id, actorId, from, to) });
}

/**
 * PUT /tasks/<mã>/description của bot: kiểm phạm vi (checkSpecWrite — việc người tạo trong dự án ngoài dây chuyền → 403) TRƯỚC khi ghi;
 * trả hàm gọi SAU khi ghi: việc PO đề xuất đang can-sua → de-xuat (PO sửa xong, chờ duyệt lại).
 */
export async function guardSpecWrite(session: AuthSession, workItemId: string): Promise<() => Promise<void>> {
  const item = await planItemOf(workItemId);
  assertScope(checkSpecWrite(writerOf(session, false), item.project, item.facts));
  const next = botPlanStateAfterEdit(item.facts.planState, undefined, item.project?.plannerId === session.user.id);
  return async () => {
    if ("to" in next) await setPlanState(workItemId, item.facts.planState, next.to, session.user.id);
    if (item.project && item.spaceId) revalidateProjects(item.spaceId);
  };
}

/**
 * PATCH /tasks/<code> { status: "IN_PROGRESS" } của bot đang là người làm (bắt tay làm việc giao thẳng): việc TO DO → IN PROGRESS qua
 * updateWorkItem như người (quyền sửa việc trong space, lịch sử, thông báo). Đã IN PROGRESS → giữ nguyên. Đã DONE → 409 DONE_REOPEN_MESSAGE
 * (OGS-314: máy không mở lại việc Xong, báo lỗi rõ ràng thay vì trả 200). Không là người làm → null
 * (đường sửa thường kiểm quyền như cũ). Việc PO đề xuất chưa duyệt / cần sửa / đã bỏ (hoặc Epic cha như vậy) còn TO DO → 409 kèm lý do
 * (directWorkHoldReason — cùng luật giữ như đường Agent Dev; việc đã Đang làm thì không giữ lại).
 */
async function startWork(session: AuthSession, code: string) {
  const id = await resolveTaskId(session, code);
  const row = await db.workItem.findUnique({ where: { id }, select: { assigneeId: true, status: true } });
  if (!row || row.assigneeId !== session.user.id) return null;
  const reopen = doneReopenBlock(row.status, "IN_PROGRESS");
  if (reopen) throw new AgentApiError(409, reopen);
  if (row.status === "TODO") {
    const held = await directHoldReasonFor(id);
    if (held) throw new AgentApiError(409, held);
    await updateWorkItem(id, { status: "IN_PROGRESS" });
  }
  return getTaskDetail(session, code);
}

/**
 * PATCH /tasks/<code> { assignee: "<username>" } của bot đang là người làm (xong việc giao thẳng — docs/superpowers/specs/2026-11-12-
 * research-direct-assign-design.md): đổi người làm sang NGƯỜI cùng space (handbackBlockReason), qua updateWorkItem như người (quyền
 * sửa việc trong space, lịch sử, thông báo). Không hợp luật: bot
 * sửa task được (canPlan) → null, đi đường sửa thường như cũ; bot khác đang là người làm → 403 nêu lý do; không là người làm → null
 * (đường thường trả 403 như cũ).
 */
async function handBack(session: AuthSession, writer: PlanWriter, code: string, username: string) {
  const id = await resolveTaskId(session, code);
  const [row, target] = await Promise.all([
    db.workItem.findUnique({ where: { id }, select: { assigneeId: true, spaceId: true } }),
    handbackUser(username),
  ]);
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  const targetId = await handbackRecipient(session, writer, row, target);
  if (!targetId) return null;
  await updateWorkItem(id, { assigneeId: targetId });
  return getTaskDetail(session, code);
}

type HandbackUser = { id: string; locked: boolean; agentTokens: { id: string }[] } | null;

const handbackUser = (username: string): Promise<HandbackUser> =>
  db.user.findUnique({ where: { username }, select: { id: true, locked: true, agentTokens: { select: { id: true }, take: 1 } } });

/**
 * Luật giao lại (handbackBlockReason) cho việc `row` (task hoặc subtask — space của subtask = space việc cha). Trả id người nhận;
 * null = không hợp luật mà bot sửa task được (canPlan) / bot không là người làm → đi đường sửa thường; bot khác đang là người làm → 403.
 */
async function handbackRecipient(
  session: AuthSession,
  writer: PlanWriter,
  row: { assigneeId: string | null; spaceId: string | null },
  target: HandbackUser,
): Promise<string | null> {
  const isMember =
    !!target && !!row.spaceId && (await db.spaceMember.count({ where: { spaceId: row.spaceId, userId: target.id } })) > 0;
  const isAssignee = row.assigneeId === session.user.id;
  const reason = handbackBlockReason({
    isAssignee,
    target: target ? { isBot: target.agentTokens.length > 0, locked: target.locked, isMember } : null,
  });
  if (reason || !target) {
    if (!isAssignee || canWriteTasks(writer)) return null;
    throw new AgentApiError(403, reason ?? "Không có người dùng này (hoặc đã khoá)");
  }
  return target.id;
}

// ---------- Sửa subtask ----------

type SubtaskRef = Extract<TaskRef, { kind: "subtask" }>;

/**
 * Mã là subtask (bot xem được việc cha) → ref; còn lại → null. Mã sai / không có / không xem được cũng → null CÓ CHỦ ĐÍCH: đường task
 * cũ tra lại mã và báo đúng lỗi, đúng thứ tự như trước (vd bot không sửa task được vẫn nhận 403 trước 404).
 */
async function subtaskRefOf(session: AuthSession, code: string): Promise<SubtaskRef | null> {
  try {
    const ref = await resolveTaskRef(session, code);
    return ref.kind === "subtask" ? ref : null;
  } catch (err) {
    if (err instanceof AgentApiError) return null;
    throw err;
  }
}

/**
 * PATCH /tasks/<mã subtask>: { assignee?, manager?, repos?, status? } — trường khác → 400 "Subtask không đổi được <trường>". Như task: bot đang
 * là người làm được bắt tay làm ({ status: "IN_PROGRESS" }) / giao lại cho người ({ assignee }); sửa khác cần bot ADMIN / canPlan và
 * quyền sửa subtask (editableRef — sửa việc cha, hoặc subtask của mình). Người làm / trạng thái ghi qua updateSubItem như người bấm trên
 * panel (người làm phải là thành viên space của việc cha, lịch sử subtask_activity; việc cha không tự Xong — OGS-239); repo ghi
 * subtask.repoKeys ([] = dùng repo việc cha). Subtask không nằm trong plan dự án → không áp khoá plan.
 */
async function updateSubtaskForAgent(session: AuthSession, writer: PlanWriter, ref: SubtaskRef, code: string, body: unknown) {
  let input: SubtaskPatch;
  try {
    input = parseSubtaskPatch(body);
  } catch (err) {
    inputError(err);
  }
  if (!writer.isAdmin && isStartWorkBody(body)) {
    const started = await startSubtask(session, ref, code);
    if (started) return started;
  }
  const backTo = writer.isAdmin ? null : handbackTarget(body);
  if (backTo !== null) {
    const handed = await handBackSubtask(session, writer, ref, code, backTo);
    if (handed) return handed;
  }
  assertWriter(writer);
  // Kiểm hết TRƯỚC khi ghi: quyền sửa subtask (repo không đi qua updateSubItem), repo đang dùng, người làm có thật, không mở lại việc Xong.
  await editableRef(session, ref);
  if (input.status !== undefined) await assertNotDoneReopen({ kind: "subtask", id: ref.id }, input.status);
  await assertUsableRepos(input.repos);
  const assigneeId = input.assignee === undefined ? undefined : input.assignee === null ? null : await userIdByUsername(input.assignee);
  const managerId = input.manager === undefined ? undefined : input.manager === null ? null : await userIdByUsername(input.manager);
  if (assigneeId !== undefined || managerId !== undefined || input.status !== undefined) {
    await updateSubItem(ref.id, {
      ...(assigneeId !== undefined && { assigneeId }),
      ...(managerId !== undefined && { managerId }),
      ...(input.status !== undefined && { status: input.status }),
    });
  }
  if (input.repos !== undefined) await db.subtask.update({ where: { id: ref.id }, data: { repoKeys: input.repos }, select: { id: true } });
  return getTaskDetail(session, code);
}

/**
 * startWork của subtask: bot đang là người làm → TO DO thành IN PROGRESS (updateSubItem, ghi lịch sử). Không là người làm → null. Việc
 * cha bị plan giữ (cả cha lẫn subtask còn TO DO) → 409 như startWork. Subtask đã DONE → 409 DONE_REOPEN_MESSAGE (OGS-314).
 */
async function startSubtask(session: AuthSession, ref: SubtaskRef, code: string) {
  const row = await db.subtask.findUnique({ where: { id: ref.id }, select: { assigneeId: true, status: true } });
  if (!row || row.assigneeId !== session.user.id) return null;
  const reopen = doneReopenBlock(row.status, "IN_PROGRESS");
  if (reopen) throw new AgentApiError(409, reopen);
  if (row.status === "TODO") {
    const held = await directHoldReasonFor(ref.parentId, row.status);
    if (held) throw new AgentApiError(409, held);
    await updateSubItem(ref.id, { status: "IN_PROGRESS" });
  }
  return getTaskDetail(session, code);
}

/** handBack của subtask: cùng luật như task (người nhận là NGƯỜI, thành viên space của việc cha); ghi qua updateSubItem. */
async function handBackSubtask(session: AuthSession, writer: PlanWriter, ref: SubtaskRef, code: string, username: string) {
  const [row, target] = await Promise.all([
    db.subtask.findUnique({ where: { id: ref.id }, select: { assigneeId: true } }),
    handbackUser(username),
  ]);
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  const targetId = await handbackRecipient(session, writer, { assigneeId: row.assigneeId, spaceId: ref.spaceId }, target);
  if (!targetId) return null;
  await updateSubItem(ref.id, { assigneeId: targetId });
  return getTaskDetail(session, code);
}

/**
 * PATCH /tasks/<code> kèm `adoptFor` (= chính mã): Agent lên plan đưa mục Discovery "Làm ngay" vào dự án — Epic cha (của đúng dự án), spec,
 * bot Dev, hạn ≤ ngày kết thúc dự án. Kiểm hết (assertAdoptUpdate) rồi ghi qua updateWorkItem như người. Mục chưa có nhãn `ai:*` (đã
 * chặn trước) → luật khoá cha của việc trong dây chuyền không vướng; bộ chạy gắn ai:spec-san-sang SAU bằng POST /state.
 */
async function adoptUpdate(session: AuthSession, writer: PlanWriter, code: string, input: TaskFields) {
  const id = await resolveTaskId(session, code);
  const { spaceId } = await assertAdoptUpdate(session, writer, id, input);
  await assertUsableRepos(input.repos);
  const fields = await resolveFields(session, spaceId, input);
  if (Object.keys(fields).length > 0) await updateWorkItem(id, fields);
  if (input.repos !== undefined) await updateWorkItemRepos(id, input.repos);
  revalidateProjects(spaceId);
  return getTaskDetail(session, code);
}

// ---------- Xoá ----------

/** Xoá giữ nguyên như cũ: CHỈ bot vai trò ADMIN (token canPlan cũng không xoá được). Subtask không xoá qua API agent. */
export async function deleteTaskForAgent(session: AuthSession, code: string) {
  if (session.user.role !== "ADMIN") throw new AgentApiError(403, "Bot này không được xoá task (chỉ bot có vai trò ADMIN)");
  const ref = await resolveTaskRef(session, code);
  if (ref.kind === "subtask") throw new AgentApiError(400, "Không xoá subtask qua API agent");
  const res = await deleteWorkItem(ref.id);
  return { code: res.key ?? code.toUpperCase(), deleted: true };
}
