// Bộ nhớ công ty (spec docs/superpowers/specs/2026-11-18-corp-memory-design.md) — phần THUẦN (có test model.test.ts), client lẫn server
// dùng chung: hằng số, thư mục tự tạo (gốc / sản phẩm / dự án), dựng cây, đường dẫn, tên file / thư mục, tóm tắt tự lấy, nguồn file.
//
// Sửa tay vs nạp tự động (cách đã chọn): file tự nạp (Họp / Check-in / Bài học / File plan) được DỰNG LẠI toàn bộ từ dữ liệu gốc mỗi lần
// nạp → CHỈ ĐỌC trên giao diện (không sửa / đổi tên); muốn ghi thêm thì tạo file riêng cùng thư mục. File agent ghi (source "agent")
// thì người sửa tay được: agent chỉ thay đúng mục của việc đó (src/lib/corp-memory/notes.ts), phần người sửa giữ nguyên.

export const MEMORY_ROOT_ID = "memory-root";
export const MEMORY_ROOT_NAME = "Công ty";
/** Thư mục chứa dự án chưa gắn sản phẩm. */
export const NO_PRODUCT_FOLDER_ID = "memory-no-product";
export const NO_PRODUCT_FOLDER_NAME = "Dự án chưa gắn sản phẩm";
/**
 * CŨ (trước 2026-11-18 tối): ghi chú agent của việc không dự án / sản phẩm + biên bản họp không dự án nằm thẳng dưới công ty → ai cũng
 * thấy (lộ dữ liệu space riêng). Không ghi vào nữa; còn file cũ (dev) thì 2 thư mục này CHỈ ADMIN hệ thống thấy (visibility.ts).
 */
export const NO_PROJECT_FOLDER_ID = "memory-no-project";
export const CORP_MEETINGS_FOLDER_ID = "memory-corp-meetings";
/**
 * "Theo space": mỗi space 1 thư mục con "<KEY> <tên space>" (tạo khi cần) — ghi chú agent của việc không thuộc dự án + biên bản họp
 * không gắn dự án của space đó. Chỉ người / bot đọc được space mới thấy (visibility.ts).
 */
export const BY_SPACE_FOLDER_ID = "memory-by-space";
export const BY_SPACE_FOLDER_NAME = "Theo space";
const SPACE_FOLDER_PREFIX = "msp-";
/** Mục cũ của file agent ghi (vẫn đọc được, API agent không nạp mặc định). */
export const ARCHIVE_FOLDER_NAME = "Lưu trữ";

/** Thư mục cố định do hệ thống tạo — không đổi tên / xoá. */
export const FIXED_FOLDER_IDS: ReadonlySet<string> = new Set([MEMORY_ROOT_ID, NO_PRODUCT_FOLDER_ID, NO_PROJECT_FOLDER_ID, CORP_MEETINGS_FOLDER_ID, BY_SPACE_FOLDER_ID]);

/** Id thư mục của 1 space (dưới "Theo space") — cố định theo spaceId (2 lượt cùng tạo không trùng). ≤ 30 ký tự. */
export const spaceFolderId = (spaceId: string): string => `${SPACE_FOLDER_PREFIX}${spaceId}`.slice(0, 30);
/** Id do code đặt (tiền tố có "-") — id cuid2 của thư mục người tạo không bao giờ trùng dạng này. */
export const isSpaceFolderId = (id: string): boolean => id.startsWith(SPACE_FOLDER_PREFIX);

/**
 * "<Sản phẩm>/Theo space/<KEY> <tên space>" (owner 2026-11-21): ghi chú agent của việc KHÔNG thuộc dự án mà có sản phẩm — xếp dưới sản
 * phẩm để tra theo sản phẩm, nhưng chỉ người / bot đọc được space của việc thấy (như thư mục space — visibility.ts). KHÔNG ghi vào thư mục
 * sản phẩm trần (ai đăng nhập cũng thấy). Thư mục "Theo space" của sản phẩm (id `mpb-<productId>`) ai cũng thấy — chỉ chứa thư mục con.
 */
const PRODUCT_BY_SPACE_PREFIX = "mpb-";
const PRODUCT_SPACE_PREFIX = "mpsf-";
export const productBySpaceFolderId = (productId: string): string => `${PRODUCT_BY_SPACE_PREFIX}${productId}`.slice(0, 30);
export const isProductBySpaceFolderId = (id: string): boolean => id.startsWith(PRODUCT_BY_SPACE_PREFIX);

