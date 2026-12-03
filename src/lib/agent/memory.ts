import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { AgentApiError } from "@/lib/agent/api";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import { loadAgentProject } from "@/lib/agent/projects";
import { resolveTaskId, taskCode } from "@/lib/agent/tasks";
import { assertSpaceAccess, canAccessSpace, listReadableSpaceIds } from "@/lib/authz";
import { R2_PUBLIC_URL } from "@/lib/r2";
import { allowedMimeType, ATTACHMENT_TYPES } from "@/lib/upload-route";
import { buildContext, contextQuery, type BuiltContext, type ContextRow } from "@/lib/agent/memory-context";
import {
  assertNoSecret,
  findSecret,
  BOT_EDIT_FORBIDDEN,
  botCanSee,
  botCreatePolicy,
  canSupersede,
  CONTEXT_LIMITS,
  fileNameFromKey,
  MemoryForbiddenError,
  MemoryInputError,
  memoryId,
  normalizeRoles,
  parseContextParams,
  parseCreateMemory,
  parseSearchMemory,
  publicR2Key,
  roleMatchValues,
  type MemoryContext,
  type MemoryContextInput,
  type MemoryFileLink,
  type MemorySearchInput,
} from "@/lib/agent/memory-model";

// Bộ nhớ Agent (EXC-905 / 906) cho /api/agent/v1/memory*. MỌI request ở đây là BOT (token agent) — kể cả bot vai trò ADMIN.
// Người (ADMIN hệ thống) soạn / sửa / duyệt / lưu trữ / gắn ảnh trên trang Users → Agent AI → Training, không qua route này.
//
// Quyền của bot (spec docs/superpowers/specs/2026-11-10-agent-knowledge-design.md mục 4):
//  - Đọc / tìm / context: CHỈ mục ACTIVE chưa hết hạn — dùng chung (spaceId null) + space bot xem được (như người thật, docs/AUTHZ.md).
//  - Tạo: CHỈ DRAFT (status gửi lên bị bỏ qua), bắt buộc space + quyền "issue.create" trong space (botCreatePolicy). Muốn đổi mục có sẵn:
//    tạo DRAFT supersedes=<id> — mục cũ VẪN ACTIVE tới khi người duyệt bản nháp (trang Training) mới chuyển ARCHIVED.
//  - Sửa / duyệt / lưu trữ / gắn ảnh: không (PATCH /memory/<id>, POST /memory/<id>/files → 403 — rejectBotEdit).
//  - Không có xoá cứng: thôi dùng = status ARCHIVED.
//
// Tìm: lọc (space / repo / vai / loại / tag / task) → full-text cột "search" (bỏ dấu, prisma/manual-migrations/2026-11-09a-agent-memory.sql):
// khớp ĐỦ mọi từ trước, thiếu thì bổ sung kết quả khớp MỘT SỐ từ. Trả dạng gọn (tiêu đề + tóm tắt) + searchId; agent mở chi tiết mục cần
// bằng GET /memory/<id>?searchId=… (ghi vào nhật ký mục nào được dùng → biết khi nào tìm theo chữ không đủ, cần thêm vector).
//
// Context (GET /memory/context, bộ chạy gọi 1 lần mỗi việc): mục Luôn đưa của vai + mục liên quan tìm theo task / dự án — ghép bằng
// memory-context.ts (trần độ dài); mục đưa ra ghi vào nhật ký tìm (usedIds) + tăng useCount.
// Ngoại lệ duy nhất không phải bot: previewMemoryContext — admin xem thử context trên trang Training (cùng cách chọn, không ghi gì).

function inputError(err: unknown): never {
  if (err instanceof MemoryForbiddenError) throw new AgentApiError(403, err.message);
  if (err instanceof MemoryInputError) throw new AgentApiError(400, err.message);
  throw err;
}

function parse<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    inputError(err);
  }
}

const NOT_FOUND = "Memory không tồn tại, chưa được duyệt hoặc bạn không có quyền xem";
/** Mục Luôn đưa nạp tối đa mỗi lần (trần ký tự cắt tiếp trong buildContext). */
const PINNED_ROWS_MAX = 200;

// ---------- Quyền ----------

/** Id space từ mã (đã kiểm xem được). */
async function spaceIdByKey(session: AuthSession, key: string): Promise<string> {
  const space = await db.space.findUnique({ where: { key }, select: { id: true } });
  if (!space) throw new AgentApiError(404, `Không có space "${key}"`);
  return assertSpaceAccess(session, space.id, "read");
}

