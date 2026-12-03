// Agent làm nhiều repo (docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md): danh sách repo (bảng agent_repo, ADMIN quản
// lý ở Users → Agent AI → Repo) + repo hiệu lực của 1 việc + kiểm form repo (parseRepoInput). THUẦN — có test (repo-model.test.ts).

import { findSecret } from "@/lib/agent/memory-model";

export const REPO_KINDS = ["web", "backend", "mobile", "other"] as const;
export type RepoKind = (typeof REPO_KINDS)[number];

export const REPO_LIMITS = {
  key: 60,
  githubRepo: 140,
  name: 120,
  description: 20_000,
  baseBranch: 100,
  /** Mỗi danh sách lệnh (install / check / setup). */
  commands: 30,
  command: 1_000,
  allowedDomains: 30,
  domain: 200,
  envVars: 60,
  envValue: 2_000,
  /** Số repo tối đa của 1 việc. */
  perTask: 20,
  startTimeoutSec: 900,
} as const;

/** key repo: chữ thường, số, . _ - (vd ogs-os). */
export const REPO_KEY_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/;
/** owner/repo trên GitHub. */
export const GITHUB_REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;

/** Bản chạy thử chạy ở đâu: web (dịch vụ nghe ${HOST}:${PORT}) hoặc app Android trên máy ảo (repo loại mobile). */
export const PREVIEW_PLATFORMS = ["web", "android"] as const;
export type PreviewPlatform = (typeof PREVIEW_PLATFORMS)[number];

/**
 * Cách dựng bản chạy thử của 1 repo (cột agent_repo.preview). platform "android": bộ chạy build APK trỏ API dev, chạy trên máy ảo
 * Android — chỉ dùng loginHint (tài khoản đăng nhập app trên môi trường dev); các trường lệnh để trống.
 */
export interface RepoPreview {
  platform: PreviewPlatform;
  /** Lệnh chuẩn bị sau khi cài (migrate DB thử, seed…), chạy theo thứ tự. */
  setup: string[];
  /** Lệnh chạy dịch vụ (giữ chạy), nghe ở ${HOST}:${PORT}. */
  start: string;
  /** Đường dẫn kiểm sống (GET trả < 500). */
  healthPath: string;
  /** Cần Postgres thử riêng → ${DB_URL}. */
  needsDb: boolean;
  /** key repo phải chạy trước (vd app cần backend) → ${URL:<key>}. */
  needs: string[];
  /** Biến môi trường — CHỈ giá trị thử. Placeholder: ${HOST} ${PORT} ${URL} ${DB_URL} ${URL:<key>} ${RANDOM}. */
  env: Record<string, string>;
  /** Tài khoản thử để tester đăng nhập (chữ mô tả, vd "admin / admin123 do seed tạo"). */
  loginHint: string | null;
  /** Chờ sống tối đa (giây). */
  startTimeoutSec: number;
}

/** Repo trả cho bộ chạy (GET /api/agent/v1/repos, task.repos). */
export interface AgentRepoView {
  key: string;
  githubRepo: string;
  name: string;
  kind: RepoKind;
  description: string;
  baseBranch: string;
  installCommands: string[];
  checkCommands: string[];
  allowedDomains: string[];
  preview: RepoPreview | null;
  /**
   * LUÔN rỗng — giữ trường cho bộ chạy cũ khỏi vỡ. Chủ hệ thống chốt: repo dùng chung cho mọi space, KHÔNG có repo mặc định theo
   * space; Agent PO đề xuất repo cho từng US, người duyệt plan chọn / sửa.
   */
  defaultSpaceKeys: string[];
}

/**
 * Repo hiệu lực của việc lấy từ đâu: việc tự khai / không có (Agent Dev hỏi PO chọn repo trước khi làm). Bộ chạy cũ còn hiểu
 * "space" — OS không trả giá trị đó nữa (bỏ repo mặc định theo space).
 */
export type ReposSource = "task" | "none";

