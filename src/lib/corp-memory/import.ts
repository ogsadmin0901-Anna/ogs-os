import "server-only";
import { db } from "@/lib/db";
import {
  checkInSummary,
  formatCheckInFile,
  learningSummary,
  planSummary,
  formatLearningFile,
  formatPlanFile,
  IMPORT_FILE_NAME,
  importKey,
} from "@/lib/corp-memory/import-format";
import { ensureMemoryFolders, writeAutoFile } from "@/lib/corp-memory/store";

// Bộ nhớ công ty — NẠP TỰ ĐỘNG (spec § Nạp tự động). Chỉ thêm / cập nhật file, không xoá dữ liệu nguồn. Gọi từ:
//  - actions/project-activity.ts: check-in (createProjectCheckIn) → Check-in.md; Learnings (tạo / sửa / xoá) → Bài học.md;
//  - lib/projects/plan-file-store.ts (tải file / lấy link Google Sheets) + actions/project-plan-file.ts (xoá) → File plan.md;
//  - nút "Đồng bộ lại" của thư mục dự án (actions/corp-memory.ts).
// Lỗi nạp KHÔNG làm hỏng thao tác gốc: luôn gọi qua importSafely (chỉ ghi log).

export type ProjectPart = "checkin" | "learning" | "plan";
const ALL_PARTS: readonly ProjectPart[] = ["checkin", "learning", "plan"];

export async function importSafely(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[corp-memory] nạp ${label} lỗi`, err);
  }
}

async function projectFolderId(projectId: string): Promise<string | null> {
  const folders = await ensureMemoryFolders();
  return folders.find((f) => f.projectId === projectId)?.id ?? null;
}

const userName = (u: { name: string | null } | null | undefined): string => u?.name?.trim() || "Không rõ";

/** Dựng lại Check-in.md / Bài học.md / File plan.md của dự án (chưa có dữ liệu và chưa có file → không tạo file rỗng). */
export async function syncProjectMemory(projectId: string, parts: readonly ProjectPart[] = ALL_PARTS): Promise<void> {
  const project = await db.spaceProject.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
  if (!project) return;
  const folderId = await projectFolderId(project.id);
  if (!folderId) return;
  const hasFile = async (source: ProjectPart) =>
    (await db.memoryFile.count({ where: { source, sourceRef: project.id } })) > 0;

  if (parts.includes("checkin")) {
    const rows = await db.spaceProjectCheckIn.findMany({
      where: { projectId: project.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 500,
      select: {
        createdAt: true,
        status: true,
        note: true,
        author: { select: { name: true } },
        targets: { orderBy: { sortOrder: "asc" }, select: { targetName: true, unit: true, valueBefore: true, valueAfter: true } },
      },
    });
    if (rows.length > 0 || (await hasFile("checkin"))) {
      const entries = rows.map((r) => ({
        createdAt: r.createdAt,
        authorName: userName(r.author),
        status: r.status,
        note: r.note,
        targets: r.targets.map((t) => ({ name: t.targetName, unit: t.unit, before: t.valueBefore, after: t.valueAfter })),
      }));
      await writeAutoFile({
        folderId,
        name: IMPORT_FILE_NAME.checkin,
        ...importKey("checkin", project.id),
        contentMd: formatCheckInFile(project.name, entries),
        summary: checkInSummary(entries),
      });
    }
  }

  if (parts.includes("learning")) {
    const notes = await db.spaceProjectNote.findMany({
      where: { projectId: project.id, kind: "LEARNING" },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { title: true, body: true, createdAt: true, author: { select: { name: true } } },
    });
    if (notes.length > 0 || (await hasFile("learning"))) {
      const entries = notes.map((n) => ({ title: n.title, body: n.body, createdAt: n.createdAt, authorName: userName(n.author) }));
      await writeAutoFile({
        folderId,
        name: IMPORT_FILE_NAME.learning,
        ...importKey("learning", project.id),
        contentMd: formatLearningFile(project.name, entries),
        summary: learningSummary(entries),
      });
    }
  }

  if (parts.includes("plan")) {
    const plan = await db.spaceProjectPlanFile.findUnique({
      where: { projectId: project.id },
      select: { fileName: true, fileUrl: true, sourceUrl: true, uploadedAt: true, sheets: true, uploadedBy: { select: { name: true } } },
    });
    if (plan || (await hasFile("plan"))) {
      const entry = plan
        ? {
            fileName: plan.fileName,
            fileUrl: plan.fileUrl,
            sourceUrl: plan.sourceUrl,
            uploadedAt: plan.uploadedAt,
            uploaderName: plan.uploadedBy?.name ?? null,
            sheets: planSheets(plan.sheets),
          }
        : null;
      await writeAutoFile({
        folderId,
        name: IMPORT_FILE_NAME.plan,
        ...importKey("plan", project.id),
        contentMd: formatPlanFile(project.name, entry),
        summary: planSummary(entry),
      });
    }
  }
}

function planSheets(raw: unknown): { name: string; rows: number; cols: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s) => {
    if (!s || typeof s !== "object") return [];
    const { name, rows, cols } = s as Record<string, unknown>;
    return typeof name === "string" ? [{ name, rows: Number(rows) || 0, cols: Number(cols) || 0 }] : [];
  });
}

// ---------- Việc → dự án / sản phẩm ----------

const LINK = { productId: true, projectGroup: { select: { projectId: true } } } as const;
/** Việc + 3 tầng cha (Subtask-Task → User Story → Epic). */
export const ITEM_CHAIN_SELECT = {
  ...LINK,
  parent: { select: { ...LINK, parent: { select: { ...LINK, parent: { select: LINK } } } } },
} as const;

interface ChainNode {
  productId: string | null;
  projectGroup: { projectId: string } | null;
  parent?: ChainNode | null;
}

/** Dự án = dự án đầu tiên gặp khi đi lên cha (việc → Epic → dự án); sản phẩm = sản phẩm đầu tiên gặp. */
export function chainLinks(row: ChainNode): { projectId: string | null; productId: string | null } {
  let projectId: string | null = null;
  let productId: string | null = null;
  let cur: ChainNode | null | undefined = row;
  for (let depth = 0; cur && depth < 4; depth++) {
    projectId ??= cur.projectGroup?.projectId ?? null;
    productId ??= cur.productId;
    cur = cur.parent;
  }
  return { projectId, productId };
}
