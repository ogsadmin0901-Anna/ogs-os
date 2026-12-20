// Thuần (không DB, không mạng) — validate tham số + quyết định quyền đọc repo GitHub qua Ogs OS. Có test: model.test.ts.
// Server / client GitHub: client.ts. Công cụ MCP: lib/mcp/tools.ts (list_repos / get_tree / read_file / search_code).

/** owner/repo — chữ, số, . _ - (GitHub cho phép). Không cho path lạ vào URL. */
const REPO_FULL_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;
/** Nhánh / tag / commit SHA — không khoảng trắng, không ký tự điều khiển, không `..`. */
const REF = /^[A-Za-z0-9._/-]{1,200}$/;

export const GITHUB_FILE_MAX_BYTES = 200_000;
export const GITHUB_TREE_MAX_ENTRIES = 1_000;
export const GITHUB_SEARCH_MAX_RESULTS = 20;
export const GITHUB_SEARCH_QUERY_MAX = 200;

/** Repo có chủ đúng `owner` (so không phân biệt hoa thường). Dùng khi GITHUB_ORG là tài khoản cá nhân: /user/repos trả cả repo
 * của chủ khác mà token được mời vào, phải lọc lại. */
export function reposOwnedBy<T extends { owner: { login: string } }>(list: readonly T[], owner: string): T[] {
  const want = owner.toLowerCase();
  return list.filter((r) => r.owner.login.toLowerCase() === want);
}

export function assertRepoFullName(raw: string): string {
  const v = raw.trim();
  if (!REPO_FULL_NAME.test(v)) throw new Error(`Repo "${raw}" phải dạng owner/repo (vd org/ogs-os)`);
  return v;
}

export function assertRef(raw: string): string {
  const v = raw.trim();
  if (!REF.test(v) || v.includes("..") || v.startsWith("/") || v.endsWith("/")) throw new Error(`Nhánh / phiên bản "${raw}" không hợp lệ`);
  return v;
}

/** Đường dẫn file trong repo: tương đối, không `..`, không `//`, không ký tự điều khiển. Rỗng = gốc repo. */
export function normalizeRepoPath(raw: string): string {
  const v = raw.trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (v === "") return "";
  if (v.startsWith("/") || v.includes("\\") || /[\u0000-\u001f]/.test(v)) throw new Error(`Đường dẫn "${raw}" không hợp lệ`);
  const parts = v.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) throw new Error(`Đường dẫn "${raw}" không hợp lệ`);
  return parts.join("/");
}

/** Chuỗi tìm code: bỏ qualifier repo:/org: người gọi tự thêm (repo cố định theo tham số) để không vượt phạm vi. */
export function normalizeSearchQuery(raw: string): string {
  const v = raw.trim();
  if (v.length < 2 || v.length > GITHUB_SEARCH_QUERY_MAX) throw new Error(`Chữ cần tìm phải từ 2 đến ${GITHUB_SEARCH_QUERY_MAX} ký tự`);
  if (/\b(repo|org|user|in):/i.test(v)) throw new Error('Không dùng "repo:", "org:", "user:", "in:" trong chữ tìm — chọn repo ở tham số riêng');
  return v;
}

/** Quyền đọc 1 repo qua 1 dòng nối space: space phải đọc được; nếu có security level thì phải là thành viên level đó. */
export function decideRepoRead(link: { securityLevelId: string | null } | null, spaceReadable: boolean, levelMember: boolean): boolean {
  if (!link || !spaceReadable) return false;
  return link.securityLevelId === null || levelMember;
}

/**
 * Quyền đọc 1 repo: mở cho mọi người (repo đang bật trong agent_repo) HOẶC qua được ít nhất 1 dòng nối space.
 * Repo mở cho mọi người thì dòng nối có security level không giới hạn thêm được.
 */
export function decideRepoAccess(openToAll: boolean, links: { securityLevelId: string | null; spaceReadable: boolean; levelMember: boolean }[]): boolean {
  return openToAll || links.some((l) => decideRepoRead(l, l.spaceReadable, l.levelMember));
}

export interface TreeItem {
  path: string;
  type: "file" | "dir";
  size: number | null;
}

/** Lọc cây phẳng của GitHub: chỉ mục dưới `prefix`; recursive = false → chỉ con trực tiếp (1 cấp). Thư mục trước, rồi theo tên. */
export function treeUnder(items: TreeItem[], prefix: string, recursive: boolean): TreeItem[] {
  const base = prefix === "" ? "" : `${prefix}/`;
  return items
    .filter((e) => e.path.startsWith(base) && e.path !== prefix)
    .filter((e) => recursive || !e.path.slice(base.length).includes("/"))
    .sort((a, b) => (a.type === b.type ? a.path.localeCompare(b.path) : a.type === "dir" ? -1 : 1));
}

/** Base64 từ GitHub contents API → UTF-8. Không phải file text (nhị phân) → null. */
export function decodeTextContent(base64: string): string | null {
  const buf = Buffer.from(base64.replace(/\n/g, ""), "base64");
  if (buf.includes(0)) return null;
  return buf.toString("utf8");
}