/** Hàng agent_repo (các cột cần để dựng view). */
export interface AgentRepoRow {
  key: string;
  githubRepo: string;
  name: string;
  kind: string;
  description: string;
  baseBranch: string;
  installCommands: string;
  checkCommands: string;
  allowedDomains: string[];
  preview: unknown;
  active: boolean;
}

/** "lệnh 1\nlệnh 2" → ["lệnh 1", "lệnh 2"] (bỏ dòng trống, bỏ khoảng trắng 2 đầu). */
export function splitCommands(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
}

const textOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Bản chạy thử máy ảo Android: chỉ tài khoản thử, mọi trường lệnh web để trống. THUẦN. */
function androidPreview(loginHint: string | null): RepoPreview {
  return {
    platform: "android",
    setup: [],
    start: "",
    healthPath: "/",
    needsDb: false,
    needs: [],
    env: {},
    loginHint,
    startTimeoutSec: REPO_INPUT_LIMITS.startTimeoutDefaultSec,
  };
}

/** Cột preview đã lưu → RepoPreview (đọc dễ dãi: lúc lưu đã kiểm chặt). Web không có `start` → null; thiếu platform = web (bản cũ). */
export function readPreview(raw: unknown): RepoPreview | null {
  if (!isRecord(raw)) return null;
  if (raw.platform === "android") return androidPreview(textOrNull(raw.loginHint));
  if (typeof raw.start !== "string" || !raw.start.trim()) return null;
  const env: Record<string, string> = {};
  if (isRecord(raw.env)) for (const [k, v] of Object.entries(raw.env)) if (typeof v === "string") env[k] = v;
  const timeout = typeof raw.startTimeoutSec === "number" && raw.startTimeoutSec > 0 ? Math.min(raw.startTimeoutSec, REPO_LIMITS.startTimeoutSec) : 180;
  return {
    platform: "web",
    setup: stringList(raw.setup),
    start: raw.start.trim(),
    healthPath: typeof raw.healthPath === "string" && raw.healthPath.startsWith("/") ? raw.healthPath : "/",
    needsDb: raw.needsDb === true,
    needs: stringList(raw.needs),
    env,
    loginHint: textOrNull(raw.loginHint),
    startTimeoutSec: timeout,
  };
}

/** Hàng agent_repo → view cho bộ chạy. THUẦN. */
export function toAgentRepoView(row: AgentRepoRow): AgentRepoView {
  return {
    key: row.key,
    githubRepo: row.githubRepo,
    name: row.name,
    kind: (REPO_KINDS as readonly string[]).includes(row.kind) ? (row.kind as RepoKind) : "other",
    description: row.description,
    baseBranch: row.baseBranch,
    installCommands: splitCommands(row.installCommands),
    checkCommands: splitCommands(row.checkCommands),
    allowedDomains: [...row.allowedDomains],
    preview: readPreview(row.preview),
    // Cột defaultSpaceIds vẫn còn trong DB nhưng bỏ qua — repo dùng chung, không mặc định theo space.
    defaultSpaceKeys: [],
  };
}

/**
 * Repo hiệu lực của 1 việc: CHỈ repo việc tự khai (theo thứ tự khai, bỏ key trùng / không còn / đã tắt). Không có → rỗng, source
 * "none": Agent Dev hỏi PO chọn repo trước khi làm. Không còn lấy repo mặc định theo space — repo dùng chung cho mọi space, PO đề
 * xuất cho từng US và người duyệt plan chọn / sửa. THUẦN.
 */
export function resolveTaskRepos(
  repoKeys: readonly string[],
  rows: readonly AgentRepoRow[],
): { repos: AgentRepoView[]; source: ReposSource } {
  if (repoKeys.length === 0) return { repos: [], source: "none" };
  const byKey = new Map(rows.filter((r) => r.active).map((r) => [r.key, r]));
  const picked = [...new Set(repoKeys)].map((k) => byKey.get(k)).filter((r): r is AgentRepoRow => !!r);
  return picked.length > 0 ? { repos: picked.map(toAgentRepoView), source: "task" } : { repos: [], source: "none" };
}