async function canRead(session: AuthSession, spaceId: string | null): Promise<boolean> {
  return spaceId === null || canAccessSpace(session, spaceId, "read");
}

/** Bot thấy mục: ACTIVE chưa hết hạn + đọc được space (hoặc dùng chung). */
async function botVisible(session: AuthSession, row: Pick<ContextRow, "status" | "expiresAt"> & { spaceId: string | null }): Promise<boolean> {
  return botCanSee(row, new Date()) && (await canRead(session, row.spaceId));
}

/** PATCH /memory/<id>, POST /memory/<id>/files — bot (mọi token, kể cả bot vai trò ADMIN) không sửa / duyệt / lưu trữ / gắn ảnh. */
export function rejectBotEdit(): never {
  throw new AgentApiError(403, BOT_EDIT_FORBIDDEN);
}

// ---------- Đọc ra ----------

const LIST_SELECT = {
  id: true,
  title: true,
  summary: true,
  kind: true,
  status: true,
  tags: true,
  roles: true,
  repo: true,
  updatedAt: true,
  space: { select: { key: true } },
  sourceTask: { select: { taskNumber: true, space: { select: { key: true } } } },
  _count: { select: { files: true } },
} satisfies Prisma.AgentMemorySelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  content: true,
  spaceId: true,
  createdById: true,
  supersedesId: true,
  supersededBy: { select: { id: true }, orderBy: { createdAt: "asc" } },
  createdBy: { select: { username: true, name: true } },
  reviewedBy: { select: { username: true } },
  reviewedAt: true,
  useCount: true,
  lastUsedAt: true,
  expiresAt: true,
  createdAt: true,
  files: {
    select: { id: true, fileUrl: true, fileName: true, fileSize: true, mimeType: true, caption: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.AgentMemorySelect;

type ListRow = Prisma.AgentMemoryGetPayload<{ select: typeof LIST_SELECT }>;
type DetailRow = Prisma.AgentMemoryGetPayload<{ select: typeof DETAIL_SELECT }>;

function serializeListItem(row: ListRow) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    kind: row.kind,
    status: row.status,
    tags: row.tags,
    roles: normalizeRoles(row.roles),
    repo: row.repo,
    space: row.space?.key ?? null,
    sourceTask: row.sourceTask ? taskCode(row.sourceTask) : null,
    fileCount: row._count.files,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeDetail(row: DetailRow) {
  return {
    ...serializeListItem(row),
    content: row.content,
    supersedesId: row.supersedesId,
    supersededBy: row.supersededBy.map((m) => m.id),
    createdBy: row.createdBy?.username ?? null,
    createdByName: row.createdBy?.name ?? null,
    reviewedBy: row.reviewedBy?.username ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    useCount: row.useCount,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    files: row.files.map((f) => ({
      id: f.id,
      url: f.fileUrl,
      fileName: f.fileName,
      fileSize: f.fileSize,
      mimeType: f.mimeType,
      isImage: f.mimeType?.startsWith("image/") ?? false,
      caption: f.caption,
    })),
  };
}

/** Chi tiết mục bot xem được (ACTIVE, chưa hết hạn, space đọc được). */
async function loadDetail(session: AuthSession, id: string): Promise<DetailRow> {
  const row = await db.agentMemory.findUnique({ where: { id }, select: DETAIL_SELECT });
  if (!row || !(await botVisible(session, row))) throw new AgentApiError(404, NOT_FOUND);
  return row;
}

/** Tăng số lần dùng — SQL thô để không làm nhảy updatedAt (@updatedAt = "nội dung sửa lần cuối", pinned xếp theo cột này). */
async function markUsed(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.$executeRaw`UPDATE "agent_memory" SET "useCount" = "useCount" + 1, "lastUsedAt" = now() WHERE "id" IN (${Prisma.join(ids)})`;
}

// ---------- Tìm ----------

type Hit = { id: string; rank: number };
type MatchKind = "all-words" | "some-words" | "filter";

/** Điều kiện SQL (bí danh m): mục bot đọc được — ACTIVE, chưa hết hạn, `spaceId` + dùng chung, hoặc dùng chung + mọi space đọc được. */
async function visibleConds(session: AuthSession, spaceId: string | null): Promise<Prisma.Sql[]> {
  const base = [Prisma.sql`m."status" = 'ACTIVE'`, Prisma.sql`(m."expiresAt" IS NULL OR m."expiresAt" > now())`];
  if (spaceId) return [...base, Prisma.sql`(m."spaceId" = ${spaceId} OR m."spaceId" IS NULL)`];
  const readable = await listReadableSpaceIds(session);
  if (readable === "ALL") return base;
  const scope = readable.length > 0 ? Prisma.sql`(m."spaceId" IS NULL OR m."spaceId" IN (${Prisma.join(readable)}))` : Prisma.sql`m."spaceId" IS NULL`;
  return [...base, scope];
}

/** Mục áp cho vai: roles rỗng (mọi vai) hoặc chứa vai — "po" khớp cả "pm" cũ. */
function roleCond(role: string): Prisma.Sql {
  const matches = roleMatchValues(role).map((r) => Prisma.sql`${r} = ANY(m."roles")`);
  return Prisma.sql`(cardinality(m."roles") = 0 OR ${Prisma.join(matches, " OR ")})`;
}

function filterConds(input: MemorySearchInput, taskId: string | null): Prisma.Sql[] {
  return [
    ...(input.repo ? [Prisma.sql`(m."repo" IS NULL OR m."repo" = ${input.repo})`] : []),
    ...(input.role ? [roleCond(input.role)] : []),
    ...(input.kind ? [Prisma.sql`m."kind" = ${input.kind}::"AgentMemoryKind"`] : []),
    ...(input.tag ? [Prisma.sql`${input.tag} = ANY(m."tags")`] : []),
    ...(taskId ? [Prisma.sql`m."sourceTaskId" = ${taskId}`] : []),
  ];
}

/** Xếp hạng trong `where`: có q → khớp ĐỦ mọi từ trước, thiếu thì bổ sung mục khớp MỘT SỐ từ; không q → mới sửa nhất. */
async function rankMemory(where: Prisma.Sql, q: string | null, limit: number): Promise<{ hits: Hit[]; matched: Map<string, MatchKind> }> {
  const matched = new Map<string, MatchKind>();
  const hits: Hit[] = [];
  if (!q) {
    const rows = await db.$queryRaw<Hit[]>`
      SELECT m."id", 0::float8 AS "rank" FROM "agent_memory" m WHERE ${where}
      ORDER BY m."updatedAt" DESC LIMIT ${limit}`;
    for (const h of rows) {
      hits.push(h);
      matched.set(h.id, "filter");
    }
    return { hits, matched };
  }

  const ranked = (tsquery: Prisma.Sql) => db.$queryRaw<Hit[]>`
    SELECT m."id", ts_rank(m."search", q)::float8 AS "rank"
    FROM "agent_memory" m, ${tsquery} q
    WHERE ${where} AND m."search" @@ q
    ORDER BY "rank" DESC, m."useCount" DESC, m."updatedAt" DESC
    LIMIT ${limit}`;

  // 1. Khớp ĐỦ mọi từ (cú pháp websearch: "cụm từ", -loại trừ, or).
  for (const h of await ranked(Prisma.sql`websearch_to_tsquery('simple', public.agent_memory_unaccent(${q}))`)) {
    hits.push(h);
    matched.set(h.id, "all-words");
  }
  // 2. Thiếu → bổ sung mục khớp MỘT SỐ từ (OR), xếp sau.
  if (hits.length < limit) {
    // plainto_tsquery cho "'gio' & 'vn'" → đổi & thành | rồi dựng lại (FROM chỉ nhận lời gọi hàm, không nhận biểu thức ::tsquery).
    const anyWords = Prisma.sql`to_tsquery('simple', replace(plainto_tsquery('simple', public.agent_memory_unaccent(${q}))::text, ' & ', ' | '))`;
    // Chữ lạ làm to_tsquery dựng lại lỗi → chỉ dùng kết quả khớp đủ từ, không làm hỏng cả lượt tìm / context.
    const someHits = await ranked(anyWords).catch((err: unknown) => {
      console.error("[agent-memory] tìm khớp một số từ lỗi — bỏ qua:", err instanceof Error ? err.message : err);
      return [] as Hit[];
    });
    for (const h of someHits) {
      if (hits.length >= limit) break;
      if (matched.has(h.id)) continue;
      hits.push(h);
      matched.set(h.id, "some-words");
    }
  }
  return { hits, matched };
}

export async function searchMemory(session: AuthSession, params: URLSearchParams) {
  const started = Date.now();
  const input = parse(() => parseSearchMemory(params));
  const spaceId = input.space ? await spaceIdByKey(session, input.space) : null;
  const taskId = input.task ? await resolveTaskId(session, input.task) : null;
  const where = Prisma.join([...(await visibleConds(session, spaceId)), ...filterConds(input, taskId)], " AND ");
  const { hits, matched } = await rankMemory(where, input.q, input.limit);

  const rows = hits.length ? await db.agentMemory.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: LIST_SELECT }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const items = hits.flatMap((h) => {
    const row = byId.get(h.id);
    return row ? [{ ...serializeListItem(row), match: matched.get(h.id), score: Math.round(h.rank * 1000) / 1000 }] : [];
  });

  const log = await db.agentMemorySearchLog.create({
    data: {
      userId: session.user.id,
      spaceId,
      taskKey: input.forTask,
      role: input.role,
      query: input.q ?? "",
      filters: { space: input.space, repo: input.repo, role: input.role, kind: input.kind, tag: input.tag, task: input.task, limit: input.limit },
      resultIds: items.map((i) => i.id),
      tookMs: Date.now() - started,
    },
    select: { id: true },
  });

  return {
    searchId: log.id,
    count: items.length,
    hint: "Mở chi tiết mục cần bằng qms_memory_get (id + searchId). match=some-words là khớp một phần — đọc tóm tắt rồi mới dùng.",
    items,
  };
}

/**
 * Kho bài học cho NGƯỜI qua connector Claude (công cụ search_knowledge — lib/mcp/tools.ts): cùng luật xem với bot (ACTIVE, chưa hết
 * hạn, dùng chung + space người gọi đọc được — visibleConds), cùng cách xếp hạng (rankMemory). CHỈ ĐỌC: không ghi nhật ký tìm, không
 * tăng số lần dùng (đó là số đo của bot).
 */
export async function searchKnowledge(
  session: AuthSession,
  input: { q: string; role: string | null; limit: number },
): Promise<{ id: string; title: string; summary: string | null; kind: string; roles: string[]; space: string | null; content: string; updatedAt: string }[]> {
  const conds = [...(await visibleConds(session, null)), ...(input.role ? [roleCond(input.role)] : [])];
  const { hits } = await rankMemory(Prisma.join(conds, " AND "), input.q, input.limit);
  if (hits.length === 0) return [];
  const rows = await db.agentMemory.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: { ...LIST_SELECT, content: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return hits.flatMap((h) => {
    const row = byId.get(h.id);
    if (!row) return [];
    return [
      {
        id: row.id,
        title: row.title,
        summary: row.summary,
        kind: row.kind,
        roles: normalizeRoles(row.roles),
        space: row.space?.key ?? null,
        content: row.content,
        updatedAt: row.updatedAt.toISOString(),
      },
    ];
  });
}

// ---------- Chi tiết ----------

export async function getMemory(session: AuthSession, rawId: string, searchId: string | null) {
  const id = parse(() => memoryId(rawId));
  const row = await loadDetail(session, id);
  await markUsed([id]);
  if (searchId) {
    const log = await db.agentMemorySearchLog.findUnique({ where: { id: searchId.slice(0, 40) }, select: { id: true, userId: true, usedIds: true } });
    if (log && log.userId === session.user.id && !log.usedIds.includes(id)) {
      await db.agentMemorySearchLog.update({ where: { id: log.id }, data: { usedIds: { push: id } } });
    }
  }
  return serializeDetail({ ...row, useCount: row.useCount + 1 });
}

// ---------- Context cho bộ chạy (GET /memory/context) ----------

const CONTEXT_SELECT = {
  id: true,
  title: true,
  summary: true,
  kind: true,
  roles: true,
  content: true,
  pinned: true,
  tags: true,
  status: true,
  expiresAt: true,
  updatedAt: true,
  files: { select: { caption: true }, where: { caption: { not: null } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.AgentMemorySelect;

/** Dòng context theo đúng thứ tự `ids`. */
async function loadContextRows(ids: readonly string[]): Promise<ContextRow[]> {
  if (ids.length === 0) return [];
  const rows = await db.agentMemory.findMany({ where: { id: { in: [...ids] } }, select: CONTEXT_SELECT });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { files, ...rest } = row;
    return [{ ...rest, fileCaptions: files.flatMap((f) => (f.caption ? [f.caption] : [])) }];
  });
}

/** Việc đang làm: space của nó + câu tìm kiến thức liên quan. */
interface ContextSubject {
  spaceId: string | null;
  taskKey: string | null;
  query: string | null;
}

/** Task bot xem được (resolveTaskId) → câu tìm từ tiêu đề + nhãn thường + đầu mô tả. */
async function taskSubject(session: AuthSession, code: string): Promise<ContextSubject> {
  const id = await resolveTaskId(session, code);
  const task = await db.workItem.findUniqueOrThrow({
    where: { id },
    select: { title: true, description: true, spaceId: true, labels: { select: { name: true } } },
  });
  const labels = task.labels.map((l) => l.name).filter((n) => !n.startsWith(AI_LABEL_PREFIX));
  return { spaceId: task.spaceId, taskKey: code, query: contextQuery({ title: task.title, labels, description: task.description }) };
}

/** Dự án bot xem được (loadAgentProject) → câu tìm từ tên + mục tiêu. */
async function projectSubject(session: AuthSession, id: string): Promise<ContextSubject> {
  const { project } = await loadAgentProject(session, id);
  const row = await db.spaceProject.findUniqueOrThrow({ where: { id: project.id }, select: { goalNote: true } });
  return { spaceId: project.spaceId, taskKey: null, query: contextQuery({ title: project.name, description: row.goalNote }) };
}

async function contextSubject(session: AuthSession, input: MemoryContextInput): Promise<ContextSubject | null> {
  if (input.task) return taskSubject(session, input.task);
  if (input.project) return projectSubject(session, input.project);
  return null;
}

/** Space lọc kiến thức: `space` truyền vào (phải khớp space của việc), không truyền → space của việc. */
async function contextSpaceId(session: AuthSession, input: MemoryContextInput, subject: ContextSubject | null): Promise<string | null> {
  if (!input.space) return subject?.spaceId ?? null;
  const spaceId = await spaceIdByKey(session, input.space);
  if (subject && subject.spaceId !== spaceId) throw new AgentApiError(400, `${input.task ?? "Dự án"} không thuộc space ${input.space}`);
  return spaceId;
}

/** Kết quả chọn context (chưa ghi gì). */
interface SelectedContext {
  built: BuiltContext;
  spaceId: string | null;
  subject: ContextSubject | null;
  /** Câu tìm theo việc; null = không tìm. */
  query: string | null;
  hits: Hit[];
}

/**
 * Chọn kiến thức cho 1 việc — pinned = Luôn đưa của vai (dùng chung + space); related = tìm theo việc, loại mục đã ở pinned.
 * CHỈ ĐỌC: dùng chung cho getMemoryContext (bộ chạy — sau đó ghi nhật ký + useCount) và previewMemoryContext (admin xem thử).
 */
async function selectContext(session: AuthSession, input: MemoryContextInput): Promise<SelectedContext> {
  const subject = await contextSubject(session, input);
  const spaceId = await contextSpaceId(session, input, subject);
  const where = Prisma.join([...(await visibleConds(session, spaceId)), roleCond(input.role)], " AND ");

  const pinnedIds = await db.$queryRaw<{ id: string }[]>`
    SELECT m."id" FROM "agent_memory" m WHERE ${where} AND m."pinned" = true
    ORDER BY m."updatedAt" DESC LIMIT ${PINNED_ROWS_MAX}`;
  const pinnedRows = await loadContextRows(pinnedIds.map((r) => r.id));
  const query = subject?.query ?? null;
  // Lấy dư bằng số mục pinned: buildContext loại mục đã ở pinned mà vẫn còn đủ relatedItems.
  const hits = query ? (await rankMemory(where, query, CONTEXT_LIMITS.relatedItems + pinnedRows.length)).hits : [];
  const relatedRows = await loadContextRows(hits.map((h) => h.id));

  const built = buildContext(pinnedRows, relatedRows, { role: input.role, now: new Date() });
  return { built, spaceId, subject, query, hits };
}

/**
 * GET /memory/context?role=&space=&task=KEY-12 | project=<id> → MemoryContext (selectContext). Mục đưa ra tăng useCount; có câu tìm
 * thì ghi nhật ký tìm. Không có việc / câu tìm rỗng → không tìm, searchId null.
 */
export async function getMemoryContext(session: AuthSession, params: URLSearchParams): Promise<MemoryContext> {
  const started = Date.now();
  const input = parse(() => parseContextParams(params));
  const { built, spaceId, subject, query, hits } = await selectContext(session, input);
  const delivered = [...built.pinned, ...built.related].map((i) => i.id);
  await markUsed(delivered);
  if (!query) return { ...built, searchId: null };

  const log = await db.agentMemorySearchLog.create({
    data: {
      userId: session.user.id,
      spaceId,
      taskKey: subject?.taskKey ?? null,
      role: input.role,
      // Câu tìm ghép từ chữ của task: cắt ngắn, có gì giống mã bí mật thì không lưu chữ.
      query: findSecret(query) ? "(đã ẩn: chữ của task có thứ giống mã bí mật)" : query.slice(0, 500),
      filters: { source: "context", space: input.space, task: input.task, project: input.project, role: input.role },
      resultIds: hits.map((h) => h.id),
      usedIds: delivered,
      tookMs: Date.now() - started,
    },
    select: { id: true },
  });
  return { ...built, searchId: log.id };
}

/** Đầu vào xem thử context (trang Training): như query của GET /memory/context. */
export interface MemoryContextPreviewInput {
  role: string;
  task?: string | null;
  project?: string | null;
  space?: string | null;
}

/**
 * Xem thử bộ chạy sẽ nhận context gì — CÙNG cách chọn với getMemoryContext (selectContext) nhưng KHÔNG ghi gì: không nhật ký tìm,
 * không tăng useCount / lastUsedAt; searchId luôn null. Gọi từ server action CHỈ ADMIN (session người — xem theo quyền đọc space
 * của người đó). Lỗi đầu vào / không tìm thấy → ActionError (câu báo giữ nguyên trên production).
 */
export async function previewMemoryContext(session: AuthSession, input: MemoryContextPreviewInput): Promise<MemoryContext> {
  const params = new URLSearchParams(
    Object.entries({ role: input.role, task: input.task, project: input.project, space: input.space }).flatMap(([k, v]) =>
      typeof v === "string" ? [[k, v]] : [],
    ),
  );
  try {
    const { built } = await selectContext(session, parse(() => parseContextParams(params)));
    return { ...built, searchId: null };
  } catch (err) {
    if (err instanceof AgentApiError) throw new ActionError(err.message);
    throw err;
  }
}

// ---------- Ghi (bot: chỉ tạo DRAFT) ----------

/** Mục đang dùng (ACTIVE / DRAFT) cùng phạm vi + cùng tiêu đề (không dấu, không phân biệt hoa thường). */
async function duplicateTitle(spaceId: string | null, repo: string | null, title: string, exceptIds: string[]): Promise<{ id: string; status: string } | null> {
  const except = exceptIds.length ? Prisma.sql`AND "id" NOT IN (${Prisma.join(exceptIds)})` : Prisma.empty;
  const rows = await db.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "agent_memory"
    WHERE "status" IN ('ACTIVE', 'DRAFT')
      AND "spaceId" IS NOT DISTINCT FROM ${spaceId} AND "repo" IS NOT DISTINCT FROM ${repo}
      AND lower(regexp_replace(trim(public.agent_memory_unaccent("title")), '\\s+', ' ', 'g'))
        = lower(regexp_replace(trim(public.agent_memory_unaccent(${title})), '\\s+', ' ', 'g'))
      ${except}
    LIMIT 1`;
  return rows[0] ?? null;
}

async function assertNoDuplicate(spaceId: string, repo: string | null, title: string, supersedes: string | null): Promise<void> {
  const dup = await duplicateTitle(spaceId, repo, title, supersedes ? [supersedes] : []);
  if (!dup) return;
  // Không trả id bản nháp (bot không đọc được nháp).
  if (dup.status === "DRAFT") throw new AgentApiError(409, "Đã có bản nháp cùng tiêu đề đang chờ người duyệt — không cần gửi lại");
  throw new AgentApiError(409, `Đã có mục cùng tiêu đề (id ${dup.id}) — muốn đổi nội dung thì gửi bản nháp thay thế với supersedes=${dup.id}`);
}

/** Task nguồn phải bot xem được và nằm trong space của memory. */
async function sourceTaskIn(session: AuthSession, code: string, spaceId: string, spaceKey: string): Promise<string> {
  const id = await resolveTaskId(session, code);
  const task = await db.workItem.findUnique({ where: { id }, select: { spaceId: true } });
  if (task?.spaceId !== spaceId) throw new AgentApiError(400, `Task ${code} không thuộc space ${spaceKey}`);
  return id;
}

/** Bản nháp thay thế: mục cũ bot xem được (đang dùng), cùng space hoặc dùng chung. KHÔNG đổi mục cũ ở đây. */
async function assertSupersedable(session: AuthSession, oldId: string, spaceId: string): Promise<void> {
  const old = await db.agentMemory.findUnique({ where: { id: oldId }, select: { spaceId: true, status: true, expiresAt: true } });
  if (!old || !(await botVisible(session, old))) throw new AgentApiError(404, `supersedes: ${NOT_FOUND}`);
  if (!canSupersede(old.spaceId, spaceId)) throw new AgentApiError(400, "Bản thay thế phải cùng space với memory cũ (hoặc thay cho mục dùng chung)");
}

/** Link R2 công khai → dữ liệu dòng AgentMemoryFile. */
function fileFromLink(link: MemoryFileLink, uploadedById: string) {
  const key = publicR2Key(link.url, R2_PUBLIC_URL);
  if (!key) throw new AgentApiError(400, `Chỉ gắn được link file công khai trên R2 của QMS (${R2_PUBLIC_URL}/…): ${link.url.slice(0, 120)}`);
  const fileName = fileNameFromKey(key);
  return { fileUrl: link.url, key, fileName, mimeType: allowedMimeType(fileName, ATTACHMENT_TYPES), caption: link.caption, uploadedById };
}

const expiresAt = (days: number | null) => (days === null ? null : new Date(Date.now() + days * 86_400_000));

/** Bài học bot tự ghi: ngắn, một ý (người duyệt đọc nhanh, khó lọt câu lệnh lạ). Số lượng không giới hạn (chủ sản phẩm 2026-11-10). */
export const BOT_DRAFT_LIMITS = { contentChars: 1_500 } as const;

/** POST /memory — bot đề xuất 1 mục: luôn DRAFT, trong space bot được tạo việc. Người duyệt trên trang Training mới thành ACTIVE. */
export async function createMemory(session: AuthSession, body: unknown) {
  const input = parse(() => parseCreateMemory(body));
  const policy = parse(() => botCreatePolicy({ status: input.status, spaceKey: input.space }));
  parse(() => assertNoSecret([input.title, input.summary, input.content, ...input.files.map((f) => f.caption)]));
  // Bot không gắn ảnh / tệp (chỉ người, trang Training) và ghi ngắn — nháp dài dễ lọt câu lệnh lạ khi người duyệt đọc lướt.
  if (input.files.length > 0) throw new AgentApiError(403, BOT_EDIT_FORBIDDEN);
  if (input.content.length > BOT_DRAFT_LIMITS.contentChars) {
    throw new AgentApiError(400, `Bài học tối đa ${BOT_DRAFT_LIMITS.contentChars} ký tự — viết ngắn, một ý`);
  }
  const spaceId = await spaceIdByKey(session, policy.spaceKey);
  if (!(await canAccessSpace(session, spaceId, "issue.create"))) {
    throw new AgentApiError(403, `Bot không có quyền ghi trong space ${policy.spaceKey} — cần vai trò Thành viên trở lên`);
  }
  const sourceTaskId = input.task ? await sourceTaskIn(session, input.task, spaceId, policy.spaceKey) : null;
  if (input.supersedes) await assertSupersedable(session, input.supersedes, spaceId);
  await assertNoDuplicate(spaceId, input.repo, input.title, input.supersedes);

  const files = input.files.map((f) => fileFromLink(f, session.user.id));
  const created = await db.agentMemory.create({
    data: {
      spaceId,
      repo: input.repo,
      roles: input.roles,
      kind: input.kind,
      status: policy.status,
      title: input.title,
      summary: input.summary,
      content: input.content,
      tags: input.tags,
      sourceTaskId,
      supersedesId: input.supersedes,
      createdById: session.user.id,
      expiresAt: expiresAt(input.expiresInDays),
      files: files.length ? { create: files } : undefined,
    },
    select: { id: true },
  });
  // Bản nháp bot vừa tạo — trả lại cho chính bot dù bot không đọc được DRAFT qua tìm / chi tiết.
  return serializeDetail(await db.agentMemory.findUniqueOrThrow({ where: { id: created.id }, select: DETAIL_SELECT }));
}