/** FNV-1a 32 bit (hạt `seed`) → 8 ký tự hex. Không dùng node:crypto (file này chạy cả ở trình duyệt). */
function fnv8(text: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Id thư mục space dưới 1 sản phẩm — cố định theo (sản phẩm, space), 29 ký tự (2 id cuid2 không vừa 30 ký tự → băm 96 bit). */
export const productSpaceFolderId = (productId: string, spaceId: string): string => {
  const key = `${productId}:${spaceId}`;
  return `${PRODUCT_SPACE_PREFIX}${fnv8(key, 0x811c9dc5)}${fnv8(key, 0x01234567)}${fnv8(key, 0x9e3779b9)}`;
};
export const isProductSpaceFolderId = (id: string): boolean => id.startsWith(PRODUCT_SPACE_PREFIX);

/** Thư mục chỉ thành viên 1 space thấy: thư mục space ("Theo space/…") hoặc thư mục space dưới sản phẩm. */
export const isSpaceScopedFolderId = (id: string): boolean => isSpaceFolderId(id) || isProductSpaceFolderId(id);

export function spaceFolderName(space: { key: string; name: string }): string {
  return normalizeFolderName(`${space.key} ${space.name}`) ?? space.key;
}

export const MEMORY_LIMITS = {
  folderName: 160,
  fileName: 200,
  content: 200_000,
  summary: 300,
  note: 300,
  /** File .md tải lên tối đa (byte). */
  uploadBytes: 1024 * 1024,
  searchResults: 50,
} as const;

export const FOLDER_KINDS = ["corp", "product", "project", "custom"] as const;
export type FolderKind = (typeof FOLDER_KINDS)[number];

export const MEMORY_SOURCES = ["manual", "upload", "agent", "meeting", "checkin", "learning", "plan", "situation"] as const;
export type MemorySource = (typeof MEMORY_SOURCES)[number];
/** Nguồn tự nạp — nội dung dựng lại từ dữ liệu gốc → chỉ đọc. "situation" = "Tình hình hiện tại.md" (src/lib/corp-memory/situation.ts). */
export const AUTO_SOURCES: readonly MemorySource[] = ["meeting", "checkin", "learning", "plan", "situation"];

export const SOURCE_LABEL: Readonly<Record<MemorySource, string>> = {
  manual: "Viết tay",
  upload: "Tải lên",
  agent: "Agent ghi",
  meeting: "Họp",
  checkin: "Check-in",
  learning: "Bài học",
  plan: "File plan",
  situation: "Tình hình (máy dựng)",
};

export function isMemorySource(value: unknown): value is MemorySource {
  return typeof value === "string" && (MEMORY_SOURCES as readonly string[]).includes(value);
}

export function sourceLabel(source: string): string {
  return isMemorySource(source) ? SOURCE_LABEL[source] : source;
}

/** File tự nạp: không sửa / đổi tên trên giao diện (lần nạp sau dựng lại từ nguồn). */
export function isReadOnlySource(source: string): boolean {
  return (AUTO_SOURCES as readonly string[]).includes(source);
}

// ---------- Thư mục ----------

export interface MemoryFolderRow {
  id: string;
  parentId: string | null;
  name: string;
  kind: string;
  productId: string | null;
  projectId: string | null;
  sortOrder: number;
}

export interface FolderSeed {
  id: string;
  parentId: string | null;
  name: string;
  kind: FolderKind;
  productId: string | null;
  projectId: string | null;
}

export interface FolderUpdate {
  id: string;
  name: string;
  parentId: string;
}

export interface ProductRef {
  id: string;
  name: string;
}

export interface ProjectRef {
  id: string;
  name: string;
  productId: string | null;
}

/** Id thư mục tự tạo (≤ 30 ký tự: id cuid2 24 ký tự + tiền tố). Tìm lại theo productId / projectId, id chỉ dùng lúc tạo. */
export const productFolderId = (productId: string): string => `mpd-${productId}`.slice(0, 30);
export const projectFolderId = (projectId: string): string => `mpj-${projectId}`.slice(0, 30);

const cleanEntityName = (name: string): string => normalizeFolderName(name) ?? "(không tên)";

/**
 * Thư mục cần tạo / sửa để cây khớp sản phẩm + dự án hiện có: gốc "Công ty"; mỗi sản phẩm 1 thư mục dưới gốc; mỗi dự án 1 thư mục dưới
 * thư mục sản phẩm của nó (chưa gắn sản phẩm → "Dự án chưa gắn sản phẩm"). Tên thư mục theo tên mới; dự án đổi sản phẩm → chuyển cha.
 * Không xoá gì (sản phẩm / dự án bị xoá → thư mục ở lại, thành thư mục thường).
 */
export function planAutoFolders(
  folders: readonly MemoryFolderRow[],
  products: readonly ProductRef[],
  projects: readonly ProjectRef[],
): { create: FolderSeed[]; update: FolderUpdate[] } {
  const ids = new Set(folders.map((f) => f.id));
  const byProduct = new Map(folders.filter((f) => f.productId).map((f) => [f.productId as string, f]));
  const byProject = new Map(folders.filter((f) => f.projectId).map((f) => [f.projectId as string, f]));
  const create: FolderSeed[] = [];
  const update: FolderUpdate[] = [];
  const seed = (s: Omit<FolderSeed, "productId" | "projectId"> & Partial<FolderSeed>) =>
    create.push({ productId: null, projectId: null, ...s });

  if (!ids.has(MEMORY_ROOT_ID)) seed({ id: MEMORY_ROOT_ID, parentId: null, name: MEMORY_ROOT_NAME, kind: "corp" });

  const productIds = new Set(products.map((p) => p.id));
  const productFolder = new Map<string, string>();
  for (const product of products) {
    const name = cleanEntityName(product.name);
    const found = byProduct.get(product.id);
    if (!found) {
      const id = productFolderId(product.id);
      seed({ id, parentId: MEMORY_ROOT_ID, name, kind: "product", productId: product.id });
      productFolder.set(product.id, id);
      continue;
    }
    productFolder.set(product.id, found.id);
    if (found.name !== name || found.parentId !== MEMORY_ROOT_ID) update.push({ id: found.id, name, parentId: MEMORY_ROOT_ID });
  }

  let needsNoProduct = false;
  for (const project of projects) {
    const name = cleanEntityName(project.name);
    const parentId = project.productId && productIds.has(project.productId) ? (productFolder.get(project.productId) as string) : NO_PRODUCT_FOLDER_ID;
    if (parentId === NO_PRODUCT_FOLDER_ID) needsNoProduct = true;
    const found = byProject.get(project.id);
    if (!found) {
      seed({ id: projectFolderId(project.id), parentId, name, kind: "project", projectId: project.id });
      continue;
    }
    if (found.name !== name || found.parentId !== parentId) update.push({ id: found.id, name, parentId });
  }
  if (needsNoProduct && !ids.has(NO_PRODUCT_FOLDER_ID)) {
    // Thư mục cha phải có trước con khi ghi tuần tự → đặt ngay sau gốc.
    const at = create.findIndex((f) => f.id !== MEMORY_ROOT_ID);
    const fixed: FolderSeed = { id: NO_PRODUCT_FOLDER_ID, parentId: MEMORY_ROOT_ID, name: NO_PRODUCT_FOLDER_NAME, kind: "custom", productId: null, projectId: null };
    if (at === -1) create.push(fixed);
    else create.splice(at, 0, fixed);
  }
  return { create, update };
}

/** Thư mục sản phẩm / dự án còn gắn → không đổi tên (tên theo sản phẩm / dự án). Gốc + thư mục cố định cũng vậy. */
export function canRenameFolder(f: Pick<MemoryFolderRow, "id" | "kind" | "productId" | "projectId">): boolean {
  if (FIXED_FOLDER_IDS.has(f.id) || isSpaceScopedFolderId(f.id) || isProductBySpaceFolderId(f.id) || f.kind === "corp") return false;
  if (f.kind === "product") return f.productId === null;
  if (f.kind === "project") return f.projectId === null;
  return true;
}

export function canDeleteFolder(f: Pick<MemoryFolderRow, "id" | "kind" | "productId" | "projectId">): boolean {
  return canRenameFolder(f);
}

export interface MemoryTreeNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: string;
  productId: string | null;
  projectId: string | null;
  depth: number;
  /** File nằm thẳng trong thư mục. */
  fileCount: number;
  /** File cả cây con. */
  totalCount: number;
  canRename: boolean;
  canDelete: boolean;
  /** Thư mục dự án → nút "Đồng bộ lại". */
  canSync: boolean;
  children: MemoryTreeNode[];
}

