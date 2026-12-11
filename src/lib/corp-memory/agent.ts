import "server-only";
import { canViewProjectId } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { AgentApiError } from "@/lib/agent/api";
import { resolveTaskId, taskCode } from "@/lib/agent/tasks";
import { rateLimit } from "@/lib/rate-limit";
import type { AuthzSession } from "@/lib/authz";
import { ARCHIVE_FOLDER_NAME, folderPathNames, memoryFilePath, spaceFolderId, type MemoryFolderRow } from "@/lib/corp-memory/model";
import { chainLinks, ITEM_CHAIN_SELECT } from "@/lib/corp-memory/import";
import {
  applyAgentNote,
  buildNoteSection,
  mergeIntoArchive,
  NOTE_FILE,
  NOTE_RATE_PER_HOUR,
  noteFileKey,
  parseNoteInput,
} from "@/lib/corp-memory/notes";
import { rewriteNoteFile } from "@/lib/corp-memory/note-write";
import {
  AGENT_MEMORY_BUDGET,
  buildMemoryIndex,
  collectLevelFolders,
  levelOrder,
  MEMORY_LEVELS,
  selectAgentFiles,
  type AgentMemoryFile,
  type CandidateFile,
  type LevelTargets,
  type MemoryLevel,
} from "@/lib/corp-memory/select";
import { customerBriefFilesForTask, type CustomerBriefAgentFile } from "@/lib/crm/customer-brief-agent";
import { routeNoteTarget } from "@/lib/corp-memory/visibility";
import { ensureSituation } from "@/lib/corp-memory/situation";
import { forgetSummarizedCodes } from "@/lib/agent/summary-queue";
import { ensureChildFolder, ensureMemoryFolders, ensureProductSpaceFolder, ensureSpaceFolder, hiddenFoldersFor } from "@/lib/corp-memory/store";

// Bộ nhớ công ty — phía bot (token agent). Route: src/app/api/agent/v1/memory/corp (đọc) + memory/notes (ghi).
// Chỉ việc bot xem được (resolveTaskId: readableWorkItemWhere — cùng luật đọc việc); dự án của việc chỉ tính khi bot đọc được space của
// dự án; thư mục bot không được thấy (visibility.ts — dự án / space khác, thư mục cũ chỉ ADMIN) bỏ khỏi cả nội dung lẫn mục lục / &path=.
// Bot không sửa / xoá file nào khác ngoài mục ghi chú của chính việc đó.

const HOUR_SECONDS = 3600;

interface TaskMemoryContext {
  /** Id việc (đã qua resolveTaskId — bot đọc được). */
  id: string;
  code: string;
  title: string;
  /** Dự án chứa việc — chỉ khi bot đọc được space của dự án. */
  projectId: string | null;
  /** Sản phẩm: của dự án (thư mục dự án nằm dưới đó); việc không dự án → sản phẩm của việc, không có → của Epic cha. */
  productId: string | null;
  /** Space của việc (bot đọc được — resolveTaskId đã kiểm). */
  space: { id: string; key: string; name: string } | null;
}

async function taskContext(session: AuthzSession, code: string): Promise<TaskMemoryContext> {
  const id = await resolveTaskId(session, code);
  const row = await db.workItem.findUniqueOrThrow({
    where: { id },
    select: { title: true, taskNumber: true, space: { select: { id: true, key: true, name: true } }, ...ITEM_CHAIN_SELECT },
  });
  const links = chainLinks(row);
  const found = links.projectId
    ? await db.spaceProject.findUnique({ where: { id: links.projectId }, select: { id: true, spaceId: true, productId: true } })
    : null;
  // Dự án (Epic cha) bot không xem được (space không đọc được, hoặc dự án Riêng tư không có tên — EXC-1788) → coi như việc không thuộc
  // dự án (không đọc / ghi thư mục dự án đó).
  const project = found && (await canViewProjectId(session, found.id)) ? found : null;
  // Thư mục dự án nằm dưới sản phẩm của DỰ ÁN; dự án chưa gắn sản phẩm → sản phẩm của việc (nếu có). Dự án bot không đọc được → KHÔNG
  // lấy sản phẩm của dự án đó (chỉ sản phẩm ghi trên việc / Epic cha).
  return {
    id,
    code: taskCode(row) ?? code,
    title: row.title,
    projectId: project?.id ?? null,
    productId: project?.productId ?? links.productId,
    space: row.space,
  };
}