// ---------- Kiểm dữ liệu vào (Users → Agent AI → Repo, src/actions/agent-repos.ts) ----------
// Chặt: trường lạ / sai kiểu → lỗi; bỏ trống trường không bắt buộc → giá trị mặc định. Danh sách repo KHÔNG giữ bí mật thật
// (findSecret ở mọi lệnh, giá trị biến môi trường, mô tả, tài khoản thử) — bộ chạy đưa nguyên văn vào prompt / lệnh.

/** Giới hạn thêm của form repo (ngoài REPO_LIMITS). */
export const REPO_INPUT_LIMITS = {
  loginHint: 300,
  healthPath: 200,
  envName: 100,
  /** Số repo "chạy sau". */
  needs: 20,
  startTimeoutMinSec: 10,
  /** Mặc định khi không ghi (như readPreview). */
  startTimeoutDefaultSec: 180,
} as const;

/** Placeholder dùng được trong giá trị biến môi trường của bản chạy thử (bộ chạy thay lúc dựng). */
export const PREVIEW_PLACEHOLDERS = ["${HOST}", "${PORT}", "${URL}", "${DB_URL}", "${RANDOM}", "${URL:<key>}"] as const;

/** Dữ liệu 1 repo đã kiểm (ghi thẳng vào agent_repo). */
export interface RepoInput {
  key: string;
  githubRepo: string;
  name: string;
  kind: RepoKind;
  description: string;
  baseBranch: string;
  /** Mỗi dòng 1 lệnh (đã bỏ dòng trống, nối bằng "\n"). */
  installCommands: string;
  checkCommands: string;
  allowedDomains: string[];
  preview: RepoPreview | null;
  active: boolean;
}

/** Dữ liệu repo sai → server action đổi thành ActionError (câu tiếng Việt). */
export class RepoInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepoInputError";
  }
}

const failRepo = (message: string): never => {
  throw new RepoInputError(message);
};

const INPUT_KEYS = [
  "key",
  "githubRepo",
  "name",
  "kind",
  "description",
  "baseBranch",
  "installCommands",
  "checkCommands",
  "allowedDomains",
  "preview",
  // Trường cũ "space mặc định" — tab mở từ trước còn gửi lên: nhận nhưng BỎ QUA (repo dùng chung, không mặc định theo space).
  "defaultSpaceIds",
  "active",
] as const;
const PREVIEW_KEYS = ["platform", "setup", "start", "healthPath", "needsDb", "needs", "env", "loginHint", "startTimeoutSec"] as const;

/** Ký tự điều khiển (trừ tab / xuống dòng). */
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const GIT_REF_CHARS_RE = /^[A-Za-z0-9._/-]+$/;
const DOMAIN_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
/** Tên miền (tuỳ chọn "*." ở đầu), ít nhất 2 phần, đuôi bắt đầu bằng chữ (không nhận địa chỉ IP, "*.com", "localhost"). */
const DOMAIN_RE = new RegExp(`^(?:\\*\\.)?(?:${DOMAIN_LABEL}\\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$`);
/** Đuôi mạng nội bộ — không mở cho sandbox (bộ chạy cũng bỏ .local / .localhost). */
const INTERNAL_TLD_RE = /\.(?:local|localhost|internal)$/;
const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
const SIMPLE_PLACEHOLDERS = new Set(["HOST", "PORT", "URL", "DB_URL", "RANDOM"]);

function strictRepoKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string): void {
  const extra = Object.keys(obj).find((k) => !allowed.includes(k));
  if (extra !== undefined) failRepo(`${where}: trường lạ "${extra.slice(0, 40)}"`);
}

/** Chuỗi 1 dòng (đã trim). Bắt buộc → rỗng là lỗi; không bắt buộc → thiếu / rỗng = "". */
function lineText(value: unknown, field: string, max: number, required: boolean): string {
  if (value === undefined || value === null) return required ? failRepo(`Thiếu ${field.toLowerCase()}`) : "";
  if (typeof value !== "string") return failRepo(`${field} không hợp lệ`);
  const v = value.trim();
  if (!v && required) return failRepo(`Thiếu ${field.toLowerCase()}`);
  if (v.length > max) return failRepo(`${field} dài quá ${max} ký tự`);
  if (/[\r\n]/.test(v) || CONTROL_RE.test(v)) return failRepo(`${field} chỉ được 1 dòng, không có ký tự lạ`);
  return v;
}

function optionalBoolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") return failRepo(`${field} phải là bật / tắt`);
  return value;
}

/** Key repo (chữ thường hoá). */
function repoKey(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) return failRepo(`Thiếu ${field.toLowerCase()}`);
  const key = value.trim().toLowerCase();
  if (!REPO_KEY_RE.test(key)) {
    return failRepo(`${field} "${key.slice(0, REPO_LIMITS.key)}" không hợp lệ — chữ thường không dấu, số, dấu . _ - (vd ogs-os), tối đa ${REPO_LIMITS.key} ký tự`);
  }
  return key;
}

/** "Arena-Billiard/arena-qms" — nhận cả link https://github.com/…(.git) và git@github.com:….git. */
export function normalizeGithubRepo(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/^git@github\.com:/i, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "");
}

function githubRepo(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return failRepo("Thiếu repo GitHub (owner/repo)");
  const repo = normalizeGithubRepo(value);
  const name = repo.split("/")[1] ?? "";
  if (repo.length > REPO_LIMITS.githubRepo || !GITHUB_REPO_RE.test(repo) || name === "." || name === "..") {
    return failRepo(`Repo GitHub "${repo.slice(0, 80)}" không hợp lệ — ghi dạng owner/repo, vd org/ogs-os`);
  }
  return repo;
}

