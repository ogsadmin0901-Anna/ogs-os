import "server-only";
import { db } from "@/lib/db";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { canAccessSpace, readableWorkItemWhere } from "@/lib/authz";
import { isSystemAdmin } from "@/lib/permissions";
import type { AuthSession } from "@/lib/require-auth";
import { chatPeopleWhere, humanUserWhere } from "@/lib/system-users";
import { AgentApiError } from "@/lib/agent/api";
import { markdownToHtml } from "@/lib/agent/markdown";
import { resolveTaskRef } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { assertNotDoneReopen, resolveFields } from "@/lib/agent/task-write";
import { TaskInputError, parseCreateTask, parseUpdateTask } from "@/lib/agent/task-write-model";
import { browseTasks, getTaskDetail, listAgentSpaces } from "@/lib/agent/tasks";
import { searchKnowledge } from "@/lib/agent/memory";
import { AGENT_ROLES, normalizeRole } from "@/lib/agent/memory-model";
import { getContext, productSubject, projectSubject } from "@/lib/mcp/get-context";
import { assertRepoReadable, listReadableRepos, RepoDeniedError } from "@/lib/github/access";
import { getTree, GithubApiError, githubOrg, listOrgRepos, readFile, searchCode } from "@/lib/github/client";
import { assertRef, assertRepoFullName, normalizeRepoPath, normalizeSearchQuery } from "@/lib/github/model";
import {
  createDiscussion,
  decideStories,
  getDiscussionDetail,
  listRecentDiscussions,
  sessionTargetLabel,
} from "@/lib/discussion/core";
import { absoluteUrl, decideReply, idsForPositions, pendingSessionsReply, savedReply, vnDayMonth } from "@/lib/discussion/model";
import { MobileApiError } from "@/lib/mobile/api";
import { listMyCalendar } from "@/lib/mobile/calendar";
import { addComment } from "@/actions/comments";
import { createMemoryFile, getMemoryFile, getMemoryTree, listMemoryFolderFiles, searchMemoryFiles, updateMemoryFile } from "@/actions/corp-memory";
import { createTimeBlock } from "@/actions/time-blocks";
import { createWorkItem, updateSubItem, updateWorkItem } from "@/actions/work-items";
import { linkProjectEpic, setEpicProject } from "@/actions/projects";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { isEpicTypeName } from "@/lib/agent/task-write-model";
import { PROJECT_EPICS_MAX } from "@/lib/agent/projects";
import { OVERVIEW_HANDLERS } from "@/lib/mcp/tools-overview";
import { logCreatedViaConnector } from "@/lib/mcp/created-via";
import { CRM_HANDLERS } from "@/lib/mcp/tools-crm";
import {
  DISCUSSION_LIST_MAX,
  KNOWLEDGE_DEFAULT,
  KNOWLEDGE_MAX,
  TOOL_DEFS,
  assertStoryKeys,
  positionList,
  ToolInputError,
  appendMarkdown,
  planMemoryWrite,
  VIA_CLAUDE_FIELD,
  assertKnownArgs,
  calendarRange,
  changedFieldsText,
  normalizeInstant,
  optBool,
  optLimit,
  optStatuses,
  optString,
  optUsernames,
  reqString,
  type ToolArgs,
} from "@/lib/mcp/tool-defs";

