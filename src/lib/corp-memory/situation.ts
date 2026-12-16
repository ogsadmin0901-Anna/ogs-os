import "server-only";
import type { Prisma } from "@prisma/client";
import { HR_FIN_EXCLUDED_WHERE } from "@/lib/hr-fin/hr-fin-model";
import { db } from "@/lib/db";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { notHeldByPlanWhere } from "@/lib/projects/plan-item";
import { chainLinks, importSafely, ITEM_CHAIN_SELECT } from "@/lib/corp-memory/import";
import { ensureMemoryFolders, writeAutoFile } from "@/lib/corp-memory/store";
import {
  dueYmdOf,
  FEEDBACK_RECENT_DAYS,
  formatProductSituation,
  formatProjectSituation,
  isSituationFresh,
  openSpaceIds,
  SITUATION_FILE_NAME,
  SITUATION_MAX_AGE_MS,
  SITUATION_SOURCE,
  situationSummary,
  type SituationFeedback,
  type SituationItem,
} from "@/lib/corp-memory/situation-format";

// Bộ nhớ công ty — "Tình hình hiện tại.md" (spec docs/superpowers/specs/2026-11-22-agent-context-design.md Phần A). Dựng nội dung:
// situation-format.ts (thuần). Làm mới KIỂU LƯỜI: ensureSituation({ projectId, productId }) dựng lại khi chưa có file hoặc file cũ hơn
// 6 giờ — gọi từ GET /api/agent/v1/memory/corp (lib/corp-memory/agent.ts) và công cụ connector get_context (lib/mcp/get-context.ts).
// Không bao giờ ném lỗi, không chặn người gọi quá SITUATION_TIMEOUT_MS (phần dở chạy tiếp ở nền).
//
// Ai đọc được gì:
//  - File dự án nằm trong thư mục dự án → chỉ người / bot đọc được space của dự án thấy (visibility.ts). Nội dung chỉ lấy việc cùng space
//    với dự án.
//  - File sản phẩm nằm trong thư mục sản phẩm → AI ĐĂNG NHẬP CŨNG THẤY. Nên chỉ lấy dự án / việc / góp ý ở space "mở" (mọi tài khoản đang
//    dùng đều là thành viên — openSpaceIds); phần còn lại không ghi, chỉ ghi 1 câu chỉ sang file của dự án.
//  - Cả hai: bỏ việc có mức bảo mật (security level), việc chưa quyết định ở Discovery, việc PO đề xuất chưa duyệt / đã bỏ, Epic.

export const SITUATION_TIMEOUT_MS = 5_000;
const ITEMS_MAX = 1_500;
const FEEDBACK_MAX = 50;
const OPEN_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"] as const;

export interface SituationTarget {
  projectId?: string | null;
  productId?: string | null;
}

// ---------- Truy vấn việc ----------

const ITEM_SELECT = {
  taskNumber: true,
  title: true,
  status: true,
  deadline: true,
  endDate: true,
  atRisk: true,
  reopenCount: true,
  createdAt: true,
  updatedAt: true,
  space: { select: { key: true } },
  workItemType: { select: { name: true } },
  labels: { select: { name: true } },
  assignee: { select: { name: true } },
  ...ITEM_CHAIN_SELECT,
} satisfies Prisma.WorkItemSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;

/** Việc thuộc các dự án: Epic của dự án → tối đa 3 tầng con (như chainLinks). */
function inProjectsWhere(projectIds: readonly string[]): Prisma.WorkItemWhereInput {
  const group: Prisma.WorkItemWhereInput = { projectGroup: { is: { projectId: { in: [...projectIds] } } } };
  const under = (inner: Prisma.WorkItemWhereInput): Prisma.WorkItemWhereInput => ({ parent: { is: inner } });
  return { OR: [group, under(group), under(under(group)), under(under(under(group)))] };
}

