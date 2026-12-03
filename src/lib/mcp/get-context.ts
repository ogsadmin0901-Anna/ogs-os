import "server-only";
import { canViewProjectId, readableProjectWhere } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { htmlToText } from "@/lib/agent/markdown";
import { resolveTaskRef } from "@/lib/agent/task-ref";
import { getTaskDetail } from "@/lib/agent/tasks";
import { chainLinks, ITEM_CHAIN_SELECT } from "@/lib/corp-memory/import";
import {
  buildMemoryTree,
  flattenTree,
  folderPathNames,
  MEMORY_ROOT_ID,
  memoryFilePath,
  type MemoryFolderRow,
} from "@/lib/corp-memory/model";
import { ensureSituation } from "@/lib/corp-memory/situation";
import { SITUATION_SOURCE } from "@/lib/corp-memory/situation-format";
import { ensureMemoryFolders, hiddenFoldersFor } from "@/lib/corp-memory/store";
import { buildContextPack, type PackFile, type PackTask } from "@/lib/mcp/context-pack";
import { ambiguousMessage, contextTarget, ToolInputError, type ContextTarget, type ToolArgs } from "@/lib/mcp/tool-defs";

// Công cụ connector get_context (spec docs/superpowers/specs/2026-11-22-agent-context-design.md Phần C). Chạy TRONG runAsMcpUser như mọi
// công cụ khác. Quyền: việc = cùng luật đọc việc (resolveTaskRef / getTaskDetail); dự án = đọc được space của dự án; sản phẩm = ai đăng
// nhập cũng xem (như thư mục sản phẩm). File Bộ nhớ chỉ lấy từ thư mục người dùng thấy — cùng cách tính với list_memory / read_memory
// (ensureMemoryFolders + hiddenFoldersFor + buildMemoryTree, actions/corp-memory.ts loadView).

const BOT_DENIED = "Bot không dùng được công cụ này";
const OVERVIEW_PREFIX = "Tổng quan";
const CORP_OVERVIEW_FILES = 3;
const PRODUCT_OVERVIEW_FILES = 2;
const NAME_MATCHES = 20;

export interface Subject {
  label: string;
  projectId: string | null;
  productId: string | null;
  /** Space của việc (null với dự án / sản phẩm). */
  spaceId: string | null;
  task: PackTask | null;
}

// ---------- Tìm đối tượng ----------

async function readableProjects(session: AuthSession, where: { id?: string; name?: { equals?: string; contains?: string; mode: "insensitive" } }) {
  // Dự án người dùng xem được (thành viên space + luật Riêng tư — EXC-1788).
  return db.spaceProject.findMany({
    where: { AND: [await readableProjectWhere(session), where] },
    orderBy: { name: "asc" },
    take: NAME_MATCHES,
    select: { id: true, name: true, productId: true, space: { select: { key: true } } },
  });
}

/** Dự án theo id / tên (đúng → chứa) trong space người dùng đọc được; nhiều → ToolInputError nhờ hỏi lại. Dùng lại: lib/discussion/target.ts. */
export async function projectSubject(session: AuthSession, value: string): Promise<Subject> {
  const exact = [...(await readableProjects(session, { id: value })), ...(await readableProjects(session, { name: { equals: value, mode: "insensitive" } }))];
  const found = exact.length > 0 ? exact : await readableProjects(session, { name: { contains: value, mode: "insensitive" } });
  const unique = [...new Map(found.map((p) => [p.id, p])).values()];
  if (unique.length === 0) throw new ToolInputError(`Không có dự án "${value}" hoặc bạn không xem được`);
  if (unique.length > 1) throw new ToolInputError(ambiguousMessage("dự án", unique.map((p) => `${p.name} (${p.space.key}, id ${p.id})`)));
  const [p] = unique;
  return { label: `Dự án ${p.name}`, projectId: p.id, productId: p.productId, spaceId: null, task: null };
}

/** Sản phẩm theo id / tên (đúng → chứa); nhiều → ToolInputError nhờ hỏi lại. Dùng lại: lib/discussion/target.ts. */
export async function productSubject(value: string): Promise<Subject> {
  const select = { id: true, name: true } as const;
  const exact = await db.product.findMany({ where: { OR: [{ id: value }, { name: { equals: value, mode: "insensitive" } }] }, take: NAME_MATCHES, select });
  const found = exact.length > 0 ? exact : await db.product.findMany({ where: { name: { contains: value, mode: "insensitive" } }, orderBy: { name: "asc" }, take: NAME_MATCHES, select });
  if (found.length === 0) throw new ToolInputError(`Không có sản phẩm "${value}"`);
  if (found.length > 1) throw new ToolInputError(ambiguousMessage("sản phẩm", found.map((p) => p.name)));
  const [p] = found;
  return { label: `Sản phẩm ${p.name}`, projectId: null, productId: p.id, spaceId: null, task: null };
}

type Row = Record<string, unknown>;

function packTask(d: Row, code: string): PackTask {
  const raw = typeof d.description === "string" ? d.description : "";
  return {
    code: typeof d.code === "string" ? d.code : code,
    title: typeof d.title === "string" ? d.title : code,
    status: typeof d.status === "string" ? d.status : "",
    stage: (d.stage as { label?: string } | null | undefined)?.label ?? null,
    description: raw.includes("<") ? htmlToText(raw) : raw,
  };
}

