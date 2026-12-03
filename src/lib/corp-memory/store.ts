import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isSystemAdmin, listReadableSpaceIds, type AuthzSession } from "@/lib/authz";
import { createMemoryFileVersion } from "@/lib/corp-memory/note-write";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { hiddenMemoryFolderIds, productSpaceFolderMap, spaceFolderMap, type MemoryAccess } from "@/lib/corp-memory/visibility";
import {
  autoSummary,
  BY_SPACE_FOLDER_ID,
  BY_SPACE_FOLDER_NAME,
  MEMORY_ROOT_ID,
  MEMORY_ROOT_NAME,
  planAutoFolders,
  productBySpaceFolderId,
  productSpaceFolderId,
  spaceFolderId,
  spaceFolderName,
  type MemoryFolderRow,
  type MemorySource,
} from "@/lib/corp-memory/model";

// Bộ nhớ công ty — ghi DB dùng chung (server): thư mục tự tạo, thư mục con theo tên ("Họp", "Lưu trữ"…), file tự nạp theo khoá
// (source, sourceRef), lịch sử. Luật thuần: ./model.ts. Bảng: prisma/manual-migrations/2026-11-18c-corp-memory.sql.

type Client = Prisma.TransactionClient | typeof db;

export const FOLDER_SELECT = { id: true, parentId: true, name: true, kind: true, productId: true, projectId: true, sortOrder: true } as const;

/** Tạo gốc + thư mục sản phẩm / dự án còn thiếu, đổi tên / chuyển cha theo sản phẩm / dự án hiện tại. Trả mọi thư mục (đã cập nhật). */
export async function ensureMemoryFolders(): Promise<MemoryFolderRow[]> {
  const [folders, products, projects] = await Promise.all([
    db.memoryFolder.findMany({ select: FOLDER_SELECT }),
    db.product.findMany({ select: { id: true, name: true } }),
    db.spaceProject.findMany({ select: { id: true, name: true, productId: true } }),
  ]);
  const plan = planAutoFolders(folders, products, projects);
  if (plan.create.length === 0 && plan.update.length === 0) return folders;
  if (plan.create.length > 0) {
    // 1 câu INSERT: khoá ngoại parentId kiểm cuối câu → cha / con tạo cùng lúc được. Id cố định → 2 người mở cùng lúc không tạo trùng.
    await db.memoryFolder.createMany({ data: plan.create, skipDuplicates: true });
  }
  for (const u of plan.update) {
    await db.memoryFolder.update({ where: { id: u.id }, data: { name: u.name, parentId: u.parentId } });
  }
  return db.memoryFolder.findMany({ select: FOLDER_SELECT });
}

