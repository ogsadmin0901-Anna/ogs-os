// Đọc body JSON của API tạo / sửa task cho bot (POST /api/agent/v1/tasks, PATCH /api/agent/v1/tasks/KEY-12) thành dạng chuẩn:
// bot nói bằng mã / tên / username (space "EXC", loại "Story", người "binh.lt", việc cha "EXC-12", sprint "current"), route đổi sang
// id rồi gọi đúng server action của người (createWorkItem / updateWorkItem). Agent PO (token canPlan) thêm `project` (tạo Epic gắn
// dự án), `targets` (chỉ tiêu Epic phục vụ) và `labels` (nhãn thường). `repos` = key các repo việc đụng tới (agent làm nhiều repo —
// docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md). THUẦN — có test.

import { isAiLabelName } from "@/lib/agent/pipeline";
import { REPO_KEY_RE, REPO_LIMITS, REPO_KINDS, type AgentRepoRow, type RepoKind } from "@/lib/agent/repo-model";
import { PROJECT_TARGETS_MAX } from "@/lib/projects/types";

/** 6 trạng thái (OGS-35). Điều kiện trạng thái đích (PIC / lý do bị chặn / minh chứng) kiểm ở updateWorkItem. */
export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const;
export const TASK_PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Sprint: "current" = sprint tuần này, tên sprint, hoặc null = bỏ khỏi sprint (về Backlog). */
export type SprintRef = { current: true } | { name: string } | null;

/** Trường sửa được. undefined = không đụng; null = xoá giá trị (người được giao, việc cha, sprint, ngày). */
export interface TaskFields {
  title?: string;
  descriptionMarkdown?: string | null;
  type?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee?: string | null;
  /** Username Người phụ trách (người thật, thành viên space); null = bỏ trống. */
  manager?: string | null;
  parent?: string | null;
  sprint?: SprintRef;
  points?: number | null;
  estimate?: number | null;
  deadline?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  /** Nhãn thường (không phải `ai:*`). Tạo: gắn thêm; sửa: thay toàn bộ nhãn thường của việc. */
  labels?: string[];
  /** Id chỉ tiêu của dự án mà Epic phục vụ — thay cả bộ. Chỉ cho Epic gắn dự án. */
  targets?: string[];
  /** Key repo (bảng agent_repo, đang dùng) việc đụng tới — thay cả bộ; [] = bỏ hết (chưa chọn repo — Agent Dev hỏi PO). */
  repos?: string[];
  /** Chỉ khi sửa: "da-bo" = Agent PO bỏ việc mình đề xuất (de-xuat / can-sua — lib/projects/plan-item.ts). Bot không duyệt được. */
  planState?: "da-bo";
}

export interface CreateTaskBody extends TaskFields {
  space: string;
  title: string;
  /** Id dự án: tạo Epic rồi gắn vào dự án (loại mặc định = Epic). */
  project?: string;
}

export class TaskInputError extends Error {}

const ALLOWED = new Set([
  "title", "description", "type", "status", "priority", "assignee", "manager", "parent", "sprint", "points", "estimate", "deadline", "startDate",
  "endDate", "labels", "targets", "repos", "planState",
]);

/** Khớp EPIC_TYPE_NAME (lib/epic-type — file đó đụng db nên không import vào đây). */
const EPIC = "Epic";
export function isEpicTypeName(name: string): boolean {
  return name.trim().toLowerCase() === EPIC.toLowerCase();
}

export const LABELS_MAX = 10;
const LABEL_NAME_MAX = 50;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function text(body: Record<string, unknown>, key: string, max: number): string | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.trim() === "") throw new TaskInputError(`"${key}" phải là chữ, không để trống`);
  if (v.length > max) throw new TaskInputError(`"${key}" tối đa ${max} ký tự`);
  return v.trim();
}

/** Chữ hoặc null (để xoá). Chuỗi rỗng cũng tính là xoá. */
function nullableText(body: Record<string, unknown>, key: string, max: number): string | null | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (v === null || (typeof v === "string" && v.trim() === "")) return null;
  if (typeof v !== "string") throw new TaskInputError(`"${key}" phải là chữ hoặc null`);
  if (v.length > max) throw new TaskInputError(`"${key}" tối đa ${max} ký tự`);
  return v.trim();
}