/** Thứ tự anh em: thư mục tự tạo (theo sortOrder, tên) → sản phẩm / dự án (theo tên) → thư mục hệ thống ("Dự án chưa gắn sản phẩm", "Theo space"…). */
function siblingRank(f: MemoryFolderRow): number {
  if (f.id !== MEMORY_ROOT_ID && FIXED_FOLDER_IDS.has(f.id)) return 2;
  return f.kind === "product" || f.kind === "project" ? 1 : 0;
}

function compareSiblings(a: MemoryFolderRow, b: MemoryFolderRow): number {
  return siblingRank(a) - siblingRank(b) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi", { numeric: true });
}

/**
 * Cây thư mục (gốc = thư mục không cha). `hiddenFolderIds` (visibility.ts hiddenMemoryFolderIds): thư mục người xem không được thấy →
 * bỏ cả cây con (không đếm file). Thư mục trỏ tới cha không tồn tại bị bỏ.
 */
export function buildMemoryTree(
  folders: readonly MemoryFolderRow[],
  fileCounts: ReadonlyMap<string, number>,
  opts: { hiddenFolderIds?: ReadonlySet<string> } = {},
): MemoryTreeNode[] {
  const hidden = opts.hiddenFolderIds ?? new Set<string>();
  const children = new Map<string | null, MemoryFolderRow[]>();
  for (const f of folders) {
    if (hidden.has(f.id)) continue;
    const list = children.get(f.parentId) ?? [];
    children.set(f.parentId, [...list, f]);
  }
  const seen = new Set<string>();
  const build = (f: MemoryFolderRow, depth: number): MemoryTreeNode => {
    seen.add(f.id);
    const kids = [...(children.get(f.id) ?? [])].filter((c) => !seen.has(c.id)).sort(compareSiblings).map((c) => build(c, depth + 1));
    const fileCount = fileCounts.get(f.id) ?? 0;
    return {
      id: f.id,
      parentId: f.parentId,
      name: f.name,
      kind: f.kind,
      productId: f.productId,
      projectId: f.projectId,
      depth,
      fileCount,
      totalCount: fileCount + kids.reduce((sum, k) => sum + k.totalCount, 0),
      canRename: canRenameFolder(f),
      canDelete: canDeleteFolder(f),
      canSync: f.kind === "project" && f.projectId !== null,
      children: kids,
    };
  };
  return [...(children.get(null) ?? [])].sort(compareSiblings).map((f) => build(f, 0));
}

