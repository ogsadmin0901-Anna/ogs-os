// Bộ nhớ Agent (EXC-905): đọc / kiểm dữ liệu vào của /api/agent/v1/memory thành dạng chuẩn. Bot nói bằng mã space ("EXC"), mã task
// ("EXC-905"), tên repo ("arena-qms"), vai ("dev"). Route đổi sang id rồi ghi DB (lib/agent/memory.ts). THUẦN — có test.

export const MEMORY_KINDS = ["DECISION", "CONVENTION", "LESSON", "PREFERENCE", "GLOSSARY", "NOTE"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const MEMORY_STATUSES = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

export const MEMORY_LIMITS = {
  title: 200,
  summary: 300,
  /** Một ý một mục — nội dung dài hơn nên tách thành nhiều mục. */
  content: 4000,
  tags: 10,
  tag: 50,
  roles: 10,
  role: 30,
  repo: 100,
  query: 500,
  caption: 300,
  /** Ảnh / tệp tối đa trên 1 memory. */
  files: 10,
  expiresInDays: 365,
} as const;

export const SEARCH_LIMIT_DEFAULT = 10;
export const SEARCH_LIMIT_MAX = 30;

/** Thư mục R2 của file tải lên cho memory (xem bảng thư mục trong lib/upload-route.ts). */
export const MEMORY_R2_FOLDER = "agent-memory";
/** Thư mục R2 KHÔNG công khai (xem qua presigned GET) — không gắn link vào memory được. */
const PRIVATE_R2_FOLDERS = ["chat/"];

export class MemoryInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MemoryInputError";
  }
}

export interface MemoryFileLink {
  url: string;
  caption: string | null;
}

export interface MemoryCreateInput {
  /** Mã space; null = dùng chung mọi space — bot không được (botCreatePolicy), chỉ admin trên trang Training. */
  space: string | null;
  repo: string | null;
  roles: string[];
  kind: MemoryKind;
  status: "ACTIVE" | "DRAFT";
  title: string;
  summary: string | null;
  content: string;
  tags: string[];
  /** Mã task sinh ra memory (vd EXC-905). */
  task: string | null;
  /** Id memory cũ mà mục này thay thế. Mục cũ vẫn ACTIVE tới khi người duyệt bản nháp — lúc đó mới ARCHIVED. */
  supersedes: string | null;
  expiresInDays: number | null;
  files: MemoryFileLink[];
}

/** undefined = không đụng; null = xoá giá trị. */
export interface MemoryUpdateInput {
  title?: string;
  summary?: string | null;
  content?: string;
  tags?: string[];
  roles?: string[];
  repo?: string | null;
  kind?: MemoryKind;
  status?: MemoryStatus;
  expiresInDays?: number | null;
}

export interface MemorySearchInput {
  q: string | null;
  space: string | null;
  repo: string | null;
  role: string | null;
  kind: MemoryKind | null;
  tag: string | null;
  task: string | null;
  limit: number;
  /** Tên agent đang tìm cho task nào (chỉ ghi nhật ký). */
  forTask: string | null;
}

// ---------- Chuẩn hoá từng trường ----------

