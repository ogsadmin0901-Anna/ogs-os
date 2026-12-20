import "server-only";
import {
  GITHUB_FILE_MAX_BYTES,
  GITHUB_SEARCH_MAX_RESULTS,
  GITHUB_TREE_MAX_ENTRIES,
  decodeTextContent,
  reposOwnedBy,
  treeUnder,
  type TreeItem,
} from "@/lib/github/model";

// Client GitHub CHỈ ĐỌC, dùng token server (env GITHUB_READ_TOKEN — fine-grained, quyền Contents: read + Metadata: read
// trên chủ repo GITHUB_ORG — org hoặc tài khoản cá nhân, mặc định ogsadmin0901-Anna). Người dùng Ogs OS không có token riêng: quyền
// xem do lib/github/access.ts quyết. Không ghi, không tạo nhánh, không đọc ngoài GITHUB_ORG.

const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;

export class GithubApiError extends Error {}

function token(): string {
  const t = process.env.GITHUB_READ_TOKEN?.trim();
  if (!t) throw new GithubApiError("Chưa cấu hình kết nối GitHub trên máy chủ (GITHUB_READ_TOKEN)");
  return t;
}

export function githubOrg(): string {
  return (process.env.GITHUB_ORG?.trim() || "ogsadmin0901-Anna");
}

/** Repo phải thuộc đúng org — chặn token dùng cho repo ngoài org dù DB có dòng. */
export function assertInOrg(fullName: string): void {
  if (!fullName.toLowerCase().startsWith(`${githubOrg().toLowerCase()}/`)) throw new GithubApiError("Repo không thuộc org được phép");
}

async function gh(path: string, init: { accept?: string } = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      headers: {
        Authorization: `Bearer ${token()}`,
        Accept: init.accept ?? "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "arena-os",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error("[github] không gọi được GitHub", err);
    throw new GithubApiError("Không kết nối được GitHub, thử lại sau");
  }
  if (res.status === 404) throw new GithubApiError("Không tìm thấy trên GitHub (sai repo, nhánh hoặc đường dẫn)");
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) {
    throw new GithubApiError("GitHub đang giới hạn lượt gọi, thử lại sau vài phút");
  }
  if (res.status === 401 || res.status === 403) {
    console.error("[github] token bị từ chối", res.status);
    throw new GithubApiError("GitHub từ chối kết nối trên máy chủ — báo admin kiểm tra GITHUB_READ_TOKEN");
  }
  if (!res.ok) {
    console.error("[github] lỗi", res.status);
    throw new GithubApiError("GitHub trả lỗi, thử lại sau");
  }
  return res.json();
}

const seg = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/**
 * Cây file của repo tại 1 nhánh / tag / commit (bỏ trống = nhánh mặc định). Ref đi qua query `?sha=` của /commits nên nhánh có
 * dấu "/" (feature/x) vẫn đúng; sau đó đọc cây theo SHA. recursive = false → chỉ 1 cấp dưới `prefix`. Tối đa GITHUB_TREE_MAX_ENTRIES.
 */
export async function getTree(
  fullName: string,
  ref: string | undefined,
  prefix: string,
  recursive: boolean,
): Promise<{ commit: string; entries: TreeItem[]; truncated: boolean }> {
  assertInOrg(fullName);
  const commits = (await gh(`/repos/${fullName}/commits?per_page=1${ref ? `&sha=${encodeURIComponent(ref)}` : ""}`)) as {
    sha: string;
    commit: { tree: { sha: string } };
  }[];
  if (!commits[0]) throw new GithubApiError("Repo chưa có commit nào");
  const data = (await gh(`/repos/${fullName}/git/trees/${commits[0].commit.tree.sha}?recursive=1`)) as {
    tree?: { path: string; type: string; size?: number }[];
    truncated?: boolean;
  };
  const items: TreeItem[] = (data.tree ?? [])
    .filter((e) => e.type === "blob" || e.type === "tree")
    .map((e) => ({ path: e.path, type: e.type === "tree" ? "dir" : "file", size: e.size ?? null }));
  const under = treeUnder(items, prefix, recursive);
  return {
    commit: commits[0].sha.slice(0, 7),
    entries: under.slice(0, GITHUB_TREE_MAX_ENTRIES),
    truncated: Boolean(data.truncated) || under.length > GITHUB_TREE_MAX_ENTRIES,
  };
}

export interface OrgRepo {
  fullName: string;
  description: string | null;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
}

