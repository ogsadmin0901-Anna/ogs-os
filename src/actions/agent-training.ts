"use server";

import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isHumanUser } from "@/lib/projects/project-item-access";
import { isSystemAdmin } from "@/lib/permissions";
import { canAccessSpace, listReadableSpaceIds } from "@/lib/authz";
import { TRAINER_ONLY } from "@/lib/agent-training/hub";
import { ActionError } from "@/lib/action-error";
import { assertId, assertIdArray } from "@/lib/ids";
import { r2, R2_BUCKET } from "@/lib/r2";
import { parseInput } from "@/lib/validations/goal";
import { ATTACHMENT_TYPES, handleUpload, type UploadResult } from "@/lib/upload-route";
import {
  AGENT_ROLES,
  MEMORY_KINDS,
  MEMORY_LIMITS,
  MEMORY_R2_FOLDER,
  MEMORY_STATUSES,
  findSecret,
  memoryObjectKey,
  normalizeRole,
  normalizeTag,
  titleKey,
} from "@/lib/agent/memory-model";
import { draftIssues, duplicateTitles, splitMarkdown } from "@/lib/agent-training/import";
import type {
  ExistingTitle,
  ImportPreview,
  TrainingCounts,
  TrainingDetail,
  TrainingFileView,
  TrainingList,
  TrainingListItem,
  TrainingRef,
  TrainingSpace,
} from "@/lib/agent-training/types";

// Trang Kiến thức (Users → Agent AI, EXC-907): người dạy kiến thức cho 6 agent (PO, Dev, Review, UI-UX, Tester, Research).
// MỌI NGƯỜI THẬT đăng nhập (owner 2026-11-27: "mở cho mọi người vào để training, thêm data, đọc data" — trước đây chỉ Admin hệ thống;
// bot / tài khoản SYSTEM không được — isHumanUser): tạo, sửa,
// đổi phạm vi (dùng chung ↔ space), duyệt (Chờ duyệt → Đang dùng; mục cũ được thay thế → Đã lưu trữ), lưu trữ, gắn ảnh có chú thích,
// nhập file Markdown (lib/agent-training/import.ts). Không xoá cứng. Chặn token / mật khẩu (findSecret) khi ghi.
// Bot ghi kiến thức qua /api/agent/v1/memory (lib/agent/memory.ts) — luật bot nằm ở đó, không ở đây.

/** Trang Kiến thức (Users → Agent AI) — ô tổng quan + cột "Xem theo" đếm lại sau mỗi lần ghi. */
const PAGE = "/users/agents";
/** Số mục tối đa 1 lần tải danh sách. */
/** Danh sách không giới hạn số mục (chủ sản phẩm 2026-11-10: dạy bao nhiêu tuỳ ý). */
/** Số mục tối đa 1 lần nhập / duyệt. */
/** Nhập / duyệt 1 lần: không giới hạn thực tế — chỉ chặn số vô lý (gửi nhầm). */
const BATCH_MAX = 10_000;
/** Văn bản nhập tối đa (ký tự) — ~300 mục × 4000 ký tự. */
const IMPORT_TEXT_MAX = 1_200_000;
/** Ảnh / tệp gửi qua server action (giới hạn body 5MB — next.config.ts). */
const FILE_MAX_BYTES = 4 * 1024 * 1024;

async function requireTrainer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await isHumanUser(session.user.id))) throw new ActionError(TRAINER_ONLY);
  return session;
}

const NOT_FOUND = "Mục kiến thức không tồn tại — tải lại trang";

/**
 * Phạm vi người dạy thấy / sửa: kho chung (spaceId null) + kiến thức của space mình là thành viên — như mọi chỗ khác (docs/AUTHZ.md:
 * không phải thành viên thì không thấy). Admin hệ thống thấy hết.
 */
async function trainingScopeWhere(session: AuthSession): Promise<Prisma.AgentMemoryWhereInput> {
  const ids = await listReadableSpaceIds(session);
  return ids === "ALL" ? {} : { OR: [{ spaceId: null }, { spaceId: { in: ids } }] };
}

/** Mục nằm trong phạm vi người gọi — không thì báo "không tồn tại" (không lộ mục của space khác). */
async function assertTrainingInScope(session: AuthSession, memoryId: string): Promise<void> {
  const row = await db.agentMemory.findFirst({ where: { AND: [{ id: memoryId }, await trainingScopeWhere(session)] }, select: { id: true } });
  if (!row) throw new ActionError(NOT_FOUND);
}