const fail = (message: string): never => {
  throw new MemoryInputError(message);
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Bỏ dấu tiếng Việt (đ → d). */
export function stripVietnamese(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

/** Khoá so trùng tiêu đề: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function titleKey(title: string): string {
  return stripVietnamese(title).toLowerCase().replace(/\s+/g, " ").trim();
}

function text(value: unknown, field: string, max: number, required: true): string;
function text(value: unknown, field: string, max: number, required: false): string | null;
function text(value: unknown, field: string, max: number, required: boolean): string | null {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    return required ? fail(`Thiếu trường "${field}"`) : null;
  }
  if (typeof value !== "string") return fail(`"${field}" phải là chuỗi`);
  const v = value.replace(/\r\n/g, "\n").trim();
  if (v.length > max) return fail(`"${field}" dài quá ${max} ký tự (đang ${v.length}) — tách thành nhiều mục ngắn`);
  return v;
}

/** Tag: chữ thường không dấu, khoảng trắng → "-", chỉ [a-z0-9._+-]. */
export function normalizeTag(raw: string): string {
  return stripVietnamese(raw)
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._+-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MEMORY_LIMITS.tag);
}

/**
 * Các vai của bộ chạy agent (arena-agent). Tên chuẩn để lưu / lọc kiến thức. marketing = viết bài cho chiến dịch truyền thông;
 * cskh = Agent CSKH trả lời nhóm chat (không nhận việc); ketoan = Agent Kế Toán (bot ke-toan-ai) — chat riêng + việc theo lịch;
 * meeting = Agent Meeting đọc bản chép lời cuộc họp → danh sách việc.
 */
export const AGENT_ROLES = ["po", "dev", "review", "uiux", "tester", "research", "marketing", "cskh", "ketoan", "meeting"] as const;
export type AgentRoleName = (typeof AGENT_ROLES)[number];

/** Vai agent: chữ thường [a-z0-9-]. "pm" (tên cũ) = "po". */
export function normalizeRole(raw: string): string {
  const role = raw.toLowerCase().trim().replace(/[^a-z0-9-]/g, "").slice(0, MEMORY_LIMITS.role);
  return role === "pm" ? "po" : role;
}

/** Danh sách vai đã chuẩn hoá, bỏ trống / trùng (đọc dữ liệu cũ có thể còn "pm"). */
export function normalizeRoles(roles: readonly string[]): string[] {
  return [...new Set(roles.map(normalizeRole).filter(Boolean))];
}

/** Giá trị trong cột roles khớp 1 vai khi lọc — "po" khớp cả "pm" cũ còn trong DB. */
export function roleMatchValues(raw: string): string[] {
  const role = normalizeRole(raw);
  return role === "po" ? ["po", "pm"] : [role];
}

// ---------- Luật bot (EXC-906) ----------
// MỌI request /api/agent/v1/memory* là bot (token agent), kể cả bot vai trò ADMIN — các hàm dưới cố ý KHÔNG nhận vai trò hệ thống.
// Bot: đọc mục ACTIVE chưa hết hạn; chỉ tạo DRAFT trong space; không sửa / duyệt / lưu trữ / gắn ảnh. Người (ADMIN) làm trên trang Training.

/** Lỗi quyền của bot → 403 (khác MemoryInputError → 400). */
export class MemoryForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MemoryForbiddenError";
  }
}

export const BOT_EDIT_FORBIDDEN = "Bot không sửa / duyệt / gắn ảnh — đề xuất bản thay thế (supersedes) dạng nháp";
export const BOT_DRAFT_SPACE_ONLY =
  "Bot chỉ ghi nháp trong space — truyền space (vd EXC); kiến thức dùng chung do admin soạn ở Users → Agent AI → Training";

export interface BotCreateInput {
  /** status bot gửi lên — bị bỏ qua, luôn DRAFT. */
  status?: string | null;
  spaceKey: string | null;
}

/** Bot tạo memory: luôn DRAFT (dù gửi ACTIVE), bắt buộc có space (không ghi mục dùng chung). */
export function botCreatePolicy(input: BotCreateInput): { status: "DRAFT"; spaceKey: string } {
  if (!input.spaceKey) throw new MemoryForbiddenError(BOT_DRAFT_SPACE_ONLY);
  return { status: "DRAFT", spaceKey: input.spaceKey };
}

/** Bản nháp thay thế (supersedes): cùng space với mục cũ, hoặc mục cũ dùng chung (admin đổi phạm vi khi duyệt). */
export function canSupersede(oldSpaceId: string | null, newSpaceId: string): boolean {
  return oldSpaceId === null || oldSpaceId === newSpaceId;
}

/** Bot chỉ thấy mục đang dùng: ACTIVE và chưa hết hạn. */
export function botCanSee(row: { status: MemoryStatus; expiresAt: Date | null }, now: Date): boolean {
  return row.status === "ACTIVE" && (row.expiresAt === null || row.expiresAt.getTime() > now.getTime());
}

// ---------- Kiến thức đưa cho bộ chạy mỗi việc (GET /api/agent/v1/memory/context) ----------

/** Trần: pinned (Luôn đưa) cộng dồn theo ký tự; related tối đa N mục, mỗi mục cắt nội dung. */
export const CONTEXT_LIMITS = { pinnedChars: 20_000, relatedItems: 8, relatedItemChars: 1_500 } as const;