function oneOf<T extends string>(body: Record<string, unknown>, key: string, values: readonly T[]): T | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  const up = typeof v === "string" ? v.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  const hit = values.find((x) => x === up);
  if (!hit) throw new TaskInputError(`"${key}" phải là một trong: ${values.join(", ")}`);
  return hit;
}

function nullableNumber(body: Record<string, unknown>, key: string, opts: { int?: boolean } = {}): number | null | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100_000 || (opts.int && !Number.isInteger(v))) {
    throw new TaskInputError(`"${key}" phải là số ${opts.int ? "nguyên " : ""}0–100000 hoặc null`);
  }
  return v;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
function nullableDate(body: Record<string, unknown>, key: string): string | null | undefined {
  const v = nullableText(body, key, 10);
  if (v === undefined || v === null) return v;
  if (!YMD.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new TaskInputError(`"${key}" phải dạng YYYY-MM-DD`);
  return v;
}

function sprintRef(body: Record<string, unknown>): SprintRef | undefined {
  const v = nullableText(body, "sprint", 100);
  if (v === undefined) return undefined;
  if (v === null || /^(none|backlog)$/i.test(v)) return null;
  if (/^current$/i.test(v)) return { current: true };
  return { name: v };
}

const TASK_CODE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}$/;
function parentRef(body: Record<string, unknown>): string | null | undefined {
  const v = nullableText(body, "parent", 20);
  if (v === undefined || v === null) return v;
  if (!TASK_CODE.test(v)) throw new TaskInputError(`"parent" phải là mã việc dạng KEY-12`);
  return v.toUpperCase();
}

/** Mảng chữ không trùng, tối đa `max` phần tử; `item` kiểm + chuẩn hoá từng phần tử. */
function uniqueList(body: Record<string, unknown>, key: string, max: number, item: (v: unknown) => string): string[] | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) throw new TaskInputError(`"${key}" phải là mảng`);
  if (v.length > max) throw new TaskInputError(`"${key}" tối đa ${max} phần tử`);
  const list = v.map(item);
  const dup = list.find((x, i) => list.indexOf(x) !== i);
  if (dup !== undefined) throw new TaskInputError(`"${key}" có "${dup}" lặp lại`);
  return list;
}

/** Nhãn thường: 1–50 ký tự, không bắt đầu bằng "ai:" (nhãn dây chuyền chỉ đổi qua POST /state). */
function labelList(body: Record<string, unknown>): string[] | undefined {
  return uniqueList(body, "labels", LABELS_MAX, (v) => {
    const name = typeof v === "string" ? v.trim() : "";
    if (!name || name.length > LABEL_NAME_MAX) throw new TaskInputError(`Mỗi nhãn trong "labels" là chữ 1–${LABEL_NAME_MAX} ký tự`);
    if (isAiLabelName(name)) {
      throw new TaskInputError(`Nhãn "${name}" là nhãn dây chuyền — đổi qua POST /tasks/KEY-12/state, không qua "labels"`);
    }
    return name;
  });
}

function targetList(body: Record<string, unknown>): string[] | undefined {
  return uniqueList(body, "targets", PROJECT_TARGETS_MAX, (v) => {
    if (typeof v !== "string" || !ID.test(v.trim())) throw new TaskInputError(`"targets" là mảng id chỉ tiêu (xem GET /projects/<id>)`);
    return v.trim();
  });
}

// ---------- Repo của việc (work_item.repoKeys) ----------

function describeBad(v: unknown): string {
  return typeof v === "string" ? `"${v.slice(0, REPO_LIMITS.key)}"` : v === null ? "null" : typeof v;
}

/**
 * `repos`: mảng key repo → bỏ khoảng trắng, chữ thường, bỏ trùng (giữ thứ tự), tối đa REPO_LIMITS.perTask; [] = bỏ hết. Chỉ kiểm
 * dạng — key có thật / đang dùng kiểm sau với danh sách repo (unusableRepoKeys). Dùng chung cho API agent và ô Repo trong panel việc.
 */