// ---------- Kiểm dữ liệu vào ----------

const idSchema = z.string().regex(/^[a-z0-9]{1,30}$/, "Mã không hợp lệ");
const kindSchema = z.enum(MEMORY_KINDS, "Loại không hợp lệ");

/** Vai: chuẩn hoá (pm → po), bỏ trùng, chỉ 6 vai của bộ chạy. Rỗng = mọi vai. */
const rolesSchema = z
  .array(z.string().max(MEMORY_LIMITS.role), "Vai không hợp lệ")
  .max(MEMORY_LIMITS.roles)
  .transform((roles, ctx) => {
    const out = [...new Set(roles.map(normalizeRole).filter(Boolean))];
    const bad = out.find((r) => !(AGENT_ROLES as readonly string[]).includes(r));
    if (bad) ctx.addIssue({ code: "custom", message: `Vai "${bad}" không có — chọn trong ${AGENT_ROLES.join(", ")}` });
    return out;
  });

const tagsSchema = z
  .array(z.string().max(MEMORY_LIMITS.tag * 2), "Tag không hợp lệ")
  .max(MEMORY_LIMITS.tags, `Tối đa ${MEMORY_LIMITS.tags} tag`)
  .transform((tags) => [...new Set(tags.map(normalizeTag).filter(Boolean))]);

const text = (field: string, max: number) =>
  z
    .string(`${field} không hợp lệ`)
    .transform((v) => v.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1, `Thiếu ${field.toLowerCase()}`).max(max, `${field} dài quá ${max} ký tự`));

const optionalText = (field: string, max: number) =>
  z
    .string(`${field} không hợp lệ`)
    .nullish()
    .transform((v) => v?.replace(/\r\n?/g, "\n").trim() || null)
    .pipe(z.string().max(max, `${field} dài quá ${max} ký tự`).nullable());

const saveSchema = z.object({
  id: idSchema.nullish(),
  title: text("Tiêu đề", MEMORY_LIMITS.title),
  summary: optionalText("Tóm tắt", MEMORY_LIMITS.summary),
  content: text("Nội dung", MEMORY_LIMITS.content),
  kind: kindSchema,
  roles: rolesSchema,
  spaceId: idSchema.nullable(),
  tags: tagsSchema,
  pinned: z.boolean(),
  status: z.enum(["ACTIVE", "DRAFT"]).optional(),
});

const filtersSchema = z.object({
  role: z.enum(AGENT_ROLES).nullish(),
  kind: kindSchema.nullish(),
  scope: z.union([z.literal("shared"), idSchema]).nullish(),
  status: z.enum(MEMORY_STATUSES).default("ACTIVE"),
  q: z.string().trim().max(200).nullish(),
});

const defaultsSchema = z.object({ roles: rolesSchema, kind: kindSchema, spaceId: idSchema.nullable() });

const importItemSchema = z.object({
  title: z.string().max(MEMORY_LIMITS.title * 4),
  summary: z.string().max(MEMORY_LIMITS.summary * 4).nullable(),
  content: z.string().max(MEMORY_LIMITS.content * 4),
  kind: kindSchema.nullable(),
  pinned: z.boolean(),
});

function assertNoSecretIn(values: ReadonlyArray<string | null | undefined>): void {
  for (const v of values) {
    const label = v ? findSecret(v) : null;
    if (label) throw new ActionError(`Nội dung có vẻ chứa ${label} — không lưu token / mật khẩu vào kiến thức agent`);
  }
}

/** Space chọn cho mục phải tồn tại VÀ người dạy là thành viên (dạy kiến thức riêng cho space mình). null = kho chung. */
async function assertSpace(session: AuthSession, spaceId: string | null): Promise<void> {
  if (!spaceId) return;
  if (!(await db.space.findUnique({ where: { id: spaceId }, select: { id: true } }))) throw new ActionError("Space không tồn tại — tải lại trang");
  if (!(await canAccessSpace(session, spaceId))) throw new ActionError("Bạn không ở space này — chọn space khác hoặc dùng chung");
}

// ---------- Đọc ra ----------

const REF_SELECT = { id: true, title: true, status: true } satisfies Prisma.AgentMemorySelect;