const ORG_REPOS_MAX = 300;

interface GhRepo {
  full_name: string;
  description: string | null;
  private: boolean;
  archived: boolean;
  default_branch: string;
  owner: { login: string };
}

const toOrgRepo = (r: GhRepo): OrgRepo => ({
  fullName: r.full_name,
  description: r.description ? r.description.slice(0, 300) : null,
  private: r.private,
  archived: r.archived,
  defaultBranch: r.default_branch,
});

/**
 * Danh sách repo của GITHUB_ORG (tên, mô tả, private / archived). Tối đa ORG_REPOS_MAX repo, sắp theo tên.
 * GITHUB_ORG là org → /orgs/{org}/repos. Là tài khoản cá nhân → /user/repos (thấy cả repo private mà token được quyền:
 * token của chính chủ hoặc của người được mời), lọc đúng chủ.
 */
export async function listOrgRepos(): Promise<{ repos: OrgRepo[]; truncated: boolean }> {
  const org = githubOrg();
  const account = (await gh(`/users/${encodeURIComponent(org)}`)) as { type?: string };
  const isOrg = account.type === "Organization";
  const repos: OrgRepo[] = [];
  for (let page = 1; repos.length < ORG_REPOS_MAX; page++) {
    const path = isOrg
      ? `/orgs/${encodeURIComponent(org)}/repos?per_page=100&page=${page}&sort=full_name`
      : `/user/repos?affiliation=owner,collaborator,organization_member&per_page=100&page=${page}&sort=full_name`;
    const data = (await gh(path)) as GhRepo[];
    const mine = isOrg ? data : reposOwnedBy(data, org);
    repos.push(...mine.map(toOrgRepo));
    if (data.length < 100) return { repos: repos.slice(0, ORG_REPOS_MAX), truncated: false };
  }
  return { repos: repos.slice(0, ORG_REPOS_MAX), truncated: true };
}

export type FileRead =
  | { kind: "text"; path: string; size: number; content: string; truncated: boolean }
  | { kind: "binary"; path: string; size: number }
  | { kind: "dir"; path: string };

/** Nội dung 1 file text (tối đa GITHUB_FILE_MAX_BYTES, cắt phần dư). Nhị phân / thư mục → báo loại, không trả nội dung. */
export async function readFile(fullName: string, ref: string | undefined, path: string): Promise<FileRead> {
  assertInOrg(fullName);
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const data = (await gh(`/repos/${fullName}/contents/${seg(path)}${q}`)) as
    | { type: string; size: number; encoding?: string; content?: string; path: string }
    | unknown[];
  if (Array.isArray(data)) return { kind: "dir", path };
  if (data.type !== "file" || typeof data.content !== "string" || data.encoding !== "base64") return { kind: "binary", path: data.path, size: data.size };
  if (data.size > GITHUB_FILE_MAX_BYTES * 4) return { kind: "binary", path: data.path, size: data.size };
  const text = decodeTextContent(data.content);
  if (text === null) return { kind: "binary", path: data.path, size: data.size };
  const truncated = Buffer.byteLength(text, "utf8") > GITHUB_FILE_MAX_BYTES;
  return {
    kind: "text",
    path: data.path,
    size: data.size,
    content: truncated ? Buffer.from(text, "utf8").subarray(0, GITHUB_FILE_MAX_BYTES).toString("utf8") : text,
    truncated,
  };
}

export interface CodeHit {
  path: string;
  fragments: string[];
}

/** Tìm code trong đúng 1 repo (chữ đã kiểm ở model.ts). Trả đường dẫn + đoạn khớp. */
export async function searchCode(fullName: string, query: string): Promise<{ total: number; hits: CodeHit[] }> {
  assertInOrg(fullName);
  const q = `${query} repo:${fullName}`;
  const data = (await gh(`/search/code?q=${encodeURIComponent(q)}&per_page=${GITHUB_SEARCH_MAX_RESULTS}`, {
    accept: "application/vnd.github.text-match+json",
  })) as {
    total_count?: number;
    items?: { path: string; text_matches?: { fragment?: string }[] }[];
  };
  return {
    total: data.total_count ?? 0,
    hits: (data.items ?? []).map((i) => ({
      path: i.path,
      fragments: (i.text_matches ?? []).map((m) => (m.fragment ?? "").slice(0, 400)).filter(Boolean).slice(0, 3),
    })),
  };
}