/** Tên nhánh an toàn cho git (tập con của git check-ref-format): chữ, số, . _ / -; không mở đầu bằng "-" (tránh thành tham số lệnh). */
export function isSafeGitRef(ref: string): boolean {
  if (!ref || ref.length > REPO_LIMITS.baseBranch || !GIT_REF_CHARS_RE.test(ref) || ref === "HEAD") return false;
  if (ref.startsWith("-") || ref.endsWith(".") || ref.includes("..")) return false;
  return ref.split("/").every((part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"));
}

function baseBranch(value: unknown): string {
  const ref = lineText(value, "Nhánh gốc", REPO_LIMITS.baseBranch, false) || "develop";
  if (!isSafeGitRef(ref)) return failRepo(`Nhánh gốc "${ref.slice(0, 60)}" không hợp lệ — vd develop, main, release/2026`);
  return ref;
}

/** Danh sách lệnh: chữ nhiều dòng (mỗi dòng 1 lệnh) hoặc mảng. Bỏ dòng trống, trim. */
function commandLines(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  let lines: string[];
  if (typeof value === "string") lines = splitCommands(value);
  else if (Array.isArray(value) && value.every((x) => typeof x === "string")) lines = value.flatMap((x: string) => splitCommands(x));
  else return failRepo(`${field} không hợp lệ`);
  if (lines.length > REPO_LIMITS.commands) failRepo(`${field}: tối đa ${REPO_LIMITS.commands} lệnh`);
  lines.forEach((line, i) => {
    if (line.length > REPO_LIMITS.command) failRepo(`${field} dòng ${i + 1} dài quá ${REPO_LIMITS.command} ký tự`);
    if (CONTROL_RE.test(line)) failRepo(`${field} dòng ${i + 1} có ký tự lạ`);
  });
  return lines;
}

function allowedDomains(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  let tokens: string[];
  if (typeof value === "string") tokens = value.split(/[\s,;]+/);
  else if (Array.isArray(value) && value.every((x) => typeof x === "string")) tokens = value;
  else return failRepo("Tên miền thư viện không hợp lệ");
  const out = [...new Set(tokens.map((t) => t.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean))];
  if (out.length > REPO_LIMITS.allowedDomains) failRepo(`Tên miền thư viện: tối đa ${REPO_LIMITS.allowedDomains} tên`);
  for (const d of out) {
    if (/[/:@?#]/.test(d)) failRepo(`Tên miền "${d.slice(0, 60)}": chỉ ghi tên miền, không kèm http://, cổng hay đường dẫn`);
    if (d.length > REPO_LIMITS.domain || !DOMAIN_RE.test(d) || INTERNAL_TLD_RE.test(d)) {
      failRepo(`Tên miền "${d.slice(0, 60)}" không hợp lệ — vd dl.google.com hoặc *.gradle.org (không nhận địa chỉ IP, tên miền nội bộ)`);
    }
  }
  return out;
}

/** Bỏ 1 cặp nháy bao ngoài (thói quen file .env): KEY="abc" → abc. */
function unquote(value: string): string {
  const m = /^(["'])(.*)\1$/.exec(value);
  return m ? m[2] : value;
}

/** "TÊN=giá trị" mỗi dòng → object. Bỏ dòng trống / dòng bắt đầu bằng "#". Trùng tên → lỗi. THUẦN. */
export function parseEnvText(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const eq = line.indexOf("=");
    if (eq <= 0) failRepo(`Biến môi trường dòng ${i + 1}: ghi dạng TÊN=giá trị`);
    const name = line.slice(0, eq).trim();
    if (Object.hasOwn(env, name)) failRepo(`Biến môi trường "${name.slice(0, 60)}" ghi 2 lần`);
    env[name] = unquote(line.slice(eq + 1).trim());
  });
  return env;
}

/** Object biến môi trường → chữ "TÊN=giá trị" mỗi dòng (để sửa trong ô nhập). THUẦN. */
export function formatEnvText(env: Readonly<Record<string, string>>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

/** Lỗi placeholder trong 1 giá trị biến môi trường, hoặc null. `${URL:<key>}` phải nằm trong `needs`; `${DB_URL}` cần needsDb. */
function placeholderIssue(value: string, needs: readonly string[], needsDb: boolean): string | null {
  for (const m of value.matchAll(/\$\{([^}]*)\}/g)) {
    const inner = m[1];
    if (SIMPLE_PLACEHOLDERS.has(inner)) {
      if (inner === "DB_URL" && !needsDb) return "dùng ${DB_URL} thì phải bật Cần cơ sở dữ liệu thử";
      continue;
    }
    if (inner.startsWith("URL:")) {
      const key = inner.slice(4);
      if (!REPO_KEY_RE.test(key)) return `"\${${inner.slice(0, 60)}}" — key repo không hợp lệ`;
      if (!needs.includes(key)) return `dùng \${URL:${key}} thì phải chọn ${key} ở Chạy sau repo`;
      continue;
    }
    return `"\${${inner.slice(0, 40)}}" không có — chỉ dùng ${PREVIEW_PLACEHOLDERS.join(" ")}`;
  }
  if (value.replace(/\$\{[^}]*\}/g, "").includes("${")) return 'thiếu dấu "}" đóng placeholder';
  return null;
}

function previewEnv(value: unknown, needs: readonly string[], needsDb: boolean): Record<string, string> {
  if (value === undefined || value === null) return {};
  let env: Record<string, string>;
  if (typeof value === "string") env = parseEnvText(value);
  else if (isRecord(value)) {
    env = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v !== "string") failRepo(`Biến môi trường "${k.slice(0, 60)}": giá trị phải là chữ`);
      env[k.trim()] = (v as string).trim();
    }
  } else return failRepo("Biến môi trường không hợp lệ");
  const names = Object.keys(env);
  if (names.length > REPO_LIMITS.envVars) failRepo(`Biến môi trường: tối đa ${REPO_LIMITS.envVars} biến`);
  for (const name of names) {
    if (name.length > REPO_INPUT_LIMITS.envName || !ENV_NAME_RE.test(name)) {
      failRepo(`Tên biến "${name.slice(0, 60)}" không hợp lệ — chữ in hoa, số, dấu _ (vd DATABASE_URL), không bắt đầu bằng số`);
    }
    const v = env[name];
    if (v.length > REPO_LIMITS.envValue) failRepo(`Biến ${name}: giá trị dài quá ${REPO_LIMITS.envValue} ký tự`);
    if (/[\r\n]/.test(v) || CONTROL_RE.test(v)) failRepo(`Biến ${name}: giá trị chỉ được 1 dòng`);
    const issue = placeholderIssue(v, needs, needsDb);
    if (issue) failRepo(`Biến ${name}: ${issue}`);
  }
  return env;
}

function healthPath(value: unknown): string {
  const path = lineText(value, "Đường dẫn kiểm sống", REPO_INPUT_LIMITS.healthPath, false) || "/";
  if (!path.startsWith("/") || path.startsWith("//") || /\s/.test(path)) {
    return failRepo(`Đường dẫn kiểm sống "${path.slice(0, 60)}" không hợp lệ — bắt đầu bằng "/", vd /login hoặc /api/health`);
  }
  return path;
}

function startTimeout(value: unknown): number {
  if (value === undefined || value === null) return REPO_INPUT_LIMITS.startTimeoutDefaultSec;
  const min = REPO_INPUT_LIMITS.startTimeoutMinSec;
  const max = REPO_LIMITS.startTimeoutSec;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    return failRepo(`Chờ tối đa phải là số giây nguyên từ ${min} đến ${max}`);
  }
  return value;
}

