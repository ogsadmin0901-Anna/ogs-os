// Bộ nhớ công ty — chọn file cho agent đọc (GET /api/agent/v1/memory/corp?task=). THUẦN, có test select.test.ts.
// 4 tầng của việc: dự án chứa việc (cả cây con) → space của việc ("Theo space/<KEY> <tên>", cả cây con) → sản phẩm (thư mục + thư mục
// con tự tạo, không gồm dự án khác) → công ty (chỉ file thẳng trong gốc). Thư mục bot không được thấy (visibility.ts) bỏ cả cây con.
// Ngân sách ~60 000 ký tự: dự án → space → sản phẩm → công ty (việc KHÔNG thuộc dự án: sản phẩm → space → công ty — levelOrder, owner
// 2026-11-21: sản phẩm là tầng gần nhất — ghi chú agent của việc nằm ở "<Sản phẩm>/Theo space/<space>", chỉ ai đọc được space thấy), trong tầng file mới sửa trước; file đang dở bị cắt có đánh dấu, file sau
// bỏ (liệt kê ở omitted). Thư mục "Lưu trữ" không nạp, chỉ có trong mục lục.

import { ARCHIVE_FOLDER_NAME, MEMORY_ROOT_ID, type MemoryFolderRow } from "@/lib/corp-memory/model";

export const AGENT_MEMORY_BUDGET = 60_000;
/** Còn ít hơn chừng này ký tự thì không cắt thêm mẩu file. */
export const MIN_PARTIAL_CHARS = 1_000;
export const TRUNCATED_MARK = "\n\n…(đã cắt bớt — bản đầy đủ ở Bộ nhớ công ty trên OS)";

export const MEMORY_LEVELS = ["project", "space", "product", "corp"] as const;
export type MemoryLevel = (typeof MEMORY_LEVELS)[number];

/**
 * Thứ tự ưu tiên tầng: việc thuộc dự án → dự án → space → sản phẩm → công ty; việc không thuộc dự án → sản phẩm (tầng gần nhất — chỗ ghi
 * chú của việc, visibility.ts routeNoteTarget) → space → công ty.
 */
export function levelOrder(hasProject: boolean): readonly MemoryLevel[] {
  return hasProject ? MEMORY_LEVELS : ["product", "space", "project", "corp"];
}

export interface LevelTargets {
  projectFolderId: string | null;
  spaceFolderId: string | null;
  productFolderId: string | null;
}

/** Thư mục từng tầng của việc. `hidden` = thư mục người gọi không được thấy (visibility.ts) — bỏ cả cây con, kể cả khi là đích. */
export function collectLevelFolders(
  folders: readonly MemoryFolderRow[],
  target: LevelTargets,
  hidden: ReadonlySet<string> = new Set(),
): { levels: Record<MemoryLevel, string[]>; archivedFolderIds: string[] } {
  const children = new Map<string, MemoryFolderRow[]>();
  for (const f of folders) {
    if (!f.parentId) continue;
    children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  }
  const subtree = (id: string | null, skip: (f: MemoryFolderRow) => boolean): string[] => {
    if (!id || hidden.has(id)) return [];
    const out: string[] = [];
    const stack = [id];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const cur = stack.pop() as string;
      if (seen.has(cur)) continue;
      seen.add(cur);
      out.push(cur);
      for (const c of children.get(cur) ?? []) if (!skip(c) && !hidden.has(c.id)) stack.push(c.id);
    }
    return out;
  };
  const project = subtree(target.projectFolderId, () => false);
  const space = subtree(target.spaceFolderId, () => false);
  const product = subtree(target.productFolderId, (f) => f.kind === "project" || f.kind === "product");
  const corp = [MEMORY_ROOT_ID];
  const roots = new Set([target.projectFolderId, target.spaceFolderId, target.productFolderId].filter((id): id is string => !!id));

  const byId = new Map(folders.map((f) => [f.id, f]));
  const archived = [...project, ...space, ...product].filter((id) => {
    // Thư mục "Lưu trữ" và mọi thư mục bên dưới nó.
    let cur = byId.get(id);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      if (cur.kind === "custom" && cur.name === ARCHIVE_FOLDER_NAME) return true;
      if (roots.has(cur.id)) return false;
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return false;
  });
  return { levels: { project, space, product, corp }, archivedFolderIds: archived };
}

export interface CandidateFile {
  path: string;
  name: string;
  summary: string;
  contentMd: string;
  updatedAt: Date;
  level: MemoryLevel;
  archived: boolean;
}

export interface AgentMemoryFile {
  path: string;
  name: string;
  summary: string;
  contentMd: string;
  updatedAt: string;
  level: MemoryLevel;
  truncated: boolean;
}

export interface AgentMemoryIndexEntry {
  path: string;
  summary: string;
  updatedAt: string;
  level: MemoryLevel;
  archived: boolean;
}

const byPriority =
  (order: readonly MemoryLevel[]) =>
  (a: CandidateFile, b: CandidateFile): number =>
    order.indexOf(a.level) - order.indexOf(b.level) || b.updatedAt.getTime() - a.updatedAt.getTime() || a.path.localeCompare(b.path);

export function selectAgentFiles(
  candidates: readonly CandidateFile[],
  budget: number = AGENT_MEMORY_BUDGET,
  minPartial: number = MIN_PARTIAL_CHARS,
  order: readonly MemoryLevel[] = MEMORY_LEVELS,
): { files: AgentMemoryFile[]; truncated: boolean; omitted: string[] } {
  let remaining = budget;
  const files: AgentMemoryFile[] = [];
  const omitted: string[] = [];
  for (const c of [...candidates].filter((x) => !x.archived).sort(byPriority(order))) {
    const base = { path: c.path, name: c.name, summary: c.summary, updatedAt: c.updatedAt.toISOString(), level: c.level };
    if (c.contentMd.length <= remaining) {
      files.push({ ...base, contentMd: c.contentMd, truncated: false });
      remaining -= c.contentMd.length;
    } else if (remaining >= minPartial && remaining > TRUNCATED_MARK.length) {
      files.push({ ...base, contentMd: `${c.contentMd.slice(0, remaining - TRUNCATED_MARK.length).trimEnd()}${TRUNCATED_MARK}`, truncated: true });
      remaining = 0;
    } else {
      omitted.push(c.path);
    }
  }
  return { files, truncated: omitted.length > 0 || files.some((f) => f.truncated), omitted };
}

/** Mục lục: mọi file 3 tầng (kể cả Lưu trữ) — runner nạp mục lục + vài file khớp nhất, phần còn lại agent tự mở khi cần. */
export function buildMemoryIndex(candidates: readonly CandidateFile[], order: readonly MemoryLevel[] = MEMORY_LEVELS): AgentMemoryIndexEntry[] {
  return [...candidates].sort(byPriority(order)).map((c) => ({
    path: c.path,
    summary: c.summary,
    updatedAt: c.updatedAt.toISOString(),
    level: c.level,
    archived: c.archived,
  }));
}