/** Không phải Epic — viết dạng "được phép" (OR) để không loại nhầm việc chưa có loại (typeId null). */
const NOT_EPIC: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { is: { name: { not: EPIC_TYPE_NAME } } } }] };

function itemWhere(scope: Prisma.WorkItemWhereInput, spaceIds: readonly string[]): Prisma.WorkItemWhereInput {
  // OGS-148: bộ nhớ (Tình hình hiện tại) không bao giờ chứa việc HR & FIN.
  return { AND: [scope, { spaceId: { in: [...spaceIds] } }, { securityLevelId: null }, { intake: "ACCEPTED" }, notHeldByPlanWhere(), NOT_EPIC, HR_FIN_EXCLUDED_WHERE] };
}

function toItem(row: ItemRow): SituationItem[] {
  if (!row.space || row.taskNumber == null) return [];
  return [
    {
      code: `${row.space.key}-${row.taskNumber}`,
      title: row.title,
      status: row.status,
      typeName: row.workItemType?.name ?? null,
      dueYmd: dueYmdOf(row.deadline, row.endDate),
      atRisk: row.atRisk,
      reopenCount: row.reopenCount,
      labels: row.labels.map((l) => l.name),
      assigneeName: row.assignee?.name ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      projectId: chainLinks(row).projectId,
    },
  ];
}

async function loadItems(where: Prisma.WorkItemWhereInput): Promise<{ open: SituationItem[]; doneCount: number }> {
  const [rows, doneCount] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [where, { status: { in: [...OPEN_STATUSES] } }] },
      orderBy: { updatedAt: "desc" },
      take: ITEMS_MAX,
      select: ITEM_SELECT,
    }),
    db.workItem.count({ where: { AND: [where, { status: "DONE" }] } }),
  ]);
  return { open: rows.flatMap(toItem), doneCount };
}

const feedbackSince = (now: Date): Date => new Date(now.getTime() - FEEDBACK_RECENT_DAYS * 86_400_000);

/** Góp ý (bảng Feedback — Idea có feedbackType) mới trong 14 ngày, chưa lưu trữ. */
async function loadFeedback(scope: Prisma.IdeaWhereInput, spaceIds: readonly string[], now: Date): Promise<SituationFeedback[]> {
  return db.idea.findMany({
    where: { AND: [scope, { spaceId: { in: [...spaceIds] } }, { feedbackType: { not: null } }, { archivedAt: null }, { createdAt: { gte: feedbackSince(now) } }] },
    orderBy: { createdAt: "desc" },
    take: FEEDBACK_MAX,
    select: { title: true, createdAt: true },
  });
}

const fileExists = async (ref: string): Promise<boolean> => (await db.memoryFile.count({ where: { source: SITUATION_SOURCE, sourceRef: ref } })) > 0;

// ---------- Dự án ----------

async function latestCheckIn(projectId: string) {
  const [row, targets] = await Promise.all([
    db.spaceProjectCheckIn.findFirst({
      where: { projectId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        createdAt: true,
        status: true,
        note: true,
        author: { select: { name: true } },
        targets: { orderBy: { sortOrder: "asc" }, select: { targetId: true, targetName: true, unit: true, valueBefore: true, valueAfter: true } },
      },
    }),
    db.spaceProjectTarget.findMany({ where: { projectId }, select: { id: true, target: true } }),
  ]);
  if (!row) return null;
  const goals = new Map(targets.map((t) => [t.id, t.target]));
  return {
    createdAt: row.createdAt,
    authorName: row.author?.name?.trim() || "Không rõ",
    status: row.status,
    note: row.note,
    targets: row.targets.map((t) => ({
      name: t.targetName,
      unit: t.unit,
      before: t.valueBefore,
      after: t.valueAfter,
      goal: t.targetId ? (goals.get(t.targetId) ?? null) : null,
    })),
  };
}