/**
 * Trần Luôn đưa riêng theo vai (mặc định CONTEXT_LIMITS.pinnedChars). Marketing: mỗi sản phẩm của Arena là 1 mục Luôn đưa (tag
 * MARKETING_PRODUCT_TAG, ~1 KB / sản phẩm, ~20 sản phẩm) — 20.000 ký tự sẽ âm thầm bỏ bớt sản phẩm.
 */
export const PINNED_CHARS_BY_ROLE: Readonly<Partial<Record<AgentRoleName, number>>> = { marketing: 40_000 };

export function pinnedCharsFor(role: string): number {
  return PINNED_CHARS_BY_ROLE[normalizeRole(role) as AgentRoleName] ?? CONTEXT_LIMITS.pinnedChars;
}

/** Tag của mục kiến thức sản phẩm Arena (tab Kiến thức) — Agent Marketing lấy thông tin sản phẩm từ các mục có tag này. */
export const MARKETING_PRODUCT_TAG = "san-pham";

export interface MemoryContextItem {
  id: string;
  title: string;
  summary: string | null;
  kind: MemoryKind;
  roles: string[];
  content: string;
  pinned: boolean;
  /** Tag của mục (vd MARKETING_PRODUCT_TAG) — bộ chạy dùng để chọn nhóm kiến thức. */
  tags: string[];
  /** Chú thích ảnh minh hoạ — agent chỉ đọc chữ, không mở ảnh. */
  fileCaptions: string[];
}

export interface MemoryContext {
  /** Kiến thức cốt lõi của vai (Luôn đưa). */
  pinned: MemoryContextItem[];
  /** Kiến thức liên quan tới việc đang làm (tìm theo tiêu đề / nhãn / đầu spec). */
  related: MemoryContextItem[];
  /** Id nhật ký tìm (agent_memory_search_log), null khi không tìm. */
  searchId: string | null;
  /** Có mục Luôn đưa bị bỏ vì vượt trần. */
  truncated: boolean;
}

/** GET /memory/context?role=&space=&task=KEY-12 | project=<id> */
export interface MemoryContextInput {
  role: AgentRoleName;
  space: string | null;
  task: string | null;
  project: string | null;
}

function list(value: unknown, field: string, max: number, normalize: (s: string) => string): string[] {
  if (value === undefined || value === null) return [];
  const items = typeof value === "string" ? value.split(",") : Array.isArray(value) ? value : fail(`"${field}" phải là mảng chuỗi`);
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") fail(`"${field}" phải là mảng chuỗi`);
    const v = normalize(item as string);
    if (v && !out.includes(v)) out.push(v);
  }
  if (out.length > max) fail(`"${field}" tối đa ${max} mục`);
  return out;
}

const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SPACE_RE = /^[A-Za-z0-9]{1,10}$/;
const TASK_RE = /^[A-Za-z0-9]{1,10}-\d{1,9}$/;
const ID_RE = /^[a-z0-9]{1,30}$/;

function repo(value: unknown): string | null {
  const v = text(value, "repo", MEMORY_LIMITS.repo, false);
  if (v !== null && !REPO_RE.test(v)) fail(`repo "${v}" không hợp lệ (vd ogs-os)`);
  return v;
}

function spaceKey(value: unknown): string | null {
  const v = text(value, "space", 10, false);
  if (v !== null && !SPACE_RE.test(v)) fail(`Mã space "${v}" không hợp lệ (vd EXC)`);
  return v === null ? null : v.toUpperCase();
}

function taskCode(value: unknown, field = "task"): string | null {
  const v = text(value, field, 25, false);
  if (v !== null && !TASK_RE.test(v)) fail(`Mã task "${v}" không hợp lệ (dạng KEY-12)`);
  return v === null ? null : v.toUpperCase();
}

/** Id memory (cuid2). */
export function memoryId(value: unknown, field = "id"): string {
  if (typeof value !== "string" || !ID_RE.test(value)) return fail(`${field} không hợp lệ`);
  return value;
}

function kind(value: unknown): MemoryKind {
  if (typeof value !== "string") return fail(`Thiếu "kind" (${MEMORY_KINDS.join(" | ")})`);
  const v = value.trim().toUpperCase();
  return (MEMORY_KINDS as readonly string[]).includes(v) ? (v as MemoryKind) : fail(`kind "${value}" không hợp lệ (${MEMORY_KINDS.join(" | ")})`);
}