function previewNeeds(value: unknown, selfKey: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return failRepo("Chạy sau repo không hợp lệ");
  const keys = [...new Set(value.map((v) => repoKey(v, "Chạy sau repo")))];
  if (keys.includes(selfKey)) failRepo("Repo không chạy sau chính nó — bỏ chính nó khỏi Chạy sau repo");
  if (keys.length > REPO_INPUT_LIMITS.needs) failRepo(`Chạy sau repo: tối đa ${REPO_INPUT_LIMITS.needs} repo`);
  return keys;
}

/** Repo loại mobile chạy thử luôn là máy ảo Android; loại khác là web (không có ứng dụng Android). */
function previewPlatform(value: unknown, kind: RepoKind): PreviewPlatform {
  if (value !== undefined && value !== null && !(PREVIEW_PLATFORMS as readonly unknown[]).includes(value)) {
    return failRepo(`Chạy thử trên "${String(value).slice(0, 20)}" không hợp lệ — chọn ${PREVIEW_PLATFORMS.join(", ")}`);
  }
  if (value === "android" && kind !== "mobile") return failRepo("Chạy thử trên máy ảo Android chỉ dành cho repo loại mobile");
  return kind === "mobile" ? "android" : "web";
}

function parsePreviewInput(value: unknown, selfKey: string, kind: RepoKind): RepoPreview | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) return failRepo("Cách chạy thử không hợp lệ");
  strictRepoKeys(value, PREVIEW_KEYS, "Chạy thử");
  if (previewPlatform(value.platform, kind) === "android") {
    return androidPreview(lineText(value.loginHint, "Tài khoản thử", REPO_INPUT_LIMITS.loginHint, false) || null);
  }
  const needsDb = optionalBoolean(value.needsDb, "Cần cơ sở dữ liệu thử", false);
  const needs = previewNeeds(value.needs, selfKey);
  const loginHint = lineText(value.loginHint, "Tài khoản thử", REPO_INPUT_LIMITS.loginHint, false);
  return {
    platform: "web",
    setup: commandLines(value.setup, "Lệnh chuẩn bị"),
    start: lineText(value.start, "Lệnh chạy", REPO_LIMITS.command, true),
    healthPath: healthPath(value.healthPath),
    needsDb,
    needs,
    env: previewEnv(value.env, needs, needsDb),
    loginHint: loginHint || null,
    startTimeoutSec: startTimeout(value.startTimeoutSec),
  };
}

function description(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return failRepo("Mô tả không hợp lệ");
  const text = value.replace(/\r\n?/g, "\n").trim();
  if (text.length > REPO_LIMITS.description) failRepo(`Mô tả dài quá ${REPO_LIMITS.description.toLocaleString("vi-VN")} ký tự`);
  if (CONTROL_RE.test(text)) failRepo("Mô tả có ký tự lạ");
  return text;
}

