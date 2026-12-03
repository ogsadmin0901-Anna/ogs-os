import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { AgentApiError } from "@/lib/agent/api";
import { loadAdoptItem, type AdoptItem } from "@/lib/agent/discovery-facts";
import { markdownToHtml } from "@/lib/agent/markdown";
import { checkAdoptScope, type PlanProjectRef, type PlanWriter } from "@/lib/agent/plan-scope";
import { loadAgentProject, projectOfEpic, type AgentProject } from "@/lib/agent/projects";
import { getTaskDetail, resolveTaskId } from "@/lib/agent/tasks";
import { assertScope, inputError, spaceIdByKey, typeIdByName } from "@/lib/agent/task-write";
import { parseCreateDiscovery, type CreateDiscoveryBody, type TaskFields } from "@/lib/agent/task-write-model";
import { adoptBlockReason, adoptEpicDecision, discoveryCreateBlocker } from "@/lib/discovery-queue";
import { canBeProposed, DISCOVERY_SPACE_TYPE, isProposableTypeName } from "@/lib/intake";
import { applyCustomFieldDefaults, nextSpaceTaskNumber, topProposedBacklogOrder } from "@/lib/intake-access";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import { managerForCreate } from "@/lib/work-item-manager";

// Discovery qua POST / PATCH /api/agent/v1/tasks (Agent PO — token canPlan; spec 2026-11-10 mục 4.5):
//  - `discovery: true` → tạo mục Discovery (intake PROPOSED, có / không `project`) theo đúng luật đề xuất của người (proposeWorkItem),
//    trong 1 transaction; PO không tự đặt Làm ngay. Space có bảng Feedback → 409.
//  - `adoptFor` → đưa mục người đã quyết "Làm ngay" vào dự án bot lên plan: luật quyền ở checkAdoptScope (thuần, có test), luật mục
//    (đã nhận / đã vào dây chuyền / đã xong) ở adoptBlockReason. Ghi vẫn qua server action của người (task-write.ts).

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

async function adoptItemOrThrow(id: string): Promise<AdoptItem> {
  const item = await loadAdoptItem(id);
  if (!item) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  return item;
}

function assertNotBlocked(item: AdoptItem): void {
  const block = adoptBlockReason(item);
  if (block) throw new AgentApiError(block.status, block.message);
}

/** POST kèm `adoptFor` luôn có `project` (parseAdoptCreate) — projectForNewEpic đã kiểm dự án cùng space, bot sửa được dự án. */
export function adoptProjectForEpic(project: AgentProject | null): AgentProject {
  if (!project) throw new AgentApiError(400, `"adoptFor" khi tạo chỉ dùng cho Epic mới gắn dự án — gửi kèm "project"`);
  return project;
}

/**
 * Epic mới trong dự án cho mục `adoptFor`: đúng Agent lên plan, mục "Làm ngay" của chính dự án này, plan đã duyệt / chưa có plan. Trả id
 * mục Discovery.
 */
export async function assertAdoptCreate(session: AuthSession, writer: PlanWriter, adoptFor: string, project: AgentProject): Promise<string> {
  const item = await adoptItemOrThrow(await resolveTaskId(session, adoptFor));
  assertScope(checkAdoptScope(writer, { project, item }));
  assertNotBlocked(item);
  return item.id;
}

/** History của MỤC Discovery: Epic đã tạo cho nó qua `adoptFor` (newValue = mã Epic) — mỗi mục tối đa 1 Epic nhận. */
export const ADOPT_EPIC_FIELD = "adoptEpic";

async function taskIdOrNull(session: AuthSession, code: string): Promise<string | null> {
  try {
    return await resolveTaskId(session, code);
  } catch (err) {
    if (err instanceof AgentApiError && (err.status === 404 || err.status === 400)) return null;
    throw err;
  }
}

/**
 * Mỗi mục Discovery chỉ 1 Epic tạo qua `adoptFor` (không sinh Epic mồ côi khi bộ chạy thử lại, không dùng adoptFor để thêm Epic tuỳ ý vào
 * plan đã duyệt): Epic đã tạo còn nằm trong dự án → trả lại mã Epic đó (POST lặp = dùng lại, không tạo mới); còn tồn tại mà đã rời dự án
 * → 409; đã xoá → null (tạo được Epic mới).
 */