export function parseRepoKeys(v: unknown): string[] {
  if (!Array.isArray(v)) throw new TaskInputError(`"repos" phải là mảng key repo (xem GET /api/agent/v1/repos); [] = bỏ hết`);
  const bad = v.filter((x) => typeof x !== "string" || !REPO_KEY_RE.test(x.trim().toLowerCase()));
  if (bad.length > 0) throw new TaskInputError(`"repos" có key không hợp lệ: ${bad.slice(0, 5).map(describeBad).join(", ")}`);
  const keys = [...new Set((v as string[]).map((x) => x.trim().toLowerCase()))];
  if (keys.length > REPO_LIMITS.perTask) throw new TaskInputError(`"repos" tối đa ${REPO_LIMITS.perTask} repo`);
  return keys;
}

/** Key không dùng được: không có trong danh sách repo, hoặc repo đã tắt. Giữ thứ tự gửi lên. */
export function unusableRepoKeys(keys: readonly string[], rows: readonly Pick<AgentRepoRow, "key" | "active">[]): string[] {
  const active = new Set(rows.filter((r) => r.active).map((r) => r.key));
  return keys.filter((k) => !active.has(k));
}

/** 1 lựa chọn của ô Repo trong panel việc — chỉ key + tên + loại (không lộ lệnh / biến môi trường cho người không phải ADMIN). */
export interface RepoOption {
  key: string;
  name: string;
  kind: RepoKind;
}

/**
 * Dữ liệu ô Repo: repo đang dùng (rỗng → ẩn ô), repo việc đã chọn (bỏ repo đã tắt / đã xoá). Không còn "mặc định của space" —
 * repo dùng chung, việc chưa chọn repo thì Agent Dev hỏi PO.
 */
export interface RepoPickerView {
  options: RepoOption[];
  selected: string[];
}

export function repoPickerView(rows: readonly AgentRepoRow[], repoKeys: readonly string[]): RepoPickerView {
  const active = rows.filter((r) => r.active);
  if (active.length === 0) return { options: [], selected: [] };
  const known = new Set(active.map((r) => r.key));
  return {
    options: active.map((r) => ({
      key: r.key,
      name: r.name,
      kind: (REPO_KINDS as readonly string[]).includes(r.kind) ? (r.kind as RepoKind) : "other",
    })),
    selected: [...new Set(repoKeys)].filter((k) => known.has(k)),
  };
}

/** Trường chung của tạo / sửa. Key lạ → báo lỗi (tránh bot tưởng đã ghi mà thật ra bị bỏ qua). */
export function parseTaskFields(body: unknown, extraKeys: readonly string[] = []): TaskFields {
  if (!isRecord(body)) throw new TaskInputError("Body phải là object JSON");
  const unknown = Object.keys(body).filter((k) => !ALLOWED.has(k) && !extraKeys.includes(k));
  if (unknown.length > 0) throw new TaskInputError(`Không nhận trường: ${unknown.join(", ")}`);
  const fields: TaskFields = {
    title: text(body, "title", 200),
    descriptionMarkdown: nullableText(body, "description", 200_000),
    type: text(body, "type", 50),
    status: oneOf(body, "status", TASK_STATUSES),
    priority: oneOf(body, "priority", TASK_PRIORITIES),
    assignee: nullableText(body, "assignee", 100),
    manager: nullableText(body, "manager", 100),
    parent: parentRef(body),
    sprint: sprintRef(body),
    points: nullableNumber(body, "points", { int: true }),
    estimate: nullableNumber(body, "estimate"),
    deadline: nullableDate(body, "deadline"),
    startDate: nullableDate(body, "startDate"),
    endDate: nullableDate(body, "endDate"),
    labels: labelList(body),
    targets: targetList(body),
    repos: body.repos === undefined ? undefined : parseRepoKeys(body.repos),
    planState: dropState(body),
  };
  for (const k of Object.keys(fields) as (keyof TaskFields)[]) if (fields[k] === undefined) delete fields[k];
  return fields;
}