async function syncProjectSituation(projectId: string, now: Date): Promise<void> {
  const project = await db.spaceProject.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, spaceId: true, status: true, goalNote: true, endDate: true },
  });
  if (!project) return;
  const folders = await ensureMemoryFolders();
  const folder = folders.find((f) => f.projectId === project.id);
  if (!folder) return;
  const where = itemWhere(inProjectsWhere([project.id]), [project.spaceId]);
  const [items, checkIn, feedback, learning] = await Promise.all([
    loadItems(where),
    latestCheckIn(project.id),
    loadFeedback({ projectId: project.id }, [project.spaceId], now),
    db.spaceProjectNote.findFirst({ where: { projectId: project.id, kind: "LEARNING" }, orderBy: { createdAt: "desc" }, select: { title: true, body: true, createdAt: true } }),
  ]);
  const empty = items.open.length === 0 && items.doneCount === 0 && !checkIn;
  if (empty && !(await fileExists(project.id))) return;
  await writeAutoFile({
    folderId: folder.id,
    name: SITUATION_FILE_NAME,
    source: SITUATION_SOURCE,
    sourceRef: project.id,
    contentMd: formatProjectSituation({
      now,
      projectName: project.name,
      projectStatus: project.status,
      goalNote: project.goalNote,
      endYmd: project.endDate ? project.endDate.toISOString().slice(0, 10) : null,
      checkIn,
      openItems: items.open,
      doneCount: items.doneCount,
      feedback,
      learning,
    }),
    summary: situationSummary(items.open, now),
  });
}

// ---------- Sản phẩm ----------

/** Space mọi tài khoản đang dùng (không khoá, trừ ADMIN hệ thống) đều là thành viên — dữ liệu ở đó ghi được vào file ai cũng đọc. */
async function loadOpenSpaceIds(): Promise<Set<string>> {
  const users = await db.user.findMany({ where: { locked: false, role: { not: "ADMIN" } }, select: { id: true } });
  if (users.length === 0) return new Set();
  const counts = await db.spaceMember.groupBy({ by: ["spaceId"], where: { userId: { in: users.map((u) => u.id) } }, _count: { _all: true } });
  return openSpaceIds(
    counts.map((c) => ({ spaceId: c.spaceId, members: c._count._all })),
    users.length,
  );
}

const productScope = (productId: string, projectIds: readonly string[]): Prisma.WorkItemWhereInput =>
  projectIds.length > 0 ? { OR: [{ productId }, inProjectsWhere(projectIds)] } : { productId };

/** Có việc đang mở của sản phẩm ở space không mở / có mức bảo mật → file sản phẩm ghi 1 câu chỉ sang thư mục dự án. */
async function hasPrivateOpenItems(productId: string, projectIds: readonly string[], open: ReadonlySet<string>): Promise<boolean> {
  const count = await db.workItem.count({
    where: {
      AND: [
        productScope(productId, projectIds),
        { status: { in: [...OPEN_STATUSES] } },
        { OR: [{ spaceId: { notIn: [...open] } }, { securityLevelId: { not: null } }] },
      ],
    },
  });
  return count > 0;
}