function folderTargets(folders: readonly MemoryFolderRow[], ctx: TaskMemoryContext): LevelTargets {
  const space = ctx.space ? spaceFolderId(ctx.space.id) : null;
  return {
    projectFolderId: (ctx.projectId && folders.find((f) => f.projectId === ctx.projectId)?.id) || null,
    spaceFolderId: (space && folders.find((f) => f.id === space)?.id) || null,
    productFolderId: (ctx.productId && folders.find((f) => f.productId === ctx.productId)?.id) || null,
  };
}

/** File các tầng của việc (kể cả Lưu trữ) kèm đường dẫn, tầng, cờ lưu trữ — chỉ thư mục bot được thấy. */
async function taskCandidates(session: AuthzSession, ctx: TaskMemoryContext): Promise<CandidateFile[]> {
  const folders = await ensureMemoryFolders();
  const hidden = await hiddenFoldersFor(session, folders);
  const { levels, archivedFolderIds } = collectLevelFolders(folders, folderTargets(folders, ctx), hidden);
  const levelOf = new Map<string, MemoryLevel>();
  // Thư mục có ở 2 tầng (không xảy ra với cây hợp lệ) → tầng ưu tiên cao hơn thắng.
  for (const level of [...MEMORY_LEVELS].reverse()) for (const id of levels[level]) levelOf.set(id, level);
  const archived = new Set(archivedFolderIds);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const files = await db.memoryFile.findMany({
    where: { folderId: { in: [...levelOf.keys()] } },
    select: { folderId: true, name: true, summary: true, contentMd: true, updatedAt: true },
  });
  return files.map((f) => ({
    path: memoryFilePath(folderPathNames(byId, f.folderId), f.name),
    name: f.name,
    summary: f.summary,
    contentMd: f.contentMd,
    updatedAt: f.updatedAt,
    level: levelOf.get(f.folderId) as MemoryLevel,
    archived: archived.has(f.folderId),
  }));
}

/**
 * GET /memory/corp?task=KEY-12[&path=<đường dẫn>] →
 *  { task, files: [{ path, name, summary, contentMd, updatedAt, level, truncated }], truncated, omitted: [path], index: [{ path, summary,
 *    updatedAt, level, archived }] } — files theo ngân sách ~60 000 ký tự (dự án → space → sản phẩm → công ty; việc không dự án: sản
 *    phẩm → space → công ty — select.ts levelOrder; mới sửa trước, bỏ Lưu trữ). level: project | space | product | corp.
 *  OGS-134: brief khách gắn việc (bot xem được khách) đứng đầu `files` / `index` — "Khách hàng/Brief khách hàng – <tên>.md", chỉ đọc.
 *  Có `path` → { task, file } đúng 1 file đầy đủ trong các tầng đó (kể cả Lưu trữ) — agent tự mở file trong mục lục khi cần. Thư mục bot
 *  không được thấy không có trong cả hai (path của nó → 404).
 */