/** `project` khi tạo: id dự án → việc tạo ra là Epic (bỏ `type` = Epic; loại khác → lỗi). `targets` chỉ đi cùng `project`. */
function projectRef(body: Record<string, unknown>, fields: TaskFields): string | undefined {
  const v = body.project;
  if (v === undefined) {
    if (fields.targets !== undefined) throw new TaskInputError(`"targets" khi tạo chỉ dùng cùng "project" (Epic gắn dự án)`);
    return undefined;
  }
  if (typeof v !== "string" || !ID.test(v.trim())) throw new TaskInputError(`"project" phải là id dự án (xem GET /projects)`);
  if (fields.type !== undefined && !isEpicTypeName(fields.type)) throw new TaskInputError(`"project" chỉ dùng khi tạo Epic (bỏ "type" hoặc để "Epic")`);
  return v.trim();
}

/** `planState` của PATCH: chỉ "da-bo" (bot không bao giờ duyệt / đặt trạng thái khác). Luật theo trạng thái hiện tại: botPlanStateAfterEdit. */
function dropState(body: Record<string, unknown>): "da-bo" | undefined {
  const v = body.planState;
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.trim() !== "da-bo") {
    throw new TaskInputError(`"planState" chỉ nhận "da-bo" (bỏ việc PO đề xuất) — duyệt là việc của người trên trang dự án`);
  }
  return "da-bo";
}

export function parseCreateTask(body: unknown): CreateTaskBody {
  if (isRecord(body) && body.planState !== undefined) {
    throw new TaskInputError(`Không nhận "planState" khi tạo — việc bot tạo trong dự án tự là "de-xuat" (chờ người duyệt)`);
  }
  const fields = parseTaskFields(body, ["space", "project"]);
  const record = body as Record<string, unknown>;
  const space = text(record, "space", 10);
  if (!space) throw new TaskInputError(`Thiếu "space" (mã space, vd EXC)`);
  if (!fields.title) throw new TaskInputError(`Thiếu "title"`);
  const project = projectRef(record, fields);
  if (project === undefined) return { ...fields, space: space.toUpperCase(), title: fields.title };
  return { ...fields, type: fields.type ?? EPIC, space: space.toUpperCase(), title: fields.title, project };
}

export function parseUpdateTask(body: unknown): TaskFields {
  const fields = parseTaskFields(body);
  if (Object.keys(fields).length === 0) throw new TaskInputError("Không có trường nào để sửa");
  return fields;
}

// ---------- Mục Discovery do Agent PO tạo (POST /tasks { discovery: true }) ----------

export interface CreateDiscoveryBody {
  space: string;
  title: string;
  descriptionMarkdown?: string;
  /** Loại (mặc định Story / loại đề xuất được đầu tiên của space). Không nhận Epic. */
  type?: string;
  /** Id dự án của space mà mục chấm điểm cho (work_item.discoveryProjectId). */
  project?: string;
}

const DISCOVERY_KEYS = new Set(["space", "title", "description", "type", "project", "discovery"]);

/**
 * Mục Discovery (intake PROPOSED) — PO chỉ đề xuất, không tự quyết / xếp việc: chỉ nhận space, title, description, type, project.
 * status / assignee / sprint / parent / … → lỗi nêu đúng tên trường.
 */
export function parseCreateDiscovery(body: unknown): CreateDiscoveryBody {
  if (!isRecord(body)) throw new TaskInputError("Body phải là object JSON");
  const extra = Object.keys(body).filter((k) => !DISCOVERY_KEYS.has(k));
  if (extra.length > 0) {
    throw new TaskInputError(`Mục Discovery chỉ nhận space, title, description, type, project — không nhận: ${extra.join(", ")}`);
  }
  const space = text(body, "space", 10);
  if (!space) throw new TaskInputError(`Thiếu "space" (mã space, vd EXC)`);
  const title = text(body, "title", 200);
  if (!title) throw new TaskInputError(`Thiếu "title"`);
  const type = text(body, "type", 50);
  if (type !== undefined && isEpicTypeName(type)) throw new TaskInputError("Mục Discovery không phải Epic — bỏ \"type\" hoặc dùng Story / Task");
  const description = nullableText(body, "description", 200_000);
  const project = body.project;
  if (project !== undefined && (typeof project !== "string" || !ID.test(project.trim()))) {
    throw new TaskInputError(`"project" phải là id dự án (xem GET /projects)`);
  }
  return {
    space: space.toUpperCase(),
    title,
    ...(description ? { descriptionMarkdown: description } : {}),
    ...(type !== undefined ? { type } : {}),
    ...(typeof project === "string" ? { project: project.trim() } : {}),
  };
}