/** Chặn lưu nếu bất kỳ chuỗi nào giống token / mật khẩu thật. */
function assertNoRepoSecret(repo: RepoInput): void {
  const checks: [string, string][] = [["Mô tả", repo.description]];
  splitCommands(repo.installCommands).forEach((c, i) => checks.push([`Lệnh cài dòng ${i + 1}`, c]));
  splitCommands(repo.checkCommands).forEach((c, i) => checks.push([`Lệnh kiểm dòng ${i + 1}`, c]));
  if (repo.preview) {
    repo.preview.setup.forEach((c, i) => checks.push([`Lệnh chuẩn bị dòng ${i + 1}`, c]));
    checks.push(["Lệnh chạy", repo.preview.start]);
    for (const [k, v] of Object.entries(repo.preview.env)) checks.push([`Biến ${k}`, v]);
  }
  for (const [where, value] of checks) {
    const label = findSecret(value);
    if (label) failRepo(`${where} có vẻ chứa ${label} — danh sách repo không giữ token / mật khẩu thật, chỉ ghi giá trị thử`);
  }
  const hint = repo.preview?.loginHint;
  const hintLabel = hint ? findSecret(hint) : null;
  if (hintLabel) failRepo(`Tài khoản thử có vẻ chứa ${hintLabel} — ghi gọn dạng admin / admin123 (tài khoản thử, không ghi "mật khẩu:")`);
}

/**
 * Kiểm dữ liệu form repo (thêm / sửa). Ném RepoInputError với câu tiếng Việt khi sai. Không kiểm tồn tại (repo "chạy sau",
 * trùng key) — server action kiểm với DB. THUẦN.
 */
export function parseRepoInput(raw: unknown): RepoInput {
  if (!isRecord(raw)) return failRepo("Dữ liệu repo không hợp lệ");
  strictRepoKeys(raw, INPUT_KEYS, "Repo");
  const key = repoKey(raw.key, "Key");
  if (typeof raw.kind !== "string" || !(REPO_KINDS as readonly string[]).includes(raw.kind)) {
    failRepo(`Loại repo không hợp lệ — chọn ${REPO_KINDS.join(", ")}`);
  }
  const repo: RepoInput = {
    key,
    githubRepo: githubRepo(raw.githubRepo),
    name: lineText(raw.name, "Tên", REPO_LIMITS.name, true),
    kind: raw.kind as RepoKind,
    description: description(raw.description),
    baseBranch: baseBranch(raw.baseBranch),
    installCommands: commandLines(raw.installCommands, "Lệnh cài").join("\n"),
    checkCommands: commandLines(raw.checkCommands, "Lệnh kiểm").join("\n"),
    allowedDomains: allowedDomains(raw.allowedDomains),
    preview: parsePreviewInput(raw.preview, key, raw.kind as RepoKind),
    active: optionalBoolean(raw.active, "Bật / tắt", true),
  };
  assertNoRepoSecret(repo);
  return repo;
}

/**
 * Vòng "chạy sau" (a cần b, b cần a…) nếu lưu repo `key` với `needs` mới, vd ["a", "b", "a"]; null = không có vòng.
 * `rows` = các repo khác (hàng đang sửa — kể cả khi đổi key — nên bỏ ra; key trùng `key` bị thay bằng `needs`). THUẦN.
 */
export function findNeedsCycle(key: string, needs: readonly string[], rows: ReadonlyArray<{ key: string; preview: unknown }>): string[] | null {
  const graph = new Map<string, readonly string[]>(rows.map((r) => [r.key, readPreview(r.preview)?.needs ?? []]));
  graph.set(key, needs);
  const seen = new Set<string>();
  const path = [key];
  const visit = (node: string): string[] | null => {
    for (const next of graph.get(node) ?? []) {
      if (next === key) return [...path, key];
      if (seen.has(next)) continue;
      seen.add(next);
      path.push(next);
      const found = visit(next);
      if (found) return found;
      path.pop();
    }
    return null;
  };
  return visit(key);
}