export async function getCorpMemoryForAgent(session: AuthzSession, params: URLSearchParams) {
  const code = params.get("task")?.trim().toUpperCase();
  if (!code) throw new AgentApiError(400, "Thiếu tham số task (mã việc dạng KEY-12)");
  const ctx = await taskContext(session, code);
  // "Tình hình hiện tại.md" của dự án + sản phẩm của việc: dựng lại nếu chưa có / cũ hơn 6 giờ (≤ ~5 giây, lỗi bỏ qua) rồi mới chọn file.
  // ctx.projectId chỉ có khi bot đọc được space của dự án; file nào bot không được thấy thì taskCandidates vẫn bỏ (visibility.ts).
  await ensureSituation({ projectId: ctx.projectId, productId: ctx.productId });
  const order = levelOrder(ctx.projectId !== null);
  const [candidates, briefs] = await Promise.all([taskCandidates(session, ctx), taskBriefFiles(session, ctx)]);
  // Brief khách gắn việc (OGS-134): file chỉ đọc, xếp đầu (tầng gần nhất của việc), luôn nạp — phần ngân sách còn lại cho các file khác.
  const level = order[0];
  const briefCandidates: CandidateFile[] = briefs.map((b) => ({ path: b.path, name: b.name, summary: b.summary, contentMd: b.contentMd, updatedAt: b.updatedAt, level, archived: false }));
  const path = params.get("path")?.trim();
  if (path) {
    const file = [...briefCandidates, ...candidates].find((c) => c.path === path);
    if (!file) throw new AgentApiError(404, "Không có file này trong bộ nhớ của việc (xem index)");
    return { task: ctx.code, file: { ...file, updatedAt: file.updatedAt.toISOString() } };
  }
  const briefFiles: AgentMemoryFile[] = briefs.map((b) => ({
    path: b.path,
    name: b.name,
    summary: b.summary,
    contentMd: b.contentMd,
    updatedAt: b.updatedAt.toISOString(),
    level,
    truncated: b.truncated,
  }));
  const briefChars = briefs.reduce((n, b) => n + b.contentMd.length, 0);
  const selected = selectAgentFiles(candidates, Math.max(0, AGENT_MEMORY_BUDGET - briefChars), undefined, order);
  return {
    task: ctx.code,
    ...selected,
    files: [...briefFiles, ...selected.files],
    index: [...buildMemoryIndex(briefCandidates, order), ...buildMemoryIndex(candidates, order)],
  };
}

/** Brief khách gắn việc mà bot xem được (src/lib/crm/customer-brief-agent.ts). Lỗi → bỏ qua (Bộ nhớ của việc vẫn trả phần còn lại). */
async function taskBriefFiles(session: AuthzSession, ctx: TaskMemoryContext): Promise<CustomerBriefAgentFile[]> {
  try {
    return await customerBriefFilesForTask(session, { id: ctx.id, projectId: ctx.projectId });
  } catch (err) {
    console.error("[corp-memory] không nạp được brief khách", err);
    return [];
  }
}

/**
 * Thư mục ghi chú của việc (visibility.ts routeNoteTarget): dự án chứa việc → "<Sản phẩm>/Theo space/<KEY> <tên>" (việc không dự án mà
 * có sản phẩm — chỉ người đọc được space thấy) → thư mục space của việc ("Theo space/<KEY> <tên>"). Thư mục dự án / sản phẩm chưa có (vừa
 * xoá…) → thư mục giới hạn theo space (không bao giờ thư mục sản phẩm trần / gốc công ty — ai cũng thấy); không có space → 409.
 */
async function noteFolderId(ctx: TaskMemoryContext): Promise<string> {
  const target = routeNoteTarget({ projectId: ctx.projectId, productId: ctx.productId, spaceId: ctx.space?.id ?? null });
  const folders = target?.level === "project" || target?.level === "product-space" || ctx.productId ? await ensureMemoryFolders() : [];
  if (target?.level === "project") {
    const projectFolder = folderTargets(folders, ctx).projectFolderId;
    if (projectFolder) return projectFolder;
  }
  if (ctx.space && ctx.productId) {
    const productFolder = folders.find((f) => f.productId === ctx.productId);
    if (productFolder) return ensureProductSpaceFolder(db, { id: productFolder.id, productId: ctx.productId }, ctx.space);
  }
  if (ctx.space) return ensureSpaceFolder(db, ctx.space);
  throw new AgentApiError(409, "Việc không thuộc dự án hay space nào — không có chỗ ghi ghi chú");
}

async function botRole(userId: string): Promise<string> {
  const [profile, user] = await Promise.all([
    db.agentRoleProfile.findFirst({ where: { userId }, orderBy: { reportedAt: "desc" }, select: { role: true } }),
    db.user.findUnique({ where: { id: userId }, select: { username: true } }),
  ]);
  return profile?.role || user?.username || "agent";
}