export async function existingAdoptEpic(session: AuthSession, itemId: string, projectId: string): Promise<string | null> {
  const last = await db.taskActivity.findFirst({
    where: { workItemId: itemId, field: ADOPT_EPIC_FIELD },
    orderBy: { createdAt: "desc" },
    select: { newValue: true },
  });
  const epicId = last?.newValue ? await taskIdOrNull(session, last.newValue) : null;
  const inProject = epicId !== null && (await projectOfEpic(epicId))?.id === projectId;
  const decision = adoptEpicDecision(last?.newValue ? { exists: epicId !== null, inProject } : null);
  if (decision === "create") return null;
  if (decision === "reuse") return last?.newValue ?? null;
  throw new AgentApiError(409, `Đã tạo Epic ${last?.newValue} cho mục này nhưng Epic không còn trong dự án — dùng "parent" là một Epic có sẵn của dự án`);
}

/** Ghi Epic vừa tạo cho mục (history của mục — đọc lại ở existingAdoptEpic). */
export async function recordAdoptEpic(itemId: string, epicCode: string, userId: string): Promise<void> {
  await db.taskActivity.create({ data: { workItemId: itemId, userId, field: ADOPT_EPIC_FIELD, oldValue: null, newValue: epicCode } });
}

/** `assignee` khi nhận: bot đang dùng (token chưa thu hồi / chưa hết hạn, tài khoản chưa khoá), không phải chính bot PO đang gọi. */
async function assertDevBot(username: string, callerId: string): Promise<void> {
  const now = new Date();
  const user = await db.user.findFirst({
    where: { username, locked: false, agentTokens: { some: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
    select: { id: true },
  });
  if (!user) throw new AgentApiError(400, `Cùng "adoptFor", "assignee" phải là bot Agent Dev đang dùng ("${username}" không phải)`);
  if (user.id === callerId) throw new AgentApiError(400, `Cùng "adoptFor", "assignee" là bot Agent Dev — không giao cho chính Agent PO`);
}

/**
 * PATCH kèm `adoptFor` lên chính mục: kiểm hết TRƯỚC khi ghi — mục đã gắn dự án; checkAdoptScope; chưa nhận / chưa vào dây chuyền;
 * `parent` là Epic của đúng dự án; `assignee` là bot; `deadline` ≤ ngày kết thúc dự án.
 */
export async function assertAdoptUpdate(session: AuthSession, writer: PlanWriter, id: string, input: TaskFields): Promise<{ spaceId: string }> {
  const item = await adoptItemOrThrow(id);
  if (!item.spaceId) throw new AgentApiError(400, "Task không thuộc space nào");
  if (!item.project) throw new AgentApiError(403, "Mục Discovery chưa gắn dự án — người chọn Dự án lúc quyết Làm ngay");
  const project: PlanProjectRef = { id: item.project.id, name: item.project.name, plannerId: item.project.plannerId, planStatus: item.project.planStatus };
  assertScope(checkAdoptScope(writer, { project, item }));
  assertNotBlocked(item);
  if (input.parent) {
    const parentId = await resolveTaskId(session, input.parent);
    const dest = await projectOfEpic(parentId);
    if (dest?.id !== project.id) throw new AgentApiError(403, `"parent" phải là Epic của dự án "${project.name}"`);
    const parent = await db.workItem.findUnique({ where: { id: parentId }, select: { planState: true } });
    if (parent?.planState === "da-bo") throw new AgentApiError(409, `"parent" là Epic đã bị bỏ — chọn Epic khác của dự án "${project.name}"`);
  }
  if (input.assignee) await assertDevBot(input.assignee, session.user.id);
  const end = ymd(item.project.endDate);
  if (input.deadline && end && input.deadline > end) {
    throw new AgentApiError(400, `"deadline" ${input.deadline} quá ngày kết thúc dự án (${end})`);
  }
  return { spaceId: item.spaceId };
}

/** Loại mặc định của mục Discovery: "Story" / "User Story" nếu có, không thì loại đề xuất được đầu tiên của space. */
async function discoveryTypeId(spaceId: string, name: string | undefined): Promise<string> {
  if (name) return typeIdByName(spaceId, name);
  const types = await db.workItemType.findMany({ where: { spaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const proposable = types.filter((t) => isProposableTypeName(t.name));
  const story = proposable.find((t) => /^(user )?story$/i.test(t.name.trim()));
  const hit = story ?? proposable[0];
  if (!hit) throw new AgentApiError(400, "Space không có loại nào đưa vào Discovery được (Story / Task)");
  return hit.id;
}

/**
 * POST /tasks { space, title, description?, type?, project?, discovery: true } → mục Discovery PROPOSED (gắn dự án nếu có) — 1 transaction:
 * số việc, thứ tự đầu "Cần quyết định", trường tuỳ chỉnh mặc định, mô tả (Markdown → HTML), dự án, lịch sử. Luật như đề xuất của người
 * (proposeWorkItem): quyền tạo việc trong space, space Scrum, loại đề xuất được. Space có bảng Feedback (tab Discovery = trang Feedback,
 * mục tạo ra không ai thấy để quyết) → 409.
 */
export async function createDiscoveryForAgent(session: AuthSession, body: unknown) {
  let input: CreateDiscoveryBody;
  try {
    input = parseCreateDiscovery(body);
  } catch (err) {
    inputError(err);
  }
  if ((body as Record<string, unknown>).discovery !== true) throw new AgentApiError(400, `"discovery" chỉ nhận true`);
  const spaceId = await spaceIdByKey(session, input.space);
  const space = await db.space.findUniqueOrThrow({ where: { id: spaceId }, select: { type: true, key: true } });
  const spaceBlock = discoveryCreateBlocker({ scrum: space.type === DISCOVERY_SPACE_TYPE, feedbackBoard: isFeedbackBoardSpaceKey(space.key), proposable: true });
  if (spaceBlock) throw new AgentApiError(spaceBlock.status, spaceBlock.message);
  const project = input.project ? (await loadAgentProject(session, input.project)).project : null;
  if (project && project.spaceId !== spaceId) throw new AgentApiError(400, `Dự án "${project.name}" không thuộc space ${input.space}`);
  const typeId = await discoveryTypeId(spaceId, input.type);
  const type = await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } });
  const typeBlock = discoveryCreateBlocker({ scrum: true, feedbackBoard: false, proposable: canBeProposed(type?.name, space.type) });
  if (typeBlock) throw new AgentApiError(typeBlock.status, typeBlock.message);
  const botId = session.user.id;
  // Người phụ trách: bot tạo → PIC dự án (nếu là người), không thì để trống.
  const managerId = await managerForCreate(session, {
    spaceId,
    typeName: type?.name ?? null,
    assigneeId: null,
    parentId: null,
    explicit: undefined,
    projectOwnerId: project?.ownerId ?? null,
  });
  const created = await db.$transaction(async (tx) => {
    const taskNumber = await nextSpaceTaskNumber(tx, spaceId);
    const backlogOrder = await topProposedBacklogOrder(tx, spaceId);
    const row = await tx.workItem.create({
      data: {
        title: normalizeWorkItemTitle(input.title),
        spaceId,
        taskNumber,
        backlogOrder,
        typeId,
        productId: project?.productId ?? null,
        description: input.descriptionMarkdown ? markdownToHtml(input.descriptionMarkdown) : null,
        status: "TODO",
        reporterId: botId,
        managerId,
        intake: "PROPOSED",
        discoveryProjectId: project?.id ?? null,
      },
      select: { id: true, taskNumber: true },
    });
    await applyCustomFieldDefaults(tx, row.id, spaceId, typeId);
    await tx.taskActivity.createMany({
      data: [
        { workItemId: row.id, userId: botId, field: "intake", oldValue: null, newValue: "PROPOSED" },
        ...(project ? [{ workItemId: row.id, userId: botId, field: "discoveryProject", oldValue: null, newValue: project.name }] : []),
      ],
    });
    return row;
  });
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return getTaskDetail(session, `${space.key}-${created.taskNumber}`);
}