async function syncProductSituation(productId: string, now: Date): Promise<void> {
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true, name: true } });
  if (!product) return;
  const folders = await ensureMemoryFolders();
  const folder = folders.find((f) => f.productId === product.id && f.kind === "product");
  if (!folder) return;
  const [open, projects] = await Promise.all([
    loadOpenSpaceIds(),
    db.spaceProject.findMany({ where: { productId: product.id }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true, spaceId: true, visibility: true } }),
  ]);
  // File của sản phẩm ai đăng nhập cũng đọc → bỏ dự án Riêng tư (EXC-1788), như dự án của space không mở.
  const shown = projects.filter((p) => open.has(p.spaceId) && p.visibility === "PUBLIC");
  const shownIds = shown.map((p) => p.id);
  const spaceIds = [...open];
  const [items, feedback, privateItems] = await Promise.all([
    loadItems(itemWhere(productScope(product.id, shownIds), spaceIds)),
    loadFeedback(shownIds.length > 0 ? { OR: [{ productId: product.id }, { projectId: { in: shownIds } }] } : { productId: product.id }, spaceIds, now),
    hasPrivateOpenItems(
      product.id,
      projects.map((p) => p.id),
      open,
    ),
  ]);
  const empty = items.open.length === 0 && items.doneCount === 0 && !shown.some((p) => p.status !== "PENDING");
  if (empty && !(await fileExists(product.id))) return;
  await writeAutoFile({
    folderId: folder.id,
    name: SITUATION_FILE_NAME,
    source: SITUATION_SOURCE,
    sourceRef: product.id,
    contentMd: formatProductSituation({
      now,
      productName: product.name,
      projects: shown.map((p) => ({ id: p.id, name: p.name, status: p.status })),
      openItems: items.open,
      doneCount: items.doneCount,
      feedback,
      omittedPrivate: privateItems || shown.length < projects.length,
    }),
    summary: situationSummary(items.open, now),
  });
}

// ---------- Làm mới kiểu lười ----------

/** Lượt dựng đang chạy theo khoá (2 lượt agent cùng lúc không dựng 2 lần). */
const inflight = new Map<string, Promise<void>>();
/** Dự án / sản phẩm vừa xét mà chưa có gì để ghi (không có file) → không xét lại trong 6 giờ. */
const checkedEmpty = new Map<string, number>();

function runOnce(key: string, label: string, fn: () => Promise<void>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  const job = importSafely(label, fn).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

function withTimeout(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[corp-memory] dựng Tình hình hiện tại quá ${ms} ms — chạy tiếp ở nền, lượt này dùng file cũ (nếu có)`);
      resolve();
    }, ms);
  });
  return Promise.race([work.then(() => undefined), timeout]).finally(() => clearTimeout(timer));
}

async function refreshStale(target: SituationTarget, now: Date): Promise<void> {
  const parts = [
    target.projectId ? { key: target.projectId, sync: syncProjectSituation, label: "tình hình dự án" } : null,
    target.productId ? { key: target.productId, sync: syncProductSituation, label: "tình hình sản phẩm" } : null,
  ].filter((p): p is NonNullable<typeof p> => p !== null);
  if (parts.length === 0) return;
  const files = await db.memoryFile.findMany({
    where: { source: SITUATION_SOURCE, sourceRef: { in: parts.map((p) => p.key) } },
    select: { sourceRef: true, updatedAt: true },
  });
  const stale = parts.filter((p) => {
    const file = files.find((f) => f.sourceRef === p.key);
    if (file) return !isSituationFresh(file.updatedAt, now);
    const checked = checkedEmpty.get(p.key);
    return checked === undefined || now.getTime() - checked >= SITUATION_MAX_AGE_MS;
  });
  await Promise.all(
    stale.map((p) =>
      runOnce(`${p.label}:${p.key}`, p.label, async () => {
        await p.sync(p.key, now);
        if (!(await fileExists(p.key))) checkedEmpty.set(p.key, now.getTime());
        else checkedEmpty.delete(p.key);
      }),
    ),
  );
}

/**
 * Làm mới "Tình hình hiện tại.md" của dự án và / hoặc sản phẩm khi chưa có hoặc cũ hơn 6 giờ. Không ném lỗi (chỉ ghi log), chờ tối đa
 * ~5 giây — quá thì trả về luôn (người gọi đọc file cũ nếu có), phần dựng chạy tiếp ở nền. Người gọi tự kiểm quyền đọc dự án / sản phẩm
 * trước khi đưa nội dung file cho ai (file nằm trong thư mục có luật xem riêng — visibility.ts).
 */
export async function ensureSituation(target: SituationTarget): Promise<void> {
  await importSafely("tình hình hiện tại", () => withTimeout(refreshStale(target, new Date()), SITUATION_TIMEOUT_MS));
}