/**
 * POST /memory/notes { task, kind, title, contentMd } → ghi / thay mục của việc trong file ghi chú theo kind (src/lib/corp-memory/notes.ts).
 * 30 ghi chú / bot / giờ (429). Trả { path, section, archived }.
 */
export async function createAgentNote(session: AuthzSession, body: unknown) {
  const parsed = parseNoteInput(body);
  if (!parsed.ok) throw new AgentApiError(400, parsed.error);
  const input = parsed.value;
  const ctx = await taskContext(session, input.task);
  const { success } = await rateLimit(`ratelimit:agent-memory-note:${session.user.id}`, NOTE_RATE_PER_HOUR, HOUR_SECONDS);
  if (!success) throw new AgentApiError(429, `Tối đa ${NOTE_RATE_PER_HOUR} ghi chú / giờ — gộp ý rồi ghi lại sau`);

  const folderId = await noteFolderId(ctx);
  const fileName = NOTE_FILE[input.kind].name;
  const section = buildNoteSection({
    code: ctx.code,
    taskTitle: ctx.title,
    kind: input.kind,
    title: input.title,
    contentMd: input.contentMd,
    role: await botRole(session.user.id),
    date: new Date(),
  });
  const key = { source: "agent", sourceRef: noteFileKey(folderId, input.kind) };
  // Có sẵn file (rỗng) để khoá hàng: 2 ghi chú cùng lúc vào 1 file xếp hàng nhau, không mất mục.
  await db.memoryFile.createMany({ data: [{ folderId, name: fileName, source: key.source, sourceRef: key.sourceRef, createdById: session.user.id }], skipDuplicates: true });

  const result = await db.$transaction(async (tx) => {
    const file = await tx.memoryFile.findUniqueOrThrow({ where: { source_sourceRef: key }, select: { id: true } });
    // Ghi mục + (file dài quá) chuyển mục cũ sang Lưu trữ và thêm dòng vào "## Tóm gọn phần đã cất" — notes.ts applyAgentNote.
    const main = await rewriteNoteFile(
      tx,
      file.id,
      (current) => {
        const next = applyAgentNote(current.contentMd, section, { code: ctx.code, kind: input.kind, fileName: current.name });
        return { content: next.content, result: next.archived };
      },
      { userId: session.user.id, note: `Agent ghi: ${ctx.code} — ${input.title}` },
    );
    const saved = main.file;
    const archived = main.result;
    if (archived.length > 0) {
      const archiveFolder = await ensureChildFolder(tx, saved.folderId, ARCHIVE_FOLDER_NAME);
      const archiveKey = { source: "agent", sourceRef: noteFileKey(folderId, input.kind, true) };
      await tx.memoryFile.createMany({
        data: [{ folderId: archiveFolder, name: saved.name, source: archiveKey.source, sourceRef: archiveKey.sourceRef, createdById: session.user.id }],
        skipDuplicates: true,
      });
      const archive = await tx.memoryFile.findUniqueOrThrow({ where: { source_sourceRef: archiveKey }, select: { id: true } });
      await rewriteNoteFile(
        tx,
        archive.id,
        (current) => ({ content: mergeIntoArchive(current.contentMd, archived, saved.name), result: null }),
        { userId: session.user.id, note: `Chuyển ${archived.length} mục cũ từ ${saved.name}` },
      );
    }
    return { folderId: saved.folderId, name: saved.name, archived: archived.length };
  });
  if (input.kind === "summary") forgetSummarizedCodes();

  const folders = await db.memoryFolder.findMany({ select: { id: true, parentId: true, name: true } });
  const byId = new Map(folders.map((f) => [f.id, f]));
  return {
    path: memoryFilePath(folderPathNames(byId, result.folderId), result.name),
    section: section.split("\n")[0].replace(/^##\s+/, ""),
    archived: result.archived,
  };
}