function status(value: unknown): MemoryStatus {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  return (MEMORY_STATUSES as readonly string[]).includes(v) ? (v as MemoryStatus) : fail(`status không hợp lệ (${MEMORY_STATUSES.join(" | ")})`);
}

function days(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MEMORY_LIMITS.expiresInDays) fail(`expiresInDays phải là số nguyên 1–${MEMORY_LIMITS.expiresInDays}`);
  return n;
}

function fileLinks(value: unknown): MemoryFileLink[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return fail(`"files" phải là mảng { url, caption? }`);
  if (value.length > MEMORY_LIMITS.files) fail(`Tối đa ${MEMORY_LIMITS.files} ảnh / tệp trên 1 memory`);
  return value.map((f, i) => {
    const item = typeof f === "string" ? { url: f } : isObject(f) ? f : fail(`files[${i}] phải là { url, caption? }`);
    return { url: text(item.url, `files[${i}].url`, 1000, true), caption: text(item.caption, `files[${i}].caption`, MEMORY_LIMITS.caption, false) };
  });
}

// ---------- Bí mật ----------

const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\bqmsa_[A-Za-z0-9_-]{10,}/, "token agent QMS"],
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/, "API key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "khoá AWS"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "token GitHub"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "token Slack"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "khoá bí mật"],
  [/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@/]+:[^\s@/]+@/i, "chuỗi kết nối có mật khẩu"],
  [/\b(?:password|passwd|pwd|mat ?khau|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*["']?[^\s"']{6,}/i, "mật khẩu / secret"],
];

/** Tên loại bí mật nếu `value` có vẻ chứa token / mật khẩu (không lưu vào memory), ngược lại null. */
export function findSecret(value: string): string | null {
  const plain = stripVietnamese(value);
  for (const [re, label] of SECRET_PATTERNS) if (re.test(value) || re.test(plain)) return label;
  return null;
}

/** Ném lỗi nếu 1 trong các chuỗi có vẻ chứa bí mật. */
export function assertNoSecret(values: ReadonlyArray<string | null | undefined>): void {
  for (const v of values) {
    const label = v ? findSecret(v) : null;
    if (label) fail(`Nội dung có vẻ chứa ${label} — không lưu token / mật khẩu vào memory`);
  }
}

// ---------- R2 ----------

/**
 * Key R2 nếu `url` là file công khai trên R2 của QMS (`${publicBase}/<key>`), ngược lại null. Không nhận thư mục riêng tư (chat/),
 * đường dẫn có "..", query / fragment.
 */
export function publicR2Key(url: string, publicBase: string): string | null {
  const base = `${publicBase.replace(/\/+$/, "")}/`;
  if (!publicBase || !url.startsWith(base)) return null;
  const key = url.slice(base.length);
  if (!/^[A-Za-z0-9._~%/+-]{1,500}$/.test(key) || key.includes("..") || key.startsWith("/")) return null;
  if (PRIVATE_R2_FOLDERS.some((p) => key.startsWith(p))) return null;
  return key;
}

/** Tên file từ key R2 (bỏ thư mục + tiền tố "<id>-<ms>-" nếu có). */
export function fileNameFromKey(key: string): string {
  const last = key.split("/").pop() ?? key;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // giữ nguyên khi không giải mã được
  }
  return name.replace(/^[a-z0-9]{20,30}-\d{10,}-/, "").slice(0, 255) || "file";
}

/** Key R2 cho file tải lên memory: `agent-memory/<memoryId>-<ms>-<tên an toàn>`. */
export function memoryObjectKey(memoryIdValue: string, safeName: string, ms: number): string {
  return `${MEMORY_R2_FOLDER}/${memoryIdValue}-${ms}-${safeName}`;
}

// ---------- Body / query ----------

/** POST /memory */
export function parseCreateMemory(body: unknown): MemoryCreateInput {
  if (!isObject(body)) return fail("Body phải là JSON object");
  const st = body.status === undefined ? "ACTIVE" : status(body.status);
  if (st === "ARCHIVED") fail("Không tạo memory ở trạng thái ARCHIVED");
  return {
    space: spaceKey(body.space),
    repo: repo(body.repo),
    roles: list(body.roles, "roles", MEMORY_LIMITS.roles, normalizeRole),
    kind: body.kind === undefined ? "NOTE" : kind(body.kind),
    status: st as "ACTIVE" | "DRAFT",
    title: text(body.title, "title", MEMORY_LIMITS.title, true),
    summary: text(body.summary, "summary", MEMORY_LIMITS.summary, false),
    content: text(body.content, "content", MEMORY_LIMITS.content, true),
    tags: list(body.tags, "tags", MEMORY_LIMITS.tags, normalizeTag),
    task: taskCode(body.task),
    supersedes: body.supersedes === undefined || body.supersedes === null || body.supersedes === "" ? null : memoryId(body.supersedes, "supersedes"),
    expiresInDays: days(body.expiresInDays),
    files: fileLinks(body.files),
  };
}

/** PATCH /memory/<id> — chỉ trường có mặt. */
export function parseUpdateMemory(body: unknown): MemoryUpdateInput {
  if (!isObject(body)) return fail("Body phải là JSON object");
  const out: MemoryUpdateInput = {};
  if ("title" in body) out.title = text(body.title, "title", MEMORY_LIMITS.title, true);
  if ("summary" in body) out.summary = text(body.summary, "summary", MEMORY_LIMITS.summary, false);
  if ("content" in body) out.content = text(body.content, "content", MEMORY_LIMITS.content, true);
  if ("tags" in body) out.tags = list(body.tags, "tags", MEMORY_LIMITS.tags, normalizeTag);
  if ("roles" in body) out.roles = list(body.roles, "roles", MEMORY_LIMITS.roles, normalizeRole);
  if ("repo" in body) out.repo = repo(body.repo);
  if ("kind" in body) out.kind = kind(body.kind);
  if ("status" in body) out.status = status(body.status);
  if ("expiresInDays" in body) out.expiresInDays = days(body.expiresInDays);
  if ("space" in body) fail("Không đổi space của memory — tạo mục mới ở space kia");
  if (Object.keys(out).length === 0) fail("Không có trường nào để sửa");
  return out;
}

/** POST /memory/<id>/files (JSON): { url, caption? } hoặc { files: [{ url, caption? }, …] }. */
export function parseMemoryFileLinks(body: unknown): MemoryFileLink[] {
  if (!isObject(body)) return fail("Body phải là JSON object");
  const links = fileLinks(Array.isArray(body.files) ? body.files : [body]);
  if (links.length === 0) fail('Thiếu "url"');
  return links;
}

/** GET /memory?q=&space=&repo=&role=&kind=&tag=&task=&limit=&forTask= */
export function parseSearchMemory(params: URLSearchParams): MemorySearchInput {
  const get = (name: string) => {
    const v = params.get(name);
    return v === null || v.trim() === "" ? null : v.trim();
  };
  const q = get("q");
  if (q !== null && q.length > MEMORY_LIMITS.query) fail(`q dài quá ${MEMORY_LIMITS.query} ký tự`);
  const limitRaw = get("limit");
  const limitNum = limitRaw === null ? SEARCH_LIMIT_DEFAULT : Number(limitRaw);
  if (!Number.isInteger(limitNum) || limitNum < 1) fail("limit phải là số nguyên dương");
  const role = get("role");
  const tag = get("tag");
  return {
    q,
    space: spaceKey(get("space")),
    repo: repo(get("repo")),
    role: role === null ? null : normalizeRole(role) || null,
    kind: get("kind") === null ? null : kind(get("kind")),
    tag: tag === null ? null : normalizeTag(tag) || null,
    task: taskCode(get("task")),
    limit: Math.min(limitNum, SEARCH_LIMIT_MAX),
    forTask: taskCode(get("forTask"), "forTask"),
  };
}

/** GET /memory/context?role=&space=&task= | project= — vai bắt buộc (1 trong 6 vai, "pm" = "po"); task và project không đi cùng nhau. */
export function parseContextParams(params: URLSearchParams): MemoryContextInput {
  const get = (name: string) => {
    const v = params.get(name);
    return v === null || v.trim() === "" ? null : v.trim();
  };
  const role = normalizeRole(get("role") ?? "");
  if (!(AGENT_ROLES as readonly string[]).includes(role)) fail(`role phải là một trong: ${AGENT_ROLES.join(", ")}`);
  const task = taskCode(get("task"));
  const projectRaw = get("project");
  const project = projectRaw === null ? null : memoryId(projectRaw, "project");
  if (task && project) fail("Chỉ truyền task hoặc project, không cả hai");
  return { role: role as AgentRoleName, space: spaceKey(get("space")), task, project };
}