const LIST_SELECT = {
  id: true,
  title: true,
  summary: true,
  kind: true,
  status: true,
  roles: true,
  pinned: true,
  tags: true,
  spaceId: true,
  useCount: true,
  lastUsedAt: true,
  createdAt: true,
  updatedAt: true,
  space: { select: { key: true } },
  sourceTask: { select: { id: true, taskNumber: true, spaceId: true, space: { select: { key: true } } } },
  createdBy: { select: { name: true, role: true } },
  supersedes: { select: REF_SELECT },
  _count: { select: { files: true } },
} satisfies Prisma.AgentMemorySelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  content: true,
  repo: true,
  reviewedAt: true,
  expiresAt: true,
  reviewedBy: { select: { name: true } },
  supersededBy: { select: REF_SELECT, orderBy: { createdAt: "asc" } },
  files: {
    select: { id: true, fileUrl: true, fileName: true, fileSize: true, mimeType: true, caption: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.AgentMemorySelect;

type ListRow = Prisma.AgentMemoryGetPayload<{ select: typeof LIST_SELECT }>;
type DetailRow = Prisma.AgentMemoryGetPayload<{ select: typeof DETAIL_SELECT }>;

function toListItem(row: ListRow): TrainingListItem {
  const task = row.sourceTask;
  const code = task?.space && task.taskNumber != null ? `${task.space.key}-${task.taskNumber}` : null;
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    kind: row.kind,
    status: row.status,
    roles: row.roles,
    pinned: row.pinned,
    tags: row.tags,
    spaceId: row.spaceId,
    spaceKey: row.space?.key ?? null,
    useCount: row.useCount,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    source: {
      taskCode: code,
      taskHref: code && task?.spaceId ? `/spaces/${task.spaceId}/work-items/${task.id}` : null,
      createdByName: row.createdBy?.name ?? null,
      createdByAgent: row.createdBy?.role === "SYSTEM",
    },
    fileCount: row._count.files,
    supersedes: row.supersedes,
  };
}

function toDetail(row: DetailRow): TrainingDetail {
  return {
    ...toListItem(row),
    content: row.content,
    repo: row.repo,
    reviewedByName: row.reviewedBy?.name ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    supersededBy: row.supersededBy satisfies TrainingRef[],
    files: row.files.map(
      (f): TrainingFileView => ({
        id: f.id,
        url: f.fileUrl,
        fileName: f.fileName,
        fileSize: f.fileSize,
        isImage: f.mimeType?.startsWith("image/") ?? false,
        caption: f.caption,
      }),
    ),
  };
}

async function loadDetail(id: string): Promise<TrainingDetail> {
  const row = await db.agentMemory.findUnique({ where: { id }, select: DETAIL_SELECT });
  if (!row) throw new ActionError("Mục kiến thức không tồn tại — tải lại trang");
  return toDetail(row);
}

/** Id các mục có chữ `q` trong tiêu đề / tóm tắt / nội dung / tag — không phân biệt hoa thường, có dấu hay không. */
async function searchIds(q: string): Promise<string[]> {
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "agent_memory"
    WHERE lower(public.agent_memory_unaccent(concat_ws(' ', "title", "summary", "content", array_to_string("tags", ' '))))
      LIKE '%' || lower(public.agent_memory_unaccent(${escaped})) || '%' ESCAPE '\\'
    LIMIT 2000`;
  return rows.map((r) => r.id);
}

export async function listTrainingSpaces(): Promise<TrainingSpace[]> {
  const session = await requireTrainer();
  const ids = await listReadableSpaceIds(session);
  return db.space.findMany({ where: ids === "ALL" ? {} : { id: { in: ids } }, orderBy: { key: "asc" }, select: { id: true, key: true, name: true } });
}

export async function listTraining(filters: unknown): Promise<TrainingList> {
  const session = await requireTrainer();
  const f = parseInput(filtersSchema, filters ?? {});
  const base: Prisma.AgentMemoryWhereInput[] = [await trainingScopeWhere(session)];
  // Lọc theo vai = kiến thức vai đó nhận được: mục của vai + mục cho mọi vai.
  if (f.role) base.push({ OR: [{ roles: { isEmpty: true } }, { roles: { has: f.role } }] });
  if (f.kind) base.push({ kind: f.kind });
  if (f.scope) base.push({ spaceId: f.scope === "shared" ? null : f.scope });
  if (f.q) base.push({ id: { in: await searchIds(f.q) } });

  // Chờ duyệt: cũ trước (hàng đợi, giữ thứ tự file nhập); còn lại: Luôn đưa trước, mới sửa trước.
  const orderBy: Prisma.AgentMemoryOrderByWithRelationInput[] =
    f.status === "DRAFT" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ pinned: "desc" }, { updatedAt: "desc" }, { id: "asc" }];
  const [rows, grouped] = await Promise.all([
    db.agentMemory.findMany({ where: { AND: [...base, { status: f.status }] }, orderBy, select: LIST_SELECT }),
    db.agentMemory.groupBy({ by: ["status"], where: { AND: base }, _count: { _all: true } }),
  ]);
  const counts: TrainingCounts = { ACTIVE: 0, DRAFT: 0, ARCHIVED: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;
  return { items: rows.map(toListItem), counts };
}

export async function getTraining(id: string): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const memoryId = parseInput(idSchema, id);
  await assertTrainingInScope(session, memoryId);
  return loadDetail(memoryId);
}

// ---------- Trùng tiêu đề ----------

/** Mục Đang dùng / Chờ duyệt cùng phạm vi (space + repo) có tiêu đề trùng (bỏ dấu, không phân biệt hoa thường) — như lib/agent/memory.ts. */
async function findDuplicate(spaceId: string | null, repo: string | null, title: string, exceptIds: string[]) {
  const key = titleKey(title);
  const rows = await db.agentMemory.findMany({
    where: { status: { in: ["ACTIVE", "DRAFT"] }, spaceId, repo, id: { notIn: exceptIds } },
    select: { id: true, title: true },
  });
  return rows.find((r) => titleKey(r.title) === key) ?? null;
}

// ---------- Ghi ----------

/** Thêm mới (id null) hoặc sửa 1 mục. Người dạy đổi được phạm vi (vd bài học của EXC → dùng chung). */
export async function saveTraining(input: unknown): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const data = parseInput(saveSchema, input);
  assertNoSecretIn([data.title, data.summary, data.content, ...data.tags]);
  await assertSpace(session, data.spaceId);
  if (data.id) await assertTrainingInScope(session, data.id);

  const fields = {
    title: data.title,
    summary: data.summary,
    content: data.content,
    kind: data.kind,
    roles: data.roles,
    spaceId: data.spaceId,
    tags: data.tags,
    pinned: data.pinned,
  };

  if (!data.id) {
    const dup = await findDuplicate(data.spaceId, null, data.title, []);
    if (dup) throw new ActionError(`Đã có mục "${dup.title}" cùng phạm vi — sửa mục đó hoặc đặt tên khác`);
    const created = await db.agentMemory.create({
      data: { ...fields, status: data.status ?? "ACTIVE", createdById: session.user.id },
      select: { id: true },
    });
    revalidatePath(PAGE);
    return loadDetail(created.id);
  }

  const row = await db.agentMemory.findUnique({ where: { id: data.id }, select: { id: true, status: true, repo: true } });
  if (!row) throw new ActionError(NOT_FOUND);
  if (row.status !== "ARCHIVED") {
    const dup = await findDuplicate(data.spaceId, row.repo, data.title, [row.id]);
    if (dup) throw new ActionError(`Đã có mục "${dup.title}" cùng phạm vi — đặt tên khác`);
  }
  await db.agentMemory.update({ where: { id: row.id }, data: fields, select: { id: true } });
  revalidatePath(PAGE);
  return loadDetail(row.id);
}

/** Duyệt nhiều mục Chờ duyệt → Đang dùng. Mục được thay thế (supersedes) → Đã lưu trữ. */
export async function approveTraining(ids: string[]): Promise<{ approved: number }> {
  const session = await requireTrainer();
  const list = assertIdArray(ids, BATCH_MAX, "Danh sách mục");
  if (list.length === 0) throw new ActionError("Chưa chọn mục nào");
  const inScope = await db.agentMemory.count({ where: { AND: [{ id: { in: list } }, await trainingScopeWhere(session)] } });
  if (inScope !== new Set(list).size) throw new ActionError("Có mục không còn hoặc thuộc space bạn không ở — tải lại trang");
  const review = { reviewedById: session.user.id, reviewedAt: new Date() };
  const approved = await db.$transaction(async (tx) => {
    // Khoá các bản nháp rồi mới đọc: tab khác vừa sửa / lưu trữ bản nháp thì bản đó không được duyệt, và mục cũ nó định thay
    // KHÔNG bị lưu trữ oan (chỉ lưu trữ mục cũ của bản nháp thật sự vừa duyệt).
    const locked = await tx.$queryRaw<{ id: string; supersedesId: string | null }[]>(
      Prisma.sql`SELECT "id", "supersedesId" FROM "agent_memory" WHERE "id" IN (${Prisma.join(list)}) AND "status" = 'DRAFT' FOR UPDATE`,
    );
    if (locked.length === 0) return 0;
    await tx.agentMemory.updateMany({ where: { id: { in: locked.map((d) => d.id) } }, data: { status: "ACTIVE", ...review } });
    const replaced = locked.flatMap((d) => (d.supersedesId ? [d.supersedesId] : []));
    if (replaced.length) {
      await tx.agentMemory.updateMany({ where: { id: { in: replaced }, status: { not: "ARCHIVED" } }, data: { status: "ARCHIVED", ...review } });
    }
    return locked.length;
  });
  if (approved === 0) throw new ActionError("Các mục đã chọn không còn ở trạng thái Chờ duyệt — tải lại trang");
  revalidatePath(PAGE);
  return { approved };
}

/** Thôi dùng (không xoá): → Đã lưu trữ. */
export async function archiveTraining(id: string): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const memoryId = parseInput(idSchema, id);
  await assertTrainingInScope(session, memoryId);
  const res = await db.agentMemory.updateMany({
    where: { id: memoryId, status: { not: "ARCHIVED" } },
    data: { status: "ARCHIVED", reviewedById: session.user.id, reviewedAt: new Date() },
  });
  if (res.count === 0) throw new ActionError("Mục đã lưu trữ hoặc không còn — tải lại trang");
  revalidatePath(PAGE);
  return loadDetail(memoryId);
}

/**
 * Xoá vĩnh viễn 1 mục ĐÃ LƯU TRỮ (kiến thức sai hẳn — owner 2026-11-22). Phải lưu trữ trước (2 bước, khỏi bấm nhầm). Ảnh minh hoạ xoá
 * theo (cascade); mục khác đang trỏ "thay cho" mục này → null.
 */
export async function deleteTraining(id: string): Promise<void> {
  // Xoá vĩnh viễn: CHỈ Admin hệ thống (mở Agent AI cho mọi người 2026-11-27 nhưng giữ bước không lấy lại được cho Admin — lưu trữ là đủ
  // để agent thôi dùng).
  const session = await requireTrainer();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin xoá vĩnh viễn được — lưu trữ là agent đã thôi dùng");
  const memoryId = parseInput(idSchema, id);
  const files = await db.agentMemoryFile.findMany({ where: { memoryId }, select: { key: true } });
  const res = await db.agentMemory.deleteMany({ where: { id: memoryId, status: "ARCHIVED" } });
  if (res.count === 0) throw new ActionError("Chỉ xoá được mục đã lưu trữ — lưu trữ trước rồi xoá, hoặc tải lại trang");
  for (const key of new Set(files.map((f) => f.key))) await removeOrphanR2(key);
  revalidatePath(PAGE);
}

/** Xoá object R2 của thư mục agent-memory/ khi không dòng nào còn trỏ tới (link gắn từ task / bình luận không xoá). Lỗi chỉ ghi log. */
async function removeOrphanR2(key: string): Promise<void> {
  if (!key.startsWith(`${MEMORY_R2_FOLDER}/`) || (await db.agentMemoryFile.count({ where: { key } })) > 0) return;
  await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err: unknown) => {
    console.error("[agent-training] xoá file R2 thất bại:", key, err);
  });
}

/** Lấy lại mục đã lưu trữ → Đang dùng (lưu trữ nhầm). */
export async function restoreTraining(id: string): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const memoryId = parseInput(idSchema, id);
  await assertTrainingInScope(session, memoryId);
  const row = await db.agentMemory.findUnique({ where: { id: memoryId }, select: { id: true, status: true, spaceId: true, repo: true, title: true } });
  if (!row || row.status !== "ARCHIVED") throw new ActionError("Mục không ở trạng thái Đã lưu trữ — tải lại trang");
  const dup = await findDuplicate(row.spaceId, row.repo, row.title, [row.id]);
  if (dup) throw new ActionError(`Đang có mục "${dup.title}" cùng phạm vi — lưu trữ hoặc đổi tên mục đó trước`);
  await db.agentMemory.update({
    where: { id: row.id },
    data: { status: "ACTIVE", reviewedById: session.user.id, reviewedAt: new Date() },
    select: { id: true },
  });
  revalidatePath(PAGE);
  return loadDetail(row.id);
}

// ---------- Nhập file ----------

/** Tách văn bản thành các mục + các mục đang có trong kho trùng tiêu đề (mọi phạm vi — client so theo phạm vi đang chọn). */
export async function previewImport(markdown: string, defaults: unknown): Promise<ImportPreview> {
  const session = await requireTrainer();
  const text = parseInput(z.string().max(IMPORT_TEXT_MAX, "File quá dài — tách thành nhiều file"), markdown);
  parseInput(defaultsSchema, defaults);
  const items = splitMarkdown(text);
  if (items.length === 0) throw new ActionError("Không tìm thấy mục nào — mỗi mục bắt đầu bằng dòng '## Tiêu đề'");
  if (items.length > BATCH_MAX) throw new ActionError(`File có ${items.length} mục — tối đa ${BATCH_MAX} mục mỗi lần nhập`);
  return { items, existing: await existingTitles(session, items.map((i) => i.title)) };
}

async function existingTitles(session: AuthSession, titles: string[]): Promise<ExistingTitle[]> {
  const keys = new Set(titles.map(titleKey).filter(Boolean));
  if (keys.size === 0) return [];
  const rows = await db.agentMemory.findMany({
    where: { AND: [{ status: { in: ["ACTIVE", "DRAFT"] }, repo: null }, await trainingScopeWhere(session)] },
    select: { id: true, title: true, spaceId: true, status: true },
  });
  return rows.flatMap((r) => {
    const key = titleKey(r.title);
    return keys.has(key) ? [{ key, id: r.id, title: r.title, spaceId: r.spaceId, status: r.status }] : [];
  });
}

/** Lưu các mục đã xem trước thành Chờ duyệt (phạm vi mặc định: dùng chung). Có lỗi / trùng tên → không lưu mục nào. */
export async function commitImport(items: unknown, defaults: unknown): Promise<{ created: number }> {
  const session = await requireTrainer();
  const list = parseInput(z.array(importItemSchema).min(1, "Chưa có mục nào để lưu").max(BATCH_MAX, `Tối đa ${BATCH_MAX} mục mỗi lần nhập`), items);
  const d = parseInput(defaultsSchema, defaults);
  await assertSpace(session, d.spaceId);

  list.forEach((item, i) => {
    const issue = draftIssues(item)[0];
    if (issue) throw new ActionError(`Mục ${i + 1} "${item.title.trim().slice(0, 60)}": ${issue}`);
  });
  const dupInFile = duplicateTitles(list)[0];
  if (dupInFile) throw new ActionError(`"${dupInFile.title}" xuất hiện ${dupInFile.indexes.length} lần — đổi tên hoặc bỏ bớt`);
  const inStore = (await existingTitles(session, list.map((i) => i.title))).filter((e) => e.spaceId === d.spaceId);
  if (inStore.length) {
    const names = inStore.slice(0, 3).map((e) => `"${e.title}"`).join(", ");
    throw new ActionError(`Đã có ${inStore.length} mục cùng tên trong phạm vi này (${names}${inStore.length > 3 ? ", …" : ""}) — bỏ các mục đó trước khi lưu`);
  }

  // createdAt tăng dần theo thứ tự trong file → hàng Chờ duyệt (cũ trước) giữ đúng thứ tự file.
  const start = Date.now();
  const res = await db.agentMemory.createMany({
    data: list.map((item, i) => ({
      title: item.title.trim(),
      summary: item.summary?.trim() || null,
      content: item.content.replace(/\r\n?/g, "\n").trim(),
      kind: item.kind ?? d.kind,
      pinned: item.pinned,
      roles: d.roles,
      spaceId: d.spaceId,
      status: "DRAFT" as const,
      createdById: session.user.id,
      createdAt: new Date(start + i),
    })),
  });
  revalidatePath(PAGE);
  return { created: res.count };
}

// ---------- Ảnh / tệp minh hoạ (cho người xem; agent chỉ đọc chú thích) ----------

const captionSchema = z
  .string("Chú thích không hợp lệ")
  .transform((v) => v.trim())
  .pipe(z.string().min(1, "Ghi chú thích cho ảnh — agent chỉ đọc được chú thích").max(MEMORY_LIMITS.caption, `Chú thích dài quá ${MEMORY_LIMITS.caption} ký tự`));

/**
 * Tải ảnh / tệp (form: file + caption) lên R2 `agent-memory/<memoryId>-<ms>-<tên>` rồi gắn vào mục. Dùng lại handleUpload của
 * /api/upload* (giới hạn tốc độ, đuôi trong allow-list, ảnh phải đúng magic bytes, lưu DB lỗi thì xoá file vừa tải) qua 1 request dựng
 * từ FormData — cùng một đường kiểm với mọi route tải file khác. Bot không gắn ảnh (chỉ người, ở trang này).
 */
export async function uploadTrainingFile(id: string, formData: FormData): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const memoryId = parseInput(idSchema, id);
  await assertTrainingInScope(session, memoryId);
  if (!(formData instanceof FormData)) throw new ActionError("Dữ liệu tải lên không hợp lệ");
  const caption = parseInput(captionSchema, formData.get("caption"));
  assertNoSecretIn([caption]);
  const file = formData.get("file");
  if (!(file instanceof File)) throw new ActionError("Chưa chọn file");

  const body = new FormData();
  body.set("file", file);
  const res = await handleUpload(new NextRequest("http://localhost/agent-training/upload", { method: "POST", body }), {
    entityField: "memoryId",
    entityId: memoryId,
    maxBytes: FILE_MAX_BYTES,
    allowedTypes: ATTACHMENT_TYPES,
    inlineVideo: true,
    authorize: async (s, memId) => {
      if (!(await isHumanUser(s.user.id))) throw new ActionError(TRAINER_ONLY);
      const row = await db.agentMemory.findUnique({ where: { id: memId }, select: { id: true, _count: { select: { files: true } } } });
      if (!row) throw new ActionError("Mục kiến thức không tồn tại — tải lại trang");
      if (row._count.files >= MEMORY_LIMITS.files) throw new ActionError(`Tối đa ${MEMORY_LIMITS.files} ảnh / tệp trên 1 mục`);
      return row.id;
    },
    objectKey: (memId, safeName) => memoryObjectKey(memId, safeName, Date.now()),
    afterUpload: async (s, memId, f: UploadResult) => {
      await db.agentMemoryFile.create({
        data: { memoryId: memId, fileUrl: f.fileUrl, key: f.key, fileName: f.fileName, fileSize: f.fileSize, mimeType: f.mimeType, caption, uploadedById: s.user.id },
      });
    },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ActionError(err?.error ?? "Không tải được file, thử lại");
  }
  revalidatePath(PAGE);
  return loadDetail(memoryId);
}

/** Sửa chú thích ảnh / tệp. */
export async function setTrainingFileCaption(fileId: string, caption: string): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const id = assertId(fileId, "Mã file");
  const value = parseInput(captionSchema, caption);
  assertNoSecretIn([value]);
  const file = await db.agentMemoryFile.findUnique({ where: { id }, select: { id: true, memoryId: true } });
  if (!file) throw new ActionError("File không còn — tải lại trang");
  await assertTrainingInScope(session, file.memoryId);
  await db.agentMemoryFile.update({ where: { id }, data: { caption: value }, select: { id: true } });
  revalidatePath(PAGE);
  return loadDetail(file.memoryId);
}

/** Gỡ ảnh / tệp khỏi mục (xoá luôn file trên R2 nếu là file tải lên cho kiến thức agent). */
export async function removeTrainingFile(fileId: string): Promise<TrainingDetail> {
  const session = await requireTrainer();
  const id = assertId(fileId, "Mã file");
  const file = await db.agentMemoryFile.findUnique({ where: { id }, select: { id: true, memoryId: true, key: true } });
  if (!file) throw new ActionError("File không còn — tải lại trang");
  await assertTrainingInScope(session, file.memoryId);
  await db.agentMemoryFile.delete({ where: { id } });
  await removeOrphanR2(file.key);
  revalidatePath(PAGE);
  return loadDetail(file.memoryId);
}