// Xử lý công cụ của connector MCP (docs/MCP.md). Chạy TRONG runAsMcpUser (lib/mcp/route.ts): mọi server action / hàm đọc gọi ở đây kiểm
// quyền theo người đã kết nối, y như Web — file này chỉ đổi tên / mã / username ↔ id và gọt dữ liệu cho gọn. Không có thao tác xoá.

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const DESCRIPTION_MAX = 20_000;
const COMMENT_TEXT_MAX = 4_000;
const COMMENTS_SHOWN = 20;
const MEMORY_CONTENT_MAX = 60_000;
const KNOWLEDGE_CONTENT_MAX = 4_000;
const SPACE_KEY = /^[A-Za-z][A-Za-z0-9]{0,9}$/;
const TASK_CODE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}$/;

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}… (đã cắt bớt)` : text);

/** Space theo mã mà người dùng có quyền `level` — không có / không quyền → cùng 1 câu (không lộ space người dùng không vào được). */
async function spaceByKey(session: AuthSession, rawKey: string, level: "read" | "create") {
  if (!SPACE_KEY.test(rawKey)) throw new ToolInputError(`Mã space "${rawKey}" không hợp lệ (vd EXC)`);
  const key = rawKey.toUpperCase();
  const space = await db.space.findUnique({ where: { key }, select: { id: true, key: true, name: true } });
  if (!space || !(await canAccessSpace(session, space.id, level))) {
    throw new ToolInputError(level === "create" ? `Không có space "${key}" hoặc bạn không có quyền tạo việc ở đó` : `Không có space "${key}" hoặc bạn không xem được`);
  }
  return space;
}

function taskCodeArg(args: ToolArgs, key = "code"): string {
  const code = reqString(args, key, 20).toUpperCase();
  if (!TASK_CODE.test(code)) throw new ToolInputError(`"${key}" phải là mã việc dạng KEY-12`);
  return code;
}

async function userIdByUsername(username: string): Promise<string> {
  // Như ô chọn người làm trên Web: không gồm tài khoản hệ thống (admin). Bot (agent AI) vẫn giao việc được.
  const user = await db.user.findFirst({ where: { AND: [{ username, locked: false }, chatPeopleWhere()] }, select: { id: true } });
  if (!user) throw new ToolInputError(`Không có người dùng "${username}" (hoặc đã khoá)`);
  return user.id;
}

/** 1 dòng lịch sử "thao tác qua Claude" trên việc — lỗi ghi lịch sử không làm hỏng thao tác đã xong. */
async function logViaClaude(ref: TaskRef, userId: string, what: string): Promise<void> {
  try {
    if (ref.kind === "subtask") await db.subtaskActivity.create({ data: { subtaskId: ref.id, userId, field: VIA_CLAUDE_FIELD, newValue: what } });
    else await db.taskActivity.create({ data: { workItemId: ref.id, userId, field: VIA_CLAUDE_FIELD, newValue: what } });
  } catch (err) {
    console.error("[mcp] không ghi được lịch sử qua Claude", err);
  }
}

type Row = Record<string, unknown>;

const compactTask = (t: Row) => ({
  code: t.code,
  // Mã hiển thị TASK-#### (OGS-35); công cụ vẫn nhận `code` (KEY-12).
  task_code: t.taskCode ?? null,
  title: t.title,
  type: t.type,
  status: t.status,
  // Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành… — lib/work-stage-model.ts); null = việc thường.
  stage: (t.stage as { label?: string } | null | undefined)?.label ?? null,
  priority: t.priority,
  space: (t.space as { key?: string } | null)?.key ?? null,
  assignee: t.assignee,
  assignee_username: t.assigneeUsername,
  deadline: t.deadline,
  updated_at: t.updatedAt,
});

async function taskDetail(session: AuthSession, code: string) {
  const d = (await getTaskDetail(session, code)) as Row;
  const comments = (d.comments as Row[] | undefined) ?? [];
  const subtasks = (d.subtasks as Row[] | undefined) ?? [];
  const extra =
    typeof d.id === "string"
      ? await db.workItem.findUnique({ where: { id: d.id }, select: { sprint: { select: { name: true, status: true } }, parentId: true } })
      : null;
  // Việc cha: chỉ hiện khi chính người dùng xem được nó (cùng luật đọc việc) — không lộ tên việc cha ở space / mức bảo mật khác.
  const parent = extra?.parentId
    ? await db.workItem.findFirst({
        where: { AND: [{ id: extra.parentId }, readableWorkItemWhere(session)] },
        select: { title: true, taskNumber: true, space: { select: { key: true } } },
      })
    : null;
  return {
    ...compactTask(d),
    reporter: d.reporter,
    manager: (d.manager as { name?: string } | null)?.name ?? null,
    labels: d.labels,
    sprint: extra?.sprint ?? null,
    parent: parent && parent.space && parent.taskNumber != null ? { code: `${parent.space.key}-${parent.taskNumber}`, title: parent.title } : (d.parent ?? null),
    project: (d.project as { name?: string } | null)?.name ?? null,
    ai_step: d.aiStateTitle ?? null,
    url: d.url ?? null,
    description: typeof d.description === "string" ? cut(d.description, DESCRIPTION_MAX) : null,
    comments_total: comments.length,
    comments: comments.slice(-COMMENTS_SHOWN).map((c) => ({
      author: c.author,
      at: c.createdAt,
      text: typeof c.text === "string" ? cut(c.text, COMMENT_TEXT_MAX) : "",
    })),
    subtasks: subtasks.map((s) => ({ code: s.code, title: s.title, status: s.status, progress: s.progress, assignee: s.assignee, deadline: s.deadline })),
    attachments: ((d.attachments as Row[] | undefined) ?? []).map((a) => a.fileName),
  };
}

/** Trường việc model gửi (không gồm code / space) — chỉ các key đã khai trong tool-defs (assertKnownArgs đã chặn key lạ). */
function taskBody(args: ToolArgs, skip: readonly string[]): Row {
  const body: Row = {};
  for (const [k, v] of Object.entries(args)) if (!skip.includes(k) && v !== undefined) body[k] = v;
  return body;
}

const SUBTASK_FIELDS = ["title", "description", "status", "priority", "assignee", "deadline"] as const;

async function updateSubtask(id: string, fields: ReturnType<typeof parseUpdateTask>, keys: readonly string[]) {
  const unsupported = keys.filter((k) => !(SUBTASK_FIELDS as readonly string[]).includes(k));
  if (unsupported.length > 0) throw new ToolInputError(`Subtask không đổi được: ${unsupported.join(", ")} (chỉ ${SUBTASK_FIELDS.join(", ")})`);
  const patch: Row = {};
  if (fields.title !== undefined) patch.title = fields.title;
  if (fields.descriptionMarkdown !== undefined) patch.description = fields.descriptionMarkdown === null ? "" : markdownToHtml(fields.descriptionMarkdown);
  if (fields.status !== undefined) patch.status = fields.status;
  if (fields.priority !== undefined) patch.priority = fields.priority;
  if (fields.assignee !== undefined) patch.assigneeId = fields.assignee === null ? null : await userIdByUsername(fields.assignee);
  if (fields.deadline !== undefined) patch.deadline = fields.deadline;
  await updateSubItem(id, patch);
}

// ---------- Epic trong dự án (ô `project` của create_task / update_task) ----------

const PROJECT_EPIC_ONLY =
  "\"project\" chỉ dùng cho Epic. Việc thường trong dự án: đặt parent = mã Epic của dự án (xem get_project)";

/** Dự án theo tên / id mà người dùng xem được + space của nó. */
async function projectByArg(session: AuthSession, value: string): Promise<{ id: string; name: string; spaceId: string; productId: string | null }> {
  const subject = await projectSubject(session, value);
  const row = subject.projectId
    ? await db.spaceProject.findUnique({ where: { id: subject.projectId }, select: { id: true, name: true, spaceId: true, productId: true } })
    : null;
  if (!row) throw new ToolInputError(`Không có dự án "${value}" hoặc bạn không xem được`);
  return row;
}

/** Kiểm TRƯỚC khi tạo Epic cho dự án (không sinh Epic mồ côi vì lỗi dễ đoán): cùng space, dự án còn chỗ. */
async function projectForNewEpic(session: AuthSession, value: string, space: { id: string; key: string }) {
  const project = await projectByArg(session, value);
  if (project.spaceId !== space.id) throw new ToolInputError(`Dự án "${project.name}" không thuộc space ${space.key} — tạo Epic ở space của dự án`);
  if ((await db.spaceProjectEpic.count({ where: { projectId: project.id } })) >= PROJECT_EPICS_MAX) {
    throw new ToolInputError(`Dự án "${project.name}" đã đủ ${PROJECT_EPICS_MAX} Epic`);
  }
  return project;
}

// ---------- Phiên trao đổi với Claude (lib/discussion/core.ts — cùng lõi với tab Discovery) ----------

const DISCUSSION_BOT_DENIED = "Bot không dùng được công cụ này";

function assertNotBot(session: AuthSession): void {
  if (session.user.role === "SYSTEM") throw new ToolInputError(DISCUSSION_BOT_DENIED);
}

/** project / product (tên hoặc id) → id; sản phẩm của dự án thắng product gửi kèm. Không đọc được / nhiều kết quả → ToolInputError. */
async function discussionScope(session: AuthSession, args: ToolArgs): Promise<{ projectId: string | null; productId: string | null }> {
  const projectArg = optString(args, "project", 160);
  const productArg = optString(args, "product", 160);
  const project = projectArg ? await projectSubject(session, projectArg) : null;
  const product = productArg && !project?.productId ? await productSubject(productArg) : null;
  return { projectId: project?.projectId ?? null, productId: project?.productId ?? product?.productId ?? null };
}

const osUrl = (path: string): string => absoluteUrl(process.env.MCP_PUBLIC_URL || process.env.NEXTAUTH_URL, path);

type Handler = (session: AuthSession, args: ToolArgs) => Promise<unknown>;

const HANDLERS: Record<string, Handler> = {
  list_spaces: (session) => listAgentSpaces(session),

  list_sprints: async (session, args) => {
    const space = await spaceByKey(session, reqString(args, "space", 10), "read");
    const select = { name: true, status: true, startDate: true, endDate: true, goal: true } as const;
    const [open, closed] = await Promise.all([
      db.sprint.findMany({ where: { spaceId: space.id, status: { not: "COMPLETED" } }, orderBy: [{ startDate: "asc" }], take: 30, select }),
      optBool(args, "include_completed")
        ? db.sprint.findMany({ where: { spaceId: space.id, status: "COMPLETED" }, orderBy: [{ endDate: "desc" }], take: 5, select })
        : Promise.resolve([]),
    ]);
    const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      space: space.key,
      sprints: [...open, ...closed].map((s) => ({ name: s.name, status: s.status, start: ymd(s.startDate), end: ymd(s.endDate), goal: s.goal ? cut(s.goal, 1_000) : null })),
    };
  },

  list_members: async (session, args) => {
    const space = await spaceByKey(session, reqString(args, "space", 10), "read");
    const members = await db.spaceMember.findMany({
      where: { spaceId: space.id, user: { locked: false, ...chatPeopleWhere() } },
      orderBy: { user: { name: "asc" } },
      take: 200,
      select: { user: { select: { username: true, name: true, jobTitle: true, agentTokens: { select: { id: true }, take: 1 } } } },
    });
    return {
      space: space.key,
      members: members.map(({ user }) => ({ username: user.username, name: user.name, job_title: user.jobTitle, is_bot: user.agentTokens.length > 0 })),
    };
  },

  my_tasks: async (session, args) => {
    const me = await db.user.findUnique({ where: { id: session.user.id }, select: { username: true } });
    if (!me?.username) throw new ToolInputError("Tài khoản chưa có username");
    const spaceKey = optString(args, "space", 10);
    const rows = await browseTasks(session, {
      spaceKey: spaceKey ? (await spaceByKey(session, spaceKey, "read")).key : undefined,
      statuses: optStatuses(args) ?? ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"],
      assignee: me.username,
      currentSprint: optBool(args, "current_sprint"),
      limit: optLimit(args, DEFAULT_LIMIT, MAX_LIMIT),
    });
    return { count: rows.length, tasks: rows.map(compactTask) };
  },

  search_tasks: async (session, args) => {
    const spaceKey = optString(args, "space", 10);
    const rows = await browseTasks(session, {
      spaceKey: spaceKey ? (await spaceByKey(session, spaceKey, "read")).key : undefined,
      statuses: optStatuses(args) ?? [],
      assignee: optString(args, "assignee", 100)?.replace(/^@/, ""),
      q: optString(args, "q", 200),
      currentSprint: optBool(args, "current_sprint"),
      limit: optLimit(args, DEFAULT_LIMIT, MAX_LIMIT),
    });
    return { count: rows.length, tasks: rows.map(compactTask) };
  },

  get_task: (session, args) => taskDetail(session, taskCodeArg(args)),

  create_task: async (session, args) => {
    const space = await spaceByKey(session, reqString(args, "space", 10), "create");
    const body = taskBody(args, ["space", "project"]);
    const projectName = optString(args, "project", 160);
    // Epic mới cho dự án: bỏ type = Epic; loại khác + project → nhắc dùng parent.
    if (projectName) {
      if (body.type === undefined) body.type = EPIC_TYPE_NAME;
      else if (typeof body.type !== "string" || !isEpicTypeName(body.type)) throw new ToolInputError(PROJECT_EPIC_ONLY);
    }
    const project = projectName ? await projectForNewEpic(session, projectName, space) : null;
    // Bỏ type → "Task" nếu space có loại đó (Epic / Subtask không phải loại để chọn nhanh).
    if (body.type === undefined) {
      const task = await db.workItemType.findFirst({ where: { spaceId: space.id, name: { equals: "Task", mode: "insensitive" } }, select: { name: true } });
      if (task) body.type = task.name;
    }
    const input = parseCreateTask({ ...body, space: space.key });
    const fields = await resolveFields(session, space.id, input);
    // Sản phẩm mặc định = sản phẩm của dự án (như nút thêm nhóm trên trang dự án).
    const productId = project?.productId ?? undefined;
    const item = await createWorkItem({ ...fields, title: input.title, spaceId: space.id, ...(productId ? { productId } : {}) } as Parameters<typeof createWorkItem>[0]);
    const code = `${space.key}-${item.taskNumber}`;
    await logViaClaude({ kind: "workItem", id: item.id, spaceId: space.id }, session.user.id, project ? `Tạo Epic cho dự án ${project.name}` : "Tạo việc");
    await logCreatedViaConnector(item.id, session.user.id);
    if (project) {
      // Gắn bằng đúng server action của trang dự án (kiểm quyền sửa dự án). Hỏng → Epic vẫn ở Backlog, báo rõ.
      try {
        await linkProjectEpic({ projectId: project.id, epicId: item.id });
      } catch (err) {
        if (!(err instanceof ActionError)) throw err;
        throw new ToolInputError(`Đã tạo ${code} nhưng chưa gắn được vào dự án "${project.name}": ${actionErrorMessage(err, err.message)} — Epic vẫn ở Backlog`);
      }
    }
    return taskDetail(session, code);
  },

  update_task: async (session, args) => {
    const code = taskCodeArg(args);
    const body = taskBody(args, ["code", "project"]);
    const hasProject = Object.hasOwn(args, "project") && args.project !== undefined;
    const keys = [...Object.keys(body), ...(hasProject ? ["project"] : [])];
    if (keys.length === 0) throw new ToolInputError("Chưa có trường nào để sửa");
    const hasFields = Object.keys(body).length > 0;
    const fields = hasFields ? parseUpdateTask(body) : null;
    const ref = await resolveTaskRef(session, code);
    // OGS-314: việc đã Xong → MCP không đổi về trạng thái mở (chỉ người mở lại bằng tay trên Ogs OS) — báo lỗi, không ghi gì.
    if (fields?.status !== undefined) await assertNotDoneReopen({ kind: ref.kind, id: ref.id }, fields.status);
    if (ref.kind === "subtask") {
      if (hasProject) throw new ToolInputError(PROJECT_EPIC_ONLY);
      if (fields) await updateSubtask(ref.id, fields, keys);
    } else {
      if (!ref.spaceId) throw new ToolInputError("Việc không thuộc space nào");
      if (hasProject) {
        // Kiểm là Epic TRƯỚC khi ghi các trường khác — không để sửa nửa chừng.
        const item = await db.workItem.findUnique({ where: { id: ref.id }, select: { workItemType: { select: { name: true } } } });
        if (!isEpicTypeName(item?.workItemType?.name ?? "")) throw new ToolInputError(PROJECT_EPIC_ONLY);
      }
      if (fields) await updateWorkItem(ref.id, await resolveFields(session, ref.spaceId, fields));
      if (hasProject) {
        // setEpicProject tự kiểm: là Epic, sửa được Epic + dự án cũ / mới, cùng space, còn chỗ.
        const value = args.project === null ? null : optString(args, "project", 160);
        const projectId = value ? (await projectByArg(session, value)).id : null;
        await setEpicProject({ epicId: ref.id, projectId });
      }
    }
    await logViaClaude(ref, session.user.id, changedFieldsText(keys));
    return taskDetail(session, code);
  },

  add_comment: async (session, args) => {
    const code = taskCodeArg(args);
    const text = reqString(args, "text", 20_000);
    const ref = await resolveTaskRef(session, code);
    const content = `${markdownToHtml(text)}<p><em>— gửi qua Claude</em></p>`;
    await addComment({ content, ...(ref.kind === "subtask" ? { subtaskId: ref.id } : { workItemId: ref.id }) });
    return { ok: true, code, message: "Đã thêm bình luận" };
  },

  my_calendar: async (_session, args) => {
    const { from, to } = calendarRange(args, new Date());
    const range = await listMyCalendar(new URLSearchParams({ from, to }));
    return {
      from: range.from,
      to: range.to,
      items: range.items.map((i) => ({
        kind: i.kind,
        title: i.title,
        start: i.start,
        end: i.end,
        all_day: i.allDay,
        task: i.workItemKey,
        space: i.spaceName,
        notes: i.description ? cut(i.description, 1_000) : null,
        meet_url: i.meetUrl,
        organizer: i.organizerName,
        done: i.done,
      })),
    };
  },

  create_event: async (session, args) => {
    const startAt = normalizeInstant(reqString(args, "start", 40), "start");
    const endAt = normalizeInstant(reqString(args, "end", 40), "end");
    const usernames = optUsernames(args, "attendees", 30);
    const attendees = usernames.length
      ? // Như ô chọn người tham dự trên Web: chỉ nhân viên thật (không bot, không tài khoản hệ thống).
        await db.user.findMany({ where: { AND: [{ username: { in: usernames }, locked: false }, humanUserWhere()] }, select: { id: true, username: true, name: true } })
      : [];
    const missing = usernames.filter((u) => !attendees.some((a) => a.username === u));
    if (missing.length > 0) throw new ToolInputError(`Không có người dùng: ${missing.join(", ")} (xem list_members)`);
    const taskCode = args.task === undefined || args.task === null ? null : taskCodeArg(args, "task");
    const ref = taskCode ? await resolveTaskRef(session, taskCode) : null;
    const block = await createTimeBlock({
      title: optString(args, "title", 300),
      notes: optString(args, "notes", 5_000) ?? null,
      startAt,
      endAt,
      attendeeIds: attendees.map((a) => a.id),
      ...(ref?.kind === "subtask" ? { subtaskId: ref.id } : ref ? { workItemId: ref.id } : {}),
      ...(args.google_meet !== undefined && { googleMeet: optBool(args, "google_meet") }),
    });
    return {
      ok: true,
      title: block.title,
      start: block.startAt,
      end: block.endAt,
      attendees: block.attendees.map((a) => a.name),
      task: taskCode,
      meet_url: (block as { meetUrl?: string | null }).meetUrl ?? null,
    };
  },

  search_memory: async (_session, args) => {
    const hits = await searchMemoryFiles(reqString(args, "q", 100));
    return {
      count: hits.length,
      files: hits.map((h) => ({ id: h.id, path: h.path, summary: h.summary, snippet: h.snippet, source: h.source, updated_at: h.updatedAt })),
    };
  },

  list_memory: async (_session, args) => {
    const folderId = optString(args, "folder_id", 40);
    if (!folderId) {
      const tree = await getMemoryTree();
      const flat: { id: string; name: string; depth: number; files: number; files_in_subtree: number }[] = [];
      const walk = (nodes: typeof tree) => {
        for (const n of nodes) {
          flat.push({ id: n.id, name: n.name, depth: n.depth, files: n.fileCount, files_in_subtree: n.totalCount });
          walk(n.children);
        }
      };
      walk(tree);
      return { folders: flat };
    }
    const files = await listMemoryFolderFiles(folderId);
    return { folder_id: folderId, files: files.map((f) => ({ id: f.id, name: f.name, summary: f.summary, source: f.source, updated_at: f.updatedAt, updated_by: f.updatedByName })) };
  },

  read_memory: async (_session, args) => {
    const file = await getMemoryFile(reqString(args, "id", 40));
    return { id: file.id, path: file.path, source: file.source, updated_at: file.updatedAt, updated_by: file.updatedByName, content_md: cut(file.contentMd, MEMORY_CONTENT_MAX) };
  },

  // Ghi qua đúng server action của trang Bộ nhớ (quyền thấy thư mục, file tự nạp chỉ đọc, trùng tên, lịch sử phiên bản) — không xoá.
  write_memory: async (_session, args) => {
    const plan = planMemoryWrite(args);
    if (plan.kind === "create") {
      const { id } = await createMemoryFile({ folderId: plan.folderId, name: plan.name, contentMd: plan.content, note: plan.note });
      const file = await getMemoryFile(id);
      return { ok: true, action: "created", id: file.id, path: file.path };
    }
    const current = await getMemoryFile(plan.id);
    const contentMd = plan.mode === "append" ? appendMarkdown(current.contentMd, plan.content) : plan.content;
    // expectedUpdatedAt: người khác vừa lưu trong lúc này → báo lỗi, không ghi đè bản của họ.
    await updateMemoryFile({ id: current.id, contentMd, ...(plan.name && { name: plan.name }), note: plan.note, expectedUpdatedAt: current.updatedAt });
    const saved = await getMemoryFile(current.id);
    return { ok: true, action: plan.mode === "append" ? "appended" : "replaced", id: saved.id, path: saved.path };
  },

  // Gói bối cảnh dự án / sản phẩm / việc — quyền + cách chọn file: lib/mcp/get-context.ts.
  get_context: (session, args) => getContext(session, args),

  // Lưu phiên + US chờ duyệt + file tóm tắt (createDiscussion: quyền tạo mục ở space đích, kiểm đầu vào, chọn space).
  save_discussion: async (session, args) => {
    assertNotBot(session);
    assertStoryKeys(args);
    const scope = await discussionScope(session, args);
    if (!scope.projectId && !scope.productId) throw new ToolInputError("Truyền project (tên / id dự án) hoặc product (tên sản phẩm) đang bàn");
    const created = await createDiscussion(session, {
      ...scope,
      spaceKey: optString(args, "space", 10) ?? null,
      title: args.title,
      summary: args.summary,
      stories: args.stories,
    });
    return {
      ok: true,
      session_id: created.id,
      space: created.spaceKey,
      target: created.target,
      url: created.url,
      stories: created.stories.map((s) => ({ number: s.position, title: s.title })),
      memory_saved: created.memoryFileId !== null,
      say: savedReply({ target: created.target, stories: created.stories }),
    };
  },

  // Số người nói → id US (theo phiên), rồi decideStories (bỏ qua + báo số lạ / đã quyết).
  decide_stories: async (session, args) => {
    assertNotBot(session);
    const sessionId = reqString(args, "session_id", 40);
    const add = positionList(args, "add");
    const drop = positionList(args, "drop");
    if (add.length + drop.length === 0) throw new ToolInputError('Truyền "add" và / hoặc "drop" (số US người dùng chọn)');
    const before = (await getDiscussionDetail(session, sessionId)).detail;
    const addMap = idsForPositions(before.stories, add);
    const dropMap = idsForPositions(before.stories, drop);
    const unknown = [...new Set([...addMap.unknown, ...dropMap.unknown])].map((position) => ({ position, reason: "không có số này trong phiên" }));
    const result =
      addMap.ids.length + dropMap.ids.length > 0
        ? await decideStories(session, sessionId, { add: addMap.ids, drop: dropMap.ids })
        : { added: [], dropped: [], skipped: [], pendingLeft: before.pendingCount };
    const after = await getDiscussionDetail(session, sessionId);
    const pending = after.detail.stories.filter((s) => s.status === "PENDING").map((s) => ({ position: s.position, title: s.title }));
    const skipped = [...result.skipped.map((s) => ({ position: s.position, reason: s.reason })), ...unknown];
    return {
      ok: true,
      session_id: sessionId,
      added: result.added.map((a) => ({ number: a.position, code: a.label, url: osUrl(a.href) })),
      dropped: result.dropped.map((d) => d.position),
      skipped: skipped.map((s) => ({ number: s.position, reason: s.reason })),
      pending: pending.map((p) => ({ number: p.position, title: p.title })),
      url: after.url,
      say: decideReply(sessionTargetLabel(after.detail), { added: result.added, dropped: result.dropped, skipped, pending }),
    };
  },

  list_discussions: async (session, args) => {
    assertNotBot(session);
    const scope = await discussionScope(session, args);
    const pendingOnly = args.pending_only === undefined || args.pending_only === null ? true : optBool(args, "pending_only");
    // Có dự án → lọc theo dự án (phiên cũ có thể chưa gắn sản phẩm của dự án).
    const filter = scope.projectId ? { projectId: scope.projectId, productId: null } : scope;
    const rows = await listRecentDiscussions(session, { ...filter, pendingOnly, limit: DISCUSSION_LIST_MAX });
    return {
      count: rows.length,
      sessions: rows.map((r) => ({
        session_id: r.id,
        title: r.title,
        date: vnDayMonth(new Date(r.createdAt)),
        by: r.createdBy,
        project: r.project?.name ?? null,
        product: r.product?.name ?? null,
        pending_count: r.pendingCount,
        total: r.totalCount,
        pending: r.pending.map((p) => ({ number: p.position, title: p.title })),
        url: r.url,
      })),
      say: pendingSessionsReply(rows.map((r) => ({ title: r.title, createdAt: new Date(r.createdAt), createdBy: r.createdBy, pending: r.pending }))),
    };
  },

  // Kho bài học agent: CHỈ ADMIN (như trang Training); mục ACTIVE, dùng chung + space người dùng đọc được (lib/agent/memory.ts searchKnowledge). Chỉ đọc.
  search_knowledge: async (session, args) => {
    // Cùng quyền với trang Training (chỉ Admin xem / dạy kho bài học) — kho có quy ước nội bộ của mọi vai (kể cả kế toán, CSKH).
    if (!isSystemAdmin(session)) throw new ToolInputError("Chỉ Admin xem được kho bài học của agent");
    const q = reqString(args, "q", 500);
    const rawRole = optString(args, "role", 30);
    const role = rawRole ? normalizeRole(rawRole) : null;
    if (role && !(AGENT_ROLES as readonly string[]).includes(role)) throw new ToolInputError(`"role" chỉ nhận: ${AGENT_ROLES.join(", ")}`);
    const items = await searchKnowledge(session, { q, role, limit: optLimit(args, KNOWLEDGE_DEFAULT, KNOWLEDGE_MAX) });
    return {
      count: items.length,
      items: items.map((i) => ({
        title: i.title,
        summary: i.summary,
        kind: i.kind,
        roles: i.roles,
        space: i.space,
        updated_at: i.updatedAt,
        content: cut(i.content, KNOWLEDGE_CONTENT_MAX),
      })),
    };
  },

  list_repos: async (session) => {
    // Danh sách repo lấy thẳng từ GitHub (tên, mô tả, private / archived) + can_read_code theo quyền của người này (lib/github/access.ts).
    // GitHub lỗi (thiếu token, giới hạn lượt gọi) → vẫn trả các repo đọc được từ DB, kèm github_error.
    const readable = await listReadableRepos(session);
    const access = (r: (typeof readable)[number] | undefined) => ({
      can_read_code: Boolean(r),
      open_to_all: r?.openToAll ?? false,
      spaces: (r?.spaces ?? []).map((s) => ({ key: s.spaceKey, name: s.spaceName, security_level: s.securityLevel })),
    });
    let org: Awaited<ReturnType<typeof listOrgRepos>>;
    try {
      org = await listOrgRepos();
    } catch (err) {
      if (!(err instanceof GithubApiError)) throw err;
      return {
        org: githubOrg(),
        github_error: err.message,
        count: readable.length,
        repos: readable.map((r) => ({ repo: r.githubRepo, ...access(r) })),
      };
    }
    const readableByName = new Map(readable.map((r) => [r.githubRepo.toLowerCase(), r]));
    return {
      org: githubOrg(),
      count: org.repos.length,
      readable_count: org.repos.filter((r) => readableByName.has(r.fullName.toLowerCase())).length,
      truncated: org.truncated,
      repos: org.repos.map((r) => ({
        repo: r.fullName,
        description: r.description,
        private: r.private,
        archived: r.archived,
        default_branch: r.defaultBranch,
        ...access(readableByName.get(r.fullName.toLowerCase())),
      })),
    };
  },

  get_tree: async (session, args) => {
    const repo = repoArg(args);
    await assertRepoReadable(session, repo);
    const ref = refArg(args);
    const path = githubInput(() => normalizeRepoPath(optString(args, "path", 300) ?? ""));
    const recursive = optBool(args, "recursive");
    const { commit, entries, truncated } = await getTree(repo, ref, path, recursive);
    return { repo, ref: ref ?? "nhánh mặc định", commit, path: path || "/", recursive, count: entries.length, truncated, entries };
  },

  read_file: async (session, args) => {
    const repo = repoArg(args);
    await assertRepoReadable(session, repo);
    const ref = refArg(args);
    const path = githubInput(() => normalizeRepoPath(reqString(args, "path", 300)));
    if (!path) throw new ToolInputError("Thiếu đường dẫn file (path)");
    const file = await readFile(repo, ref, path);
    if (file.kind === "dir") return { repo, path, note: "Đây là thư mục — dùng get_tree để xem file bên trong" };
    if (file.kind === "binary") return { repo, path, size: file.size, note: "File nhị phân hoặc quá lớn — không đọc nội dung được" };
    return { repo, path, size: file.size, truncated: file.truncated, content: file.content };
  },

  search_code: async (session, args) => {
    const repo = repoArg(args);
    await assertRepoReadable(session, repo);
    const q = githubInput(() => normalizeSearchQuery(reqString(args, "q", 200)));
    const { total, hits } = await searchCode(repo, q);
    return { repo, q, total, count: hits.length, hits };
  },
};

export type ToolOutcome = { ok: true; data: unknown } | { ok: false; message: string };

/** Tham số repo / nhánh cho công cụ GitHub: lỗi định dạng → câu cho model đọc. */
function repoArg(args: ToolArgs): string {
  return githubInput(() => assertRepoFullName(reqString(args, "repo", 140)));
}
function refArg(args: ToolArgs): string | undefined {
  const raw = optString(args, "ref", 200);
  return raw === undefined ? undefined : githubInput(() => assertRef(raw));
}
function githubInput<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw new ToolInputError(err instanceof Error ? err.message : "Tham số không hợp lệ");
  }
}

/** Lỗi nghiệp vụ (thiếu quyền, không tìm thấy, tham số sai) → câu cho model đọc; lỗi lạ → ghi log, không lộ chi tiết. */
function failure(err: unknown): string {
  if (err instanceof ToolInputError || err instanceof TaskInputError) return err.message;
  if (err instanceof AgentApiError || err instanceof MobileApiError) return err.message;
  if (err instanceof GithubApiError || err instanceof RepoDeniedError) return err.message;
  if (err instanceof ActionError) return actionErrorMessage(err, err.message);
  console.error("[mcp] lỗi công cụ", err);
  return "Lỗi máy chủ, thử lại sau";
}

const ALL_HANDLERS: Record<string, Handler> = { ...HANDLERS, ...OVERVIEW_HANDLERS, ...CRM_HANDLERS };

export const hasTool = (name: string): boolean => Object.hasOwn(ALL_HANDLERS, name);

export async function callTool(session: AuthSession, name: string, args: ToolArgs): Promise<ToolOutcome> {
  const def = TOOL_DEFS.find((t) => t.name === name);
  const handler = Object.hasOwn(ALL_HANDLERS, name) ? ALL_HANDLERS[name] : undefined;
  if (!def || !handler) return { ok: false, message: `Không có công cụ "${name}"` };
  try {
    assertKnownArgs(def, args);
    return { ok: true, data: await handler(session, args) };
  } catch (err) {
    return { ok: false, message: failure(err) };
  }
}