// ---------- adoptFor: đưa mục Discovery "Làm ngay" vào dự án (Agent PO) ----------

/** Trường PATCH đi được cùng `adoptFor`: spec, Epic cha (của dự án), người làm (bot Dev), hạn, repo. */
export const ADOPT_UPDATE_FIELDS = ["description", "parent", "assignee", "deadline", "repos"] as const;
/** Trường POST (Epic mới trong dự án) đi được cùng `adoptFor`. */
const ADOPT_CREATE_KEYS = new Set(["space", "title", "type", "description", "project", "targets", "adoptFor"]);

function adoptCode(body: Record<string, unknown>): string | undefined {
  const v = body.adoptFor;
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !TASK_CODE.test(v.trim())) throw new TaskInputError(`"adoptFor" phải là mã mục Discovery dạng KEY-12`);
  return v.trim().toUpperCase();
}

/**
 * PATCH /tasks/<code> kèm `adoptFor` (= mã của chính việc): chỉ ADOPT_UPDATE_FIELDS; `parent` / `assignee` không được null (bỏ Epic cha /
 * bỏ người làm không phải là nhận). Không có `adoptFor` → null (đường sửa thường).
 */
export function parseAdoptUpdate(body: unknown, code: string): { adoptFor: string; fields: TaskFields } | null {
  if (!isRecord(body) || body.adoptFor === undefined) return null;
  const adoptFor = adoptCode(body) as string;
  if (adoptFor !== code.trim().toUpperCase()) throw new TaskInputError(`"adoptFor" phải là mã của chính việc đang sửa (${code.toUpperCase()})`);
  const extra = Object.keys(body).filter((k) => k !== "adoptFor" && !(ADOPT_UPDATE_FIELDS as readonly string[]).includes(k));
  if (extra.length > 0) throw new TaskInputError(`Cùng "adoptFor" chỉ sửa ${ADOPT_UPDATE_FIELDS.join(", ")} — không nhận: ${extra.join(", ")}`);
  const fields = parseTaskFields(body, ["adoptFor"]);
  if (Object.keys(fields).length === 0) throw new TaskInputError("Không có trường nào để sửa");
  if (fields.parent === null) throw new TaskInputError(`Cùng "adoptFor", "parent" phải là Epic của dự án (không bỏ trống)`);
  if (fields.assignee === null) throw new TaskInputError(`Cùng "adoptFor", "assignee" phải là bot Dev (không bỏ trống)`);
  return { adoptFor, fields };
}

/** POST /tasks kèm `adoptFor`: Epic mới gắn dự án (`project`), không parent / sprint / người làm… Không có `adoptFor` → null. */
export function parseAdoptCreate(body: unknown): { adoptFor: string; input: CreateTaskBody & { project: string } } | null {
  if (!isRecord(body) || body.adoptFor === undefined) return null;
  const adoptFor = adoptCode(body) as string;
  const extra = Object.keys(body).filter((k) => !ADOPT_CREATE_KEYS.has(k));
  if (extra.length > 0) throw new TaskInputError(`Cùng "adoptFor" khi tạo chỉ nhận ${[...ADOPT_CREATE_KEYS].join(", ")} — không nhận: ${extra.join(", ")}`);
  const input = parseCreateTask(Object.fromEntries(Object.entries(body).filter(([k]) => k !== "adoptFor")));
  if (input.project === undefined) throw new TaskInputError(`"adoptFor" khi tạo chỉ dùng cho Epic mới gắn dự án — gửi kèm "project"`);
  return { adoptFor, input: { ...input, project: input.project } };
}