/** Cây → danh sách theo thứ tự hiển thị (cho ô chọn thư mục trên điện thoại, tìm theo id). */
export function flattenTree(nodes: readonly MemoryTreeNode[]): MemoryTreeNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}

/** Tên các thư mục từ gốc tới `folderId`. */
export function folderPathNames(byId: ReadonlyMap<string, Pick<MemoryFolderRow, "parentId" | "name">>, folderId: string): string[] {
  const names: string[] = [];
  const visited = new Set<string>();
  let cur: string | null = folderId;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const f = byId.get(cur);
    if (!f) break;
    names.unshift(f.name);
    cur = f.parentId;
  }
  return names;
}

export function memoryFilePath(folderNames: readonly string[], fileName: string): string {
  return [...folderNames, fileName].join("/");
}

// ---------- Tên ----------

const CONTROL = /[\u0000-\u001f\u007f]/g;

function cleanName(raw: string, max: number): string {
  return raw.replace(CONTROL, " ").replace(/[/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export function normalizeFolderName(raw: string): string | null {
  const name = cleanName(raw, MEMORY_LIMITS.folderName);
  return name ? name : null;
}

/** Tên file: bỏ / \ và ký tự điều khiển, gộp khoảng trắng, thêm ".md" nếu thiếu. Rỗng (hoặc chỉ ".md") → null. */
export function normalizeFileName(raw: string): string | null {
  const base = cleanName(raw, MEMORY_LIMITS.fileName);
  const hasExt = /\.md$/i.test(base);
  const stem = hasExt ? base.slice(0, -3).trim() : base;
  if (!stem) return null;
  const ext = hasExt ? base.slice(-3) : ".md";
  return `${stem.slice(0, MEMORY_LIMITS.fileName - ext.length).trim()}${ext}`;
}

// ---------- Tóm tắt ----------

const SUMMARY_AUTO_MAX = 200;

/** Bỏ ký hiệu markdown trong 1 dòng: link → chữ, **, *, _, `, dấu đầu dòng, >. */
export function plainMarkdownLine(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/[*_`~]/g, "")
    .trim();
}

export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Tóm tắt 1–2 dòng: đoạn đầu không phải tiêu đề (bỏ khối code, bảng, đường kẻ); không có → tiêu đề đầu. ≤ 200 ký tự. */
export function autoSummary(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  let heading = "";
  const para: string[] = [];
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      if (para.length > 0) break;
      continue;
    }
    if (inFence) continue;
    const t = line.trim();
    if (!t) {
      if (para.length > 0) break;
      continue;
    }
    if (/^#{1,6}\s/.test(t)) {
      if (para.length > 0) break;
      if (!heading) heading = plainMarkdownLine(t);
      continue;
    }
    if (/^\|/.test(t) || /^([-*_]\s*){3,}$/.test(t)) continue;
    const plain = plainMarkdownLine(t);
    if (plain) para.push(plain);
  }
  const text = (para.length > 0 ? para.join(" ") : heading).replace(/\s+/g, " ").trim();
  return truncateText(text, SUMMARY_AUTO_MAX);
}

/** Đoạn ~140 ký tự quanh chữ khớp đầu tiên (không phân biệt hoa thường); không khớp → null. */
export function searchSnippet(content: string, query: string, radius = 60): string | null {
  const q = query.trim().toLocaleLowerCase("vi");
  if (!q) return null;
  const at = content.toLocaleLowerCase("vi").indexOf(q);
  if (at === -1) return null;
  const from = Math.max(0, at - radius);
  const to = Math.min(content.length, at + q.length + radius);
  const body = content.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${body}${to < content.length ? "…" : ""}`;
}