/** Thư mục con tên `name` (custom) của `parentId` ("Họp", "Lưu trữ"…): có thì dùng, chưa có thì tạo. */
export async function ensureChildFolder(client: Client, parentId: string, name: string): Promise<string> {
  const found = await client.memoryFolder.findFirst({ where: { parentId, name, kind: "custom" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (found) return found.id;
  const created = await client.memoryFolder.create({ data: { parentId, name, kind: "custom" }, select: { id: true } });
  return created.id;
}

/**
 * Thư mục của space dưới "Theo space" (tạo khi cần, id cố định theo space → 2 lượt cùng tạo không trùng; tên theo key + tên space hiện
 * tại). Ai thấy: visibility.ts (chỉ người / bot đọc được space).
 */
export async function ensureSpaceFolder(client: Client, space: { id: string; key: string; name: string }): Promise<string> {
  const id = spaceFolderId(space.id);
  const name = spaceFolderName(space);
  // 1 câu INSERT: khoá ngoại parentId kiểm cuối câu → gốc / "Theo space" / thư mục space tạo cùng lúc được.
  await client.memoryFolder.createMany({
    data: [
      { id: MEMORY_ROOT_ID, parentId: null, name: MEMORY_ROOT_NAME, kind: "corp" },
      { id: BY_SPACE_FOLDER_ID, parentId: MEMORY_ROOT_ID, name: BY_SPACE_FOLDER_NAME, kind: "custom" },
      { id, parentId: BY_SPACE_FOLDER_ID, name, kind: "custom" },
    ],
    skipDuplicates: true,
  });
  await client.memoryFolder.updateMany({ where: { id, OR: [{ name: { not: name } }, { parentId: { not: BY_SPACE_FOLDER_ID } }] }, data: { name, parentId: BY_SPACE_FOLDER_ID } });
  return id;
}

/**
 * "<Sản phẩm>/Theo space/<KEY> <tên space>" (tạo khi cần, id cố định theo sản phẩm + space) — chỗ ghi chú agent của việc không thuộc dự
 * án mà có sản phẩm. `productFolder` = thư mục sản phẩm đã có (ensureMemoryFolders). Ai thấy: như thư mục space (visibility.ts).
 */
export async function ensureProductSpaceFolder(
  client: Client,
  productFolder: { id: string; productId: string },
  space: { id: string; key: string; name: string },
): Promise<string> {
  const middle = productBySpaceFolderId(productFolder.productId);
  const id = productSpaceFolderId(productFolder.productId, space.id);
  const name = spaceFolderName(space);
  await client.memoryFolder.createMany({
    data: [
      { id: middle, parentId: productFolder.id, name: BY_SPACE_FOLDER_NAME, kind: "custom" },
      { id, parentId: middle, name, kind: "custom" },
    ],
    skipDuplicates: true,
  });
  await client.memoryFolder.updateMany({ where: { id: middle, parentId: { not: productFolder.id } }, data: { parentId: productFolder.id } });
  await client.memoryFolder.updateMany({ where: { id, OR: [{ name: { not: name } }, { parentId: { not: middle } }] }, data: { name, parentId: middle } });
  return id;
}

/** Quyền xem bộ nhớ của người / bot gọi (luật: visibility.ts). */
export async function loadMemoryAccess(session: AuthzSession): Promise<MemoryAccess> {
  const [readable, projects, spaces, products] = await Promise.all([
    listReadableSpaceIds(session),
    // Chỉ dự án người / bot xem được (EXC-1788): thư mục của dự án Riêng tư không có tên → ẩn cả cây con (hiddenMemoryFolderIds).
    readableProjectWhere(session).then((where) => db.spaceProject.findMany({ where, select: { id: true, spaceId: true } })),
    db.space.findMany({ select: { id: true } }),
    db.product.findMany({ select: { id: true } }),
  ]);
  return {
    isAdmin: isSystemAdmin(session),
    readableSpaceIds: readable === "ALL" ? "ALL" : new Set(readable),
    projectSpaces: new Map(projects.map((p) => [p.id, p.spaceId])),
    spaceFolders: new Map([
      ...spaceFolderMap(spaces.map((sp) => sp.id)),
      ...productSpaceFolderMap(
        products.map((p) => p.id),
        spaces.map((sp) => sp.id),
      ),
    ]),
  };
}

/** Thư mục `session` không được thấy (gốc cây con bị ẩn). */
export async function hiddenFoldersFor(session: AuthzSession, folders: readonly MemoryFolderRow[]): Promise<Set<string>> {
  return hiddenMemoryFolderIds(folders, await loadMemoryAccess(session));
}

export async function addVersion(
  client: Client,
  file: { id: string; name: string; contentMd: string },
  createdById: string | null,
  note: string | null,
): Promise<void> {
  await createMemoryFileVersion(client, file, createdById, note);
}

export interface AutoFileInput {
  folderId: string;
  name: string;
  source: MemorySource;
  sourceRef: string;
  contentMd: string;
  summary?: string;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/**
 * Ghi file tự nạp theo khoá (source, sourceRef): chưa có → tạo; có mà khác (nội dung / tên / thư mục) → cập nhật + 1 bản lịch sử;
 * giống hệt → không ghi. Trả "created" | "updated" | "unchanged".
 */
export async function writeAutoFile(input: AutoFileInput): Promise<"created" | "updated" | "unchanged"> {
  const summary = input.summary ?? autoSummary(input.contentMd);
  const key = { source_sourceRef: { source: input.source, sourceRef: input.sourceRef } };
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await db.memoryFile.findUnique({ where: key, select: { id: true, folderId: true, name: true, contentMd: true, summary: true } });
    if (existing) {
      if (existing.folderId === input.folderId && existing.name === input.name && existing.contentMd === input.contentMd && existing.summary === summary) {
        return "unchanged";
      }
      await db.$transaction(async (tx) => {
        const file = await tx.memoryFile.update({
          where: { id: existing.id },
          data: { folderId: input.folderId, name: input.name, contentMd: input.contentMd, summary, updatedById: null },
          select: { id: true, name: true, contentMd: true },
        });
        await addVersion(tx, file, null, "Nạp tự động");
      });
      return "updated";
    }
    try {
      await db.$transaction(async (tx) => {
        const file = await tx.memoryFile.create({
          data: { folderId: input.folderId, name: input.name, contentMd: input.contentMd, summary, source: input.source, sourceRef: input.sourceRef },
          select: { id: true, name: true, contentMd: true },
        });
        await addVersion(tx, file, null, "Nạp tự động");
      });
      return "created";
    } catch (err) {
      // Lượt nạp khác vừa tạo cùng khoá → đọc lại và cập nhật.
      if (!isUniqueViolation(err) || attempt > 0) throw err;
    }
  }
  return "unchanged";
}