/** Việc (kể cả mã subtask → việc cha): dự án chỉ tính khi người dùng đọc được space của dự án — như bot (corp-memory/agent.ts). */
async function taskSubject(session: AuthSession, code: string): Promise<Subject> {
  const ref = await resolveTaskRef(session, code);
  const detail = (await getTaskDetail(session, code)) as Row;
  const workItemId = ref.kind === "subtask" ? (await db.subtask.findUnique({ where: { id: ref.id }, select: { workItemId: true } }))?.workItemId : ref.id;
  const row = workItemId ? await db.workItem.findUnique({ where: { id: workItemId }, select: { spaceId: true, ...ITEM_CHAIN_SELECT } }) : null;
  const links = row ? chainLinks(row) : { projectId: null, productId: null };
  const found = links.projectId ? await db.spaceProject.findUnique({ where: { id: links.projectId }, select: { id: true, spaceId: true, productId: true } }) : null;
  // Dự án không xem được (space không đọc được / Riêng tư không có tên — EXC-1788) → coi như việc không thuộc dự án.
  const project = found && (await canViewProjectId(session, found.id)) ? found : null;
  return {
    label: `Việc ${code}`,
    projectId: project?.id ?? null,
    productId: project?.productId ?? links.productId,
    spaceId: row?.spaceId ?? null,
    task: packTask(detail, code),
  };
}

function resolveSubject(session: AuthSession, target: ContextTarget): Promise<Subject> {
  if (target.kind === "task") return taskSubject(session, target.value);
  if (target.kind === "project") return projectSubject(session, target.value);
  return productSubject(target.value);
}

// ---------- File Bộ nhớ người dùng thấy ----------

interface View {
  folders: readonly MemoryFolderRow[];
  visible: ReadonlySet<string>;
  byId: ReadonlyMap<string, MemoryFolderRow>;
}

async function loadView(session: AuthSession): Promise<View> {
  const folders = await ensureMemoryFolders();
  const hidden = await hiddenFoldersFor(session, folders);
  const tree = buildMemoryTree(folders, new Map(), { hiddenFolderIds: hidden });
  return { folders, visible: new Set(flattenTree(tree).map((n) => n.id)), byId: new Map(folders.map((f) => [f.id, f])) };
}

type FileRow = { folderId: string; name: string; contentMd: string };

const toPack = (view: View, rows: readonly FileRow[]): PackFile[] =>
  rows.filter((r) => view.visible.has(r.folderId)).map((r) => ({ path: memoryFilePath(folderPathNames(view.byId, r.folderId), r.name), content: r.contentMd }));

const FILE_SELECT = { folderId: true, name: true, contentMd: true } as const;

async function overviewFiles(view: View, folderId: string | null, take: number): Promise<PackFile[]> {
  if (!folderId || !view.visible.has(folderId)) return [];
  const rows = await db.memoryFile.findMany({
    where: { folderId, name: { startsWith: OVERVIEW_PREFIX, mode: "insensitive" } },
    orderBy: { name: "asc" },
    take,
    select: FILE_SELECT,
  });
  return toPack(view, rows);
}

async function situationFiles(view: View, subject: Subject): Promise<PackFile[]> {
  const refs = [subject.projectId, subject.productId].filter((id): id is string => !!id);
  if (refs.length === 0) return [];
  const rows = await db.memoryFile.findMany({ where: { source: SITUATION_SOURCE, sourceRef: { in: refs } }, select: { ...FILE_SELECT, sourceRef: true } });
  const ordered = refs.flatMap((ref) => rows.filter((r) => r.sourceRef === ref));
  return toPack(view, ordered);
}

function missingNotes(subject: Subject, parts: { corp: number; product: number; situation: number }): string[] {
  return [
    ...(parts.corp === 0 ? ["Chưa có file \"Tổng quan…\" ở thư mục gốc Công ty."] : []),
    ...(subject.productId && parts.product === 0 ? ["Sản phẩm chưa có file \"Tổng quan…\"."] : []),
    ...(!subject.productId && !subject.projectId ? ["Việc không thuộc dự án hay sản phẩm nào — không có Tình hình hiện tại."] : []),
    ...((subject.productId || subject.projectId) && parts.situation === 0 ? ["Chưa có Tình hình hiện tại (chưa có việc hay check-in nào, hoặc đang dựng — hỏi lại sau ít phút)."] : []),
  ];
}

export async function getContext(session: AuthSession, args: ToolArgs) {
  if (session.user.role === "SYSTEM") throw new ToolInputError(BOT_DENIED);
  const subject = await resolveSubject(session, contextTarget(args));
  await ensureSituation({ projectId: subject.projectId, productId: subject.productId });
  const view = await loadView(session);
  const productFolder = subject.productId ? (view.folders.find((f) => f.productId === subject.productId && f.kind === "product")?.id ?? null) : null;
  const [corpOverview, productOverview, situation] = await Promise.all([
    overviewFiles(view, MEMORY_ROOT_ID, CORP_OVERVIEW_FILES),
    overviewFiles(view, productFolder, PRODUCT_OVERVIEW_FILES),
    situationFiles(view, subject),
  ]);
  const notes = missingNotes(subject, { corp: corpOverview.length, product: productOverview.length, situation: situation.length });
  const files = [...situation, ...productOverview, ...corpOverview].map((f) => f.path);
  return {
    subject: subject.label,
    context_md: buildContextPack({ subject: subject.label, task: subject.task, corpOverview, productOverview, situation, notes }),
    files,
  };
}
