// Các bước của 1 quy trình agent (docs/superpowers/specs/2026-11-18-agent-workflow-editor-design.md, mục "Mô hình bước" + bản linh hoạt
// docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 3). THUẦN — dùng được cả server lẫn client, có test
// (workflow-model.test.ts). Bộ chạy arena-agent chép kiểu dữ liệu của file này. Quy trình có tên + việc chọn quy trình nào:
// workflow-choice-model.ts. Bước kế / cạnh được đi / /pending / sơ đồ: workflow-flow-model.ts.
//
// `steps` (jsonb) BẢN 2: `{ v: 2, list: [...] }` — danh sách CÓ THỨ TỰ gồm 7 bước dựng sẵn (spec → code → khúc Kiểm & duyệt: review /
// uiux / tester / approve → merge; mỗi bước đúng 1 lần, tắt được, không xoá được) + tối đa 8 bước TỰ THÊM (`c_xxxx`, kind agent / human).
// Bản cũ (object 7 khoá, thứ tự cố định) vẫn đọc được: readStoredSteps đổi thành bản 2 đúng thứ tự cũ, người làm mặc định → hành vi y
// như cũ. Ghi luôn bản 2. Đọc bước dựng sẵn: builtin(steps, "review") — không đọc thẳng steps.<khoá> (sai là lỗi biên dịch).
// uiux / tester có thêm `mode`: po = PO / Dev chọn từng việc như cũ (mặc định), on = luôn chạy, off = luôn bỏ (= enabled false).

import type { RunChecks } from "@/lib/agent/run-checks-model";

export const WORKFLOW_STEP_KEYS = ["spec", "code", "review", "uiux", "tester", "approve", "merge"] as const;
export type WorkflowStepKey = (typeof WORKFLOW_STEP_KEYS)[number];

/** Bước có chế độ 3 lựa chọn (Để agent chọn · Luôn chạy · Luôn bỏ). */
export const MODE_STEPS = ["uiux", "tester"] as const;
export type ModeStepKey = (typeof MODE_STEPS)[number];
export const STEP_MODES = ["po", "on", "off"] as const;
export type StepMode = (typeof STEP_MODES)[number];

/** Vai agent kiểm — bước dựng sẵn review / uiux / tester, và kiểu agent của bước agent tự thêm (quyết định công cụ của bot). */
export const CHECK_ROLES = ["review", "uiux", "tester"] as const;
export type CheckRole = (typeof CHECK_ROLES)[number];
export const CHECK_ROLE_LABEL: Record<CheckRole, string> = { review: "Agent Review", uiux: "Agent UI/UX", tester: "Agent Tester" };

export type CustomKind = "agent" | "human";
export type StepKind = "builtin" | CustomKind;

/**
 * Ai làm bước. Bước agent (review / uiux / tester dựng sẵn + agent tự thêm): `botId` null = bot nào đúng vai cũng được (như cũ); `role`
 * CHỈ ở bước agent tự thêm (bước dựng sẵn dùng vai của chính nó). Bước người (approve + người tự thêm): `personId` null = "Người phụ
 * trách việc" (luật canApproveCode). spec / code / merge không có ô này.
 */
export interface StepDoer {
  role?: CheckRole;
  botId?: string | null;
  personId?: string | null;
}

/** 1 bước trong `list`. Bước dựng sẵn: id = khoá cũ, không có kind / title. Bước tự thêm: id `c_` + 4–8 [a-z0-9], kind, title. */
export interface WorkflowStepEntry {
  id: string;
  kind?: CustomKind;
  title?: string;
  enabled: boolean;
  /** Chỉ uiux / tester. */
  mode?: StepMode;
  instructions: string;
  doer?: StepDoer;
}

/** Bước dựng sẵn (id là 1 trong 7 khoá cũ). */
export interface BuiltinStep extends WorkflowStepEntry {
  id: WorkflowStepKey;
}

export interface WorkflowSteps {
  v: 2;
  list: WorkflowStepEntry[];
}

/** Loại việc có quy trình mặc định riêng (defaultFor); "*" = mặc định cho loại khác (và cho loại chưa có mặc định). */
export const WORKFLOW_TYPES = ["Story", "Task", "Bug", "Subtask", "*"] as const;
export type WorkflowType = (typeof WORKFLOW_TYPES)[number];
export const DEFAULT_WORKFLOW_TYPE: WorkflowType = "*";

export const WORKFLOW_TYPE_LABEL: Record<WorkflowType, string> = {
  Story: "Story",
  Task: "Task",
  Bug: "Bug",
  Subtask: "Subtask",
  "*": "Loại khác",
};

export const INSTRUCTIONS_MAX = 4000;
/** Ghi chú mỗi lần lưu (lịch sử). */
export const WORKFLOW_NOTE_MAX = 500;
/** Tối đa bước tự thêm / tổng số bước (owner duyệt 2026-11-20). */
export const CUSTOM_STEPS_MAX = 8;
export const TOTAL_STEPS_MAX = 15;
export const STEP_TITLE_MAX = 60;
export const CUSTOM_ID_RE = /^c_[a-z0-9]{4,8}$/;
const PERSON_ID_RE = /^[A-Za-z0-9_-]{1,30}$/;

/** Tên bước + ai làm — chữ trên sơ đồ / panel. */
export const STEP_META: Record<WorkflowStepKey, { title: string; doer: string; hint: string }> = {
  spec: { title: "Viết yêu cầu", doer: "Agent PO", hint: "PO đọc việc, hỏi người liên quan, viết yêu cầu cho Dev." },
  code: { title: "Code", doer: "Agent Dev", hint: "Dev viết code theo yêu cầu, mở PR." },
  review: { title: "Soát code", doer: "Agent Review", hint: "Đọc code Dev viết, chưa ổn thì trả về Dev." },
  uiux: { title: "Kiểm giao diện", doer: "Agent UI/UX", hint: "Mở bản chạy thử, so giao diện với yêu cầu." },
  tester: { title: "Kiểm thử", doer: "Agent Tester", hint: "Chạy thử các tình huống, lỗi thì trả về Dev." },
  approve: { title: "Người duyệt code", doer: "Người phụ trách", hint: "Người phụ trách bấm Duyệt code hoặc Góp ý." },
  merge: { title: "Gộp code", doer: "Agent Dev", hint: "Dev gộp nhánh vào nhánh dev của từng repo." },
};

export const MODE_LABEL: Record<StepMode, string> = { po: "Để agent chọn", on: "Luôn chạy", off: "Luôn bỏ" };

/** Chữ "Ai làm" mặc định của bước người (personId null). */
export const ITEM_MANAGER_DOER = "Người phụ trách việc";
/** Chữ "Ai làm" mặc định của bước agent (botId null). */
export const ANY_BOT_DOER = "Bot nào cũng được";

export const isModeStep = (key: string): key is ModeStepKey => (MODE_STEPS as readonly string[]).includes(key);
export const isBuiltinKey = (id: string): id is WorkflowStepKey => (WORKFLOW_STEP_KEYS as readonly string[]).includes(id);
export const isCheckRole = (v: unknown): v is CheckRole => typeof v === "string" && (CHECK_ROLES as readonly string[]).includes(v);
export const isBuiltinStep = (e: WorkflowStepEntry): e is BuiltinStep => e.kind === undefined && isBuiltinKey(e.id);
/** Bước dựng sẵn có ô "Ai làm" là bot (review / uiux / tester). */
const isBotDoerKey = (key: WorkflowStepKey): key is CheckRole => isCheckRole(key);

export function stepKindOf(e: WorkflowStepEntry): StepKind {
  return e.kind ?? "builtin";
}

/** Tên hiện của bước: bước dựng sẵn theo STEP_META, bước tự thêm theo title. */
export function stepTitleOf(e: WorkflowStepEntry): string {
  return isBuiltinKey(e.id) && e.kind === undefined ? STEP_META[e.id].title : (e.title ?? e.id);
}

/** Vai agent làm bước (bước agent dựng sẵn / tự thêm); bước khác → null. */
export function stepRoleOf(e: WorkflowStepEntry): CheckRole | null {
  if (e.kind === "agent") return e.doer?.role ?? null;
  return e.kind === undefined && isCheckRole(e.id) ? e.id : null;
}

/** Bước là bước NGƯỜI (approve + người tự thêm). */
export function isPersonStep(e: WorkflowStepEntry): boolean {
  return e.kind === "human" || (e.kind === undefined && e.id === "approve");
}

// ---------- Dựng bước ----------

/** Người làm mặc định của bước dựng sẵn (bước không có ô → undefined). */
function defaultBuiltinDoer(key: WorkflowStepKey): StepDoer | undefined {
  if (isBotDoerKey(key)) return { botId: null };
  if (key === "approve") return { personId: null };
  return undefined;
}

/** Bước dựng sẵn — thứ tự khoá cố định (so JSON giữa 2 bản được). */
function builtinEntry(key: WorkflowStepKey, enabled: boolean, mode: StepMode | undefined, instructions: string, doer?: StepDoer): BuiltinStep {
  const d = doer ?? defaultBuiltinDoer(key);
  return {
    id: key,
    enabled,
    ...(isModeStep(key) ? { mode: mode ?? (enabled ? "po" : "off") } : {}),
    instructions,
    ...(d ? { doer: d } : {}),
  };
}

function customEntry(id: string, kind: CustomKind, title: string, enabled: boolean, instructions: string, doer: StepDoer): WorkflowStepEntry {
  return { id, kind, title, enabled, instructions, doer };
}

export function defaultSteps(): WorkflowSteps {
  return { v: 2, list: WORKFLOW_STEP_KEYS.map((key) => builtinEntry(key, true, undefined, "")) };
}

export function isDefaultSteps(steps: WorkflowSteps): boolean {
  return JSON.stringify(steps) === JSON.stringify(defaultSteps());
}

/** Bước dựng sẵn `key` của quy trình (luôn có — readStoredSteps / parseWorkflowSteps bảo đảm đủ 7 bước). */
export function builtin(steps: WorkflowSteps, key: WorkflowStepKey): BuiltinStep {
  const found = steps.list.find((e): e is BuiltinStep => e.kind === undefined && e.id === key);
  return found ?? builtinEntry(key, true, undefined, "");
}

/** Bản sao quy trình với bước dựng sẵn `key` đổi theo `patch` (giữ vị trí). Bật / tắt uiux / tester đồng bộ mode. */
export function patchBuiltin(steps: WorkflowSteps, key: WorkflowStepKey, patch: Partial<Omit<BuiltinStep, "id">>): WorkflowSteps {
  return {
    v: 2,
    list: steps.list.map((e) => {
      if (e.kind !== undefined || e.id !== key) return e;
      const merged = { ...e, ...patch };
      const mode = isModeStep(key) ? (patch.mode ?? (patch.enabled !== undefined ? (patch.enabled ? "po" : "off") : merged.mode)) : undefined;
      const enabled = isModeStep(key) && mode ? mode !== "off" : merged.enabled;
      return builtinEntry(key, enabled, mode, merged.instructions, merged.doer);
    }),
  };
}

/** Các bước tự thêm. */
export function customSteps(steps: WorkflowSteps): WorkflowStepEntry[] {
  return steps.list.filter((e) => e.kind !== undefined);
}

/** Bản 7 bước kiểu cũ `{ spec: { enabled, mode?, instructions }, … }` — GET /workflows `steps` (bộ chạy cũ đọc). */
export type LegacyStepsRecord = Record<WorkflowStepKey, { enabled: boolean; mode?: StepMode; instructions: string }>;

export function legacyStepsRecord(steps: WorkflowSteps): LegacyStepsRecord {
  const out = {} as LegacyStepsRecord;
  for (const key of WORKFLOW_STEP_KEYS) {
    const b = builtin(steps, key);
    out[key] = { enabled: b.enabled, ...(b.mode ? { mode: b.mode } : {}), instructions: b.instructions };
  }
  return out;
}

export function parseWorkflowType(v: unknown): WorkflowType | null {
  return typeof v === "string" && (WORKFLOW_TYPES as readonly string[]).includes(v) ? (v as WorkflowType) : null;
}

const TYPE_ALIASES: Record<Exclude<WorkflowType, "*" | "Subtask">, readonly string[]> = {
  Story: ["Story", "User Story"],
  Task: ["Task"],
  Bug: ["Bug"],
};

/** Tên loại việc (work_item_type.name) khớp 1 loại quy trình — truy vấn so không phân biệt hoa thường. Subtask / * → []. */
export function typeNamesFor(type: WorkflowType): string[] {
  return type === "*" || type === "Subtask" ? [] : [...TYPE_ALIASES[type]];
}

/** Loại quy trình của 1 việc: subtask → Subtask; Story / User Story / Task / Bug theo tên loại; còn lại (Epic, Deal…) → "*". */
export function workflowTypeOf(typeName: string | null | undefined, isSubtask: boolean): WorkflowType {
  if (isSubtask) return "Subtask";
  const name = (typeName ?? "").trim().toLowerCase();
  for (const [type, aliases] of Object.entries(TYPE_ALIASES)) {
    if (aliases.some((a) => a.toLowerCase() === name)) return type as WorkflowType;
  }
  return "*";
}

// ---------- Kiểm steps JSON ----------

export type ParsedSteps = { ok: true; steps: WorkflowSteps } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Tên bước tự thêm gọn: bỏ khoảng trắng thừa. */
export const normalizeStepTitle = (title: string): string => title.trim().replace(/\s+/g, " ");
const titleKey = (title: string) => normalizeStepTitle(title).toLocaleLowerCase("vi");

function parseId(v: unknown): string | null | undefined {
  if (v === null) return null;
  return typeof v === "string" && PERSON_ID_RE.test(v) ? v : undefined;
}

/** Ô "Ai làm" của bước dựng sẵn: review / uiux / tester `{ botId }`, approve `{ personId }`, spec / code / merge không có. */
function parseBuiltinDoer(key: WorkflowStepKey, raw: unknown, title: string): StepDoer | undefined | string {
  if (raw === undefined) return defaultBuiltinDoer(key);
  if (!isBotDoerKey(key) && key !== "approve") return `Bước "${title}" không đổi được người làm`;
  if (!isRecord(raw)) return `Bước "${title}": người làm không hợp lệ`;
  const field = isBotDoerKey(key) ? "botId" : "personId";
  const extra = Object.keys(raw).find((k) => k !== field);
  if (extra) return `Bước "${title}": người làm có trường lạ "${extra}"`;
  const id = parseId(raw[field] ?? null);
  if (id === undefined) return `Bước "${title}": người làm không hợp lệ`;
  return isBotDoerKey(key) ? { botId: id } : { personId: id };
}

function parseMode(key: WorkflowStepKey, raw: Record<string, unknown>, title: string): { mode: StepMode | undefined } | string {
  if (!isModeStep(key)) return { mode: undefined };
  if (raw.mode === undefined) return { mode: raw.enabled === true ? "po" : "off" };
  if (typeof raw.mode !== "string" || !(STEP_MODES as readonly string[]).includes(raw.mode)) return `Bước "${title}": chế độ không hợp lệ`;
  const mode = raw.mode as StepMode;
  if (raw.enabled !== (mode !== "off")) return `Bước "${title}": bật / tắt không khớp chế độ`;
  return { mode };
}

function parseCommon(raw: Record<string, unknown>, title: string): { enabled: boolean; instructions: string } | string {
  if (typeof raw.enabled !== "boolean") return `Bước "${title}": bật / tắt không hợp lệ`;
  if (typeof raw.instructions !== "string") return `Bước "${title}": hướng dẫn không hợp lệ`;
  const instructions = raw.instructions.trim();
  if (instructions.length > INSTRUCTIONS_MAX) return `Bước "${title}": hướng dẫn tối đa ${INSTRUCTIONS_MAX} ký tự`;
  return { enabled: raw.enabled, instructions };
}

/** 1 bước dựng sẵn (bản cũ: không có `id`; bản 2: có `id` = key). */
function parseBuiltin(key: WorkflowStepKey, raw: unknown, withId: boolean): BuiltinStep | string {
  const title = STEP_META[key].title;
  if (!isRecord(raw)) return `Bước "${title}" không hợp lệ`;
  const allowed = [
    ...(withId ? ["id"] : []),
    "enabled",
    "instructions",
    ...(isModeStep(key) ? ["mode"] : []),
    ...(withId && (isBotDoerKey(key) || key === "approve") ? ["doer"] : []),
  ];
  const extra = Object.keys(raw).find((k) => !allowed.includes(k));
  if (extra) return extra === "doer" ? `Bước "${title}" không đổi được người làm` : `Bước "${title}" có trường lạ "${extra}"`;
  const common = parseCommon(raw, title);
  if (typeof common === "string") return common;
  const mode = parseMode(key, raw, title);
  if (typeof mode === "string") return mode;
  const doer = parseBuiltinDoer(key, raw.doer, title);
  if (typeof doer === "string") return doer;
  return builtinEntry(key, common.enabled, mode.mode, common.instructions, doer);
}

/** 1 bước tự thêm. */
function parseCustom(raw: Record<string, unknown>): WorkflowStepEntry | string {
  const id = raw.id as string;
  const rawTitle = typeof raw.title === "string" ? normalizeStepTitle(raw.title) : "";
  const label = rawTitle || "bước tự thêm";
  const extra = Object.keys(raw).find((k) => !["id", "kind", "title", "enabled", "instructions", "doer"].includes(k));
  if (extra) return `Bước "${label}" có trường lạ "${extra}"`;
  if (raw.kind !== "agent" && raw.kind !== "human") return `Bước "${label}": chọn ai làm (agent hay người)`;
  if (typeof raw.title !== "string" || rawTitle === "") return "Bước tự thêm cần có tên";
  if (rawTitle.length > STEP_TITLE_MAX) return `Tên bước tối đa ${STEP_TITLE_MAX} ký tự`;
  const common = parseCommon(raw, rawTitle);
  if (typeof common === "string") return common;
  const doerRaw = raw.doer ?? (raw.kind === "human" ? { personId: null } : undefined);
  if (!isRecord(doerRaw)) return `Bước "${rawTitle}": chọn kiểu agent làm bước này`;
  if (raw.kind === "agent") {
    const extraDoer = Object.keys(doerRaw).find((k) => k !== "role" && k !== "botId");
    if (extraDoer) return `Bước "${rawTitle}": người làm có trường lạ "${extraDoer}"`;
    if (!isCheckRole(doerRaw.role)) return `Bước "${rawTitle}": chọn kiểu agent (Agent Review / Agent UI/UX / Agent Tester)`;
    const botId = parseId(doerRaw.botId ?? null);
    if (botId === undefined) return `Bước "${rawTitle}": bot không hợp lệ`;
    return customEntry(id, "agent", rawTitle, common.enabled, common.instructions, { role: doerRaw.role, botId });
  }
  const extraDoer = Object.keys(doerRaw).find((k) => k !== "personId");
  if (extraDoer) return `Bước "${rawTitle}": người làm có trường lạ "${extraDoer}"`;
  const personId = parseId(doerRaw.personId ?? null);
  if (personId === undefined) return `Bước "${rawTitle}": người làm không hợp lệ`;
  return customEntry(id, "human", rawTitle, common.enabled, common.instructions, { personId });
}

/** 1 phần tử của `list` bản 2. */
function parseEntry(raw: unknown): WorkflowStepEntry | string {
  if (!isRecord(raw) || typeof raw.id !== "string") return "Có bước không hợp lệ — tải lại trang";
  if (isBuiltinKey(raw.id) && raw.kind === undefined) return parseBuiltin(raw.id, raw, true);
  if (!CUSTOM_ID_RE.test(raw.id)) return "Có bước không hợp lệ — tải lại trang";
  return parseCustom(raw);
}

/**
 * Luật THỨ TỰ (mục 3.2): đủ 7 bước dựng sẵn mỗi bước 1 lần; ≤ 8 bước tự thêm, tổng ≤ 15; spec đầu, code thứ 2; sau merge chỉ bước người
 * tự thêm (bước agent tự thêm vì thế chỉ ở khúc Kiểm & duyệt). null = ổn.
 */
export function orderProblem(list: readonly WorkflowStepEntry[]): string | null {
  for (const key of WORKFLOW_STEP_KEYS) {
    const n = list.filter((e) => e.kind === undefined && e.id === key).length;
    if (n === 0) return `Thiếu bước "${STEP_META[key].title}"`;
    if (n > 1) return `Bước "${STEP_META[key].title}" có 2 lần`;
  }
  const customs = list.filter((e) => e.kind !== undefined);
  if (new Set(customs.map((e) => e.id)).size !== customs.length) return "Có 2 bước tự thêm trùng nhau — tải lại trang";
  if (customs.length > CUSTOM_STEPS_MAX) return `Tối đa ${CUSTOM_STEPS_MAX} bước tự thêm`;
  if (list.length > TOTAL_STEPS_MAX) return `Quy trình tối đa ${TOTAL_STEPS_MAX} bước`;
  if (list[0]?.id !== "spec" || list[1]?.id !== "code") return `"${STEP_META.spec.title}" phải là bước đầu, "${STEP_META.code.title}" là bước thứ 2`;
  const mergeAt = list.findIndex((e) => e.kind === undefined && e.id === "merge");
  const afterMerge = list.slice(mergeAt + 1).find((e) => e.kind !== "human");
  if (afterMerge) {
    return afterMerge.kind === "agent"
      ? `Bước agent "${stepTitleOf(afterMerge)}" phải nằm trước "${STEP_META.merge.title}" (cần nhánh code để kiểm)`
      : `Bước "${stepTitleOf(afterMerge)}" phải nằm trước "${STEP_META.merge.title}"`;
  }
  return null;
}

/** Tên bước tự thêm không trùng nhau / không trùng tên bước dựng sẵn (không phân biệt hoa thường). */
function titleProblem(list: readonly WorkflowStepEntry[]): string | null {
  const taken = new Set(WORKFLOW_STEP_KEYS.map((k) => titleKey(STEP_META[k].title)));
  for (const e of list) {
    if (e.kind === undefined) continue;
    const key = titleKey(e.title ?? "");
    if (taken.has(key)) return `Đã có bước tên "${e.title}" — đặt tên khác`;
    taken.add(key);
  }
  return null;
}

/** Bản cũ: object 7 khoá → bản 2 đúng thứ tự cũ. `strict` = lỗi khi thiếu / sai; dễ dãi = bước hỏng → mặc định của bước. */
function fromLegacy(raw: Record<string, unknown>, strict: boolean): ParsedSteps {
  if (strict) {
    const extra = Object.keys(raw).find((k) => !isBuiltinKey(k));
    if (extra) return { ok: false, error: `Bước lạ "${extra}"` };
  }
  const list: WorkflowStepEntry[] = [];
  for (const key of WORKFLOW_STEP_KEYS) {
    if (strict && !(key in raw)) return { ok: false, error: `Thiếu bước "${STEP_META[key].title}"` };
    const step = parseBuiltin(key, raw[key], false);
    if (typeof step === "string") {
      if (strict) return { ok: false, error: step };
      list.push(builtinEntry(key, true, undefined, ""));
    } else list.push(step);
  }
  return { ok: true, steps: { v: 2, list } };
}

/**
 * Kiểm CHẶT trước khi lưu: bản 2 `{ v: 2, list }` (hoặc bản cũ 7 khoá — đổi sang bản 2), mọi bước đúng kiểu, hướng dẫn ≤ 4000 ký tự
 * (sau khi bỏ khoảng trắng hai đầu), luật thứ tự + tên (mục 3.2). Người làm là bot / người còn hoạt động: doerProblem (cần dữ liệu DB).
 */
export function parseWorkflowSteps(raw: unknown): ParsedSteps {
  if (!isRecord(raw)) return { ok: false, error: "Quy trình không hợp lệ" };
  if (!("list" in raw)) return fromLegacy(raw, true);
  const extra = Object.keys(raw).find((k) => k !== "v" && k !== "list");
  if (extra || (raw.v !== undefined && raw.v !== 2) || !Array.isArray(raw.list)) return { ok: false, error: "Quy trình không hợp lệ — tải lại trang" };
  const list: WorkflowStepEntry[] = [];
  for (const item of raw.list) {
    const entry = parseEntry(item);
    if (typeof entry === "string") return { ok: false, error: entry };
    list.push(entry);
  }
  const problem = orderProblem(list) ?? titleProblem(list);
  return problem ? { ok: false, error: problem } : { ok: true, steps: { v: 2, list } };
}

/**
 * Sửa bản 2 hỏng (chỉ khi dữ liệu bị sửa tay — bản lưu luôn qua parseWorkflowSteps): spec, code, các bước trước merge (giữ thứ tự),
 * bước dựng sẵn còn thiếu, merge, rồi bước người sau merge; bỏ bước tự thêm vượt trần.
 */
function repairList(entries: readonly WorkflowStepEntry[]): WorkflowStepEntry[] {
  const first = (key: WorkflowStepKey) => entries.find((e) => e.kind === undefined && e.id === key) ?? builtinEntry(key, true, undefined, "");
  const mergeAt = entries.findIndex((e) => e.kind === undefined && e.id === "merge");
  const fixed = new Set<string>(["spec", "code", "merge"]);
  const middle = entries.filter((e, i) => !(e.kind === undefined && fixed.has(e.id)) && (mergeAt < 0 || i < mergeAt || e.kind !== "human"));
  const after = mergeAt < 0 ? [] : entries.filter((e, i) => i > mergeAt && e.kind === "human");
  const missing = (["review", "uiux", "tester", "approve"] as const).filter((k) => !middle.some((e) => e.kind === undefined && e.id === k));
  let customs = 0;
  const capped = (e: WorkflowStepEntry) => e.kind === undefined || ++customs <= CUSTOM_STEPS_MAX;
  return [first("spec"), first("code"), ...middle.filter(capped), ...missing.map((k) => builtinEntry(k, true, undefined, "")), first("merge"), ...after.filter(capped)];
}

/** Đọc bản đã lưu (jsonb) — dễ dãi: bản cũ hay bản 2, bước hỏng → mặc định của bước đó / bỏ bước tự thêm hỏng, không bao giờ lỗi. */
export function readStoredSteps(raw: unknown): WorkflowSteps {
  if (!isRecord(raw)) return defaultSteps();
  if (!Array.isArray(raw.list)) {
    const legacy = fromLegacy(raw, false);
    return legacy.ok ? legacy.steps : defaultSteps();
  }
  const seen = new Set<string>();
  const entries: WorkflowStepEntry[] = [];
  for (const item of raw.list) {
    const entry = parseEntry(item);
    if (typeof entry === "string" || seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return { v: 2, list: orderProblem(entries) === null ? entries : repairList(entries) };
}

// ---------- Người làm bước: bot / người còn hoạt động; ai được đổi ----------

/** Danh bạ người làm (server nạp — lib/agent/step-doers.ts). */
export interface DoerDirectory {
  /** Bot đang hoạt động (chưa khoá, có token còn hiệu lực) → vai theo hồ sơ vai mới nhất + tên. */
  bots: ReadonlyMap<string, { name: string; role: string | null }>;
  /** Người thật chưa khoá (không phải bot / tài khoản hệ thống). */
  people: ReadonlyMap<string, { name: string }>;
}

/**
 * Bước cùng id VÀ cùng loại ở bản khác (bước tự thêm đổi kind dưới cùng id = xoá bước cũ + thêm bước mới — không để đổi loại mà lọt
 * luật người làm).
 */
const sameStep = (steps: WorkflowSteps, e: Pick<WorkflowStepEntry, "id" | "kind">) => steps.list.find((x) => x.id === e.id && x.kind === e.kind);

/**
 * Người làm MỚI đặt (khác bản đang lưu `prev`) phải còn hoạt động: bot đúng vai (hồ sơ vai mới nhất), người thật chưa khoá. Người làm
 * không đổi thì không kiểm lại (bị khoá sau đó → rơi về người phụ trách, màn sửa cảnh báo — không chặn lưu phần khác). null = ổn.
 */
export function doerProblem(prev: WorkflowSteps | null, next: WorkflowSteps, dir: DoerDirectory): string | null {
  for (const e of next.list) {
    const before = prev ? sameStep(prev, e) : undefined;
    const title = stepTitleOf(e);
    const botId = e.doer?.botId ?? null;
    if (botId && botId !== (before?.doer?.botId ?? null)) {
      const role = stepRoleOf(e);
      const bot = dir.bots.get(botId);
      if (!bot || !role || bot.role !== role) {
        return `Bước "${title}": bot đã chọn không còn hoạt động hoặc không phải ${role ? CHECK_ROLE_LABEL[role] : "agent kiểm"} — chọn bot khác`;
      }
    }
    // Bước agent tự thêm đổi kiểu agent mà vẫn giữ bot cũ → bot phải đúng vai mới.
    if (botId && e.kind === "agent" && before?.kind === "agent" && before.doer?.role !== e.doer?.role && dir.bots.get(botId)?.role !== e.doer?.role) {
      return `Bước "${title}": bot đã chọn không phải ${e.doer?.role ? CHECK_ROLE_LABEL[e.doer.role] : "agent kiểm"} — chọn bot khác`;
    }
    const personId = e.doer?.personId ?? null;
    if (personId && personId !== (before?.doer?.personId ?? null) && !dir.people.has(personId)) {
      return `Bước "${title}": người đã chọn không còn làm việc (đã khoá) — chọn người khác`;
    }
  }
  return null;
}

/**
 * Owner Q2: CHỈ admin hệ thống đặt / đổi / bỏ người làm của "Người duyệt code" và của bước NGƯỜI tự thêm. Trả tên các bước mà bản `next`
 * (so với bản đang lưu `prev`): đổi personId (bước mới có personId cũng tính); hoặc XOÁ / TẮT 1 bước người đang bật có người được chỉ
 * định (kể cả tắt "Người duyệt code" đang chỉ định người — không thì bỏ được người duyệt bằng cách tắt bước). [] = không đụng.
 */
export function adminOnlyDoerChanges(prev: WorkflowSteps | null, next: WorkflowSteps): string[] {
  const personOf = (e: WorkflowStepEntry | undefined) => e?.doer?.personId ?? null;
  const changed = next.list.filter((e) => isPersonStep(e) && personOf(e) !== personOf(prev ? sameStep(prev, e) : undefined));
  // Bước người đang bật có người được chỉ định mà bản mới không còn đúng bước người đó, đang bật, cùng người (xoá / tắt / đổi loại).
  const dropped = (prev?.list ?? []).filter((e) => {
    if (!isPersonStep(e) || !e.enabled || personOf(e) === null) return false;
    const now = sameStep(next, e);
    return !now || !isPersonStep(now) || !now.enabled || personOf(now) !== personOf(e);
  });
  return [...new Set([...changed, ...dropped].map(stepTitleOf))];
}

/** Bước NGƯỜI có người làm đổi (để gửi lại thông báo cho người mới — việc đang chờ bước đó). */
export function changedPersonSteps(prev: WorkflowSteps, next: WorkflowSteps): string[] {
  return next.list
    .filter((e) => e.kind === "human" && e.enabled && (e.doer?.personId ?? null) !== (sameStep(prev, e)?.doer?.personId ?? null))
    .map((e) => e.id);
}

/** Bước tự thêm đang bật ở bản cũ mà bản mới xoá / tắt — việc đang đứng ở đó phải đẩy sang bước kế (mục 3.4). */
export function droppedCustomSteps(prev: WorkflowSteps, next: WorkflowSteps): WorkflowStepEntry[] {
  return prev.list.filter((e) => e.kind !== undefined && e.enabled && !next.list.some((n) => n.id === e.id && n.kind === e.kind && n.enabled));
}

/** Sinh id bước tự thêm (`c_` + 6 ký tự) không trùng bước đang có. `random` thay được khi test. */
export function newCustomStepId(steps: WorkflowSteps, random: () => number = Math.random): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (;;) {
    let id = "c_";
    for (let i = 0; i < 6; i++) id += alphabet[Math.floor(random() * alphabet.length) % alphabet.length];
    if (!steps.list.some((e) => e.id === id)) return id;
  }
}

/**
 * Dời bước `id` 1 chỗ trong khúc của nó (`-1` = Lùi, `1` = Tiến): khúc Kiểm & duyệt (giữa Code và Gộp code) hoặc khúc Sau khi gộp (sau
 * Gộp code — chỉ bước người). spec / code / merge đứng yên. Không dời được → trả nguyên bản.
 */
export function moveStep(steps: WorkflowSteps, id: string, dir: -1 | 1): WorkflowSteps {
  const list = steps.list;
  const at = list.findIndex((e) => e.id === id);
  const target = at + dir;
  const fixed = (e: WorkflowStepEntry | undefined) => !e || (e.kind === undefined && (e.id === "spec" || e.id === "code" || e.id === "merge"));
  if (at < 0 || fixed(list[at]) || fixed(list[target])) return steps;
  const next = [...list];
  [next[at], next[target]] = [next[target], next[at]];
  return { v: 2, list: next };
}

/** Bản sao quy trình với bước `id` thay bằng `entry` (giữ vị trí). */
export function replaceStep(steps: WorkflowSteps, id: string, entry: WorkflowStepEntry): WorkflowSteps {
  return { v: 2, list: steps.list.map((e) => (e.id === id ? entry : e)) };
}

/** Bản sao quy trình có thêm `entry` ở vị trí `index` (0 = đầu). */
export function insertStep(steps: WorkflowSteps, index: number, entry: WorkflowStepEntry): WorkflowSteps {
  return { v: 2, list: [...steps.list.slice(0, index), entry, ...steps.list.slice(index)] };
}

/** Bản sao quy trình bỏ bước tự thêm `id` (bước dựng sẵn không xoá được — chỉ tắt). */
export function removeStep(steps: WorkflowSteps, id: string): WorkflowSteps {
  return { v: 2, list: steps.list.filter((e) => e.id !== id || e.kind === undefined) };
}

/** Chỗ thêm bước được: sau mỗi bước khúc Kiểm & duyệt (sau Code tới trước Gộp code), và sau Gộp code / bước người sau gộp. */
export function canInsertAfter(steps: WorkflowSteps, index: number): boolean {
  const codeAt = steps.list.findIndex((e) => e.kind === undefined && e.id === "code");
  return index >= codeAt && index < steps.list.length && customSteps(steps).length < CUSTOM_STEPS_MAX && steps.list.length < TOTAL_STEPS_MAX;
}

/** Vị trí `index` (chỗ chèn) nằm sau Gộp code → chỉ thêm được bước người. */
export function isAfterMerge(steps: WorkflowSteps, index: number): boolean {
  return index > steps.list.findIndex((e) => e.kind === undefined && e.id === "merge");
}

/**
 * Chữ "Ai làm" trên thẻ bước: "Agent Review · bot-review-2", "Chờ Bình", "Chờ người phụ trách việc", "Agent PO" (bước dựng sẵn không
 * có ô). `names` = id → tên bot / người.
 */
export function stepDoerText(e: WorkflowStepEntry, names: Readonly<Record<string, string>>): string {
  const role = stepRoleOf(e);
  if (role) {
    const bot = e.doer?.botId ? (names[e.doer.botId] ?? "bot đã chọn") : null;
    return bot ? `${CHECK_ROLE_LABEL[role]} · ${bot}` : CHECK_ROLE_LABEL[role];
  }
  if (isPersonStep(e)) {
    const person = e.doer?.personId ? (names[e.doer.personId] ?? "người đã chọn") : null;
    return person ? `Chờ ${person}` : e.kind === "human" ? `Chờ ${ITEM_MANAGER_DOER.toLowerCase()}` : STEP_META.approve.doer;
  }
  return isBuiltinKey(e.id) ? STEP_META[e.id].doer : "";
}

// ---------- Tóm tắt / ghi chú lịch sử ----------

/** Tóm tắt 1 quy trình (dòng lịch sử): "Tắt: … · Luôn chạy: … · n bước tự thêm · n bước có hướng dẫn" hoặc "Như mặc định". */
export function stepsSummary(steps: WorkflowSteps): string {
  const offSteps = steps.list.filter((e) => !e.enabled).map(stepTitleOf);
  const always = MODE_STEPS.filter((k) => builtin(steps, k).mode === "on").map((k) => STEP_META[k].title);
  const customs = customSteps(steps).length;
  const guided = steps.list.filter((e) => e.instructions !== "").length;
  const parts = [
    offSteps.length > 0 ? `Tắt: ${offSteps.join(", ")}` : null,
    always.length > 0 ? `Luôn chạy: ${always.join(", ")}` : null,
    customs > 0 ? `${customs} bước tự thêm` : null,
    guided > 0 ? `${guided} bước có hướng dẫn` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : "Như mặc định";
}

/** Ghi chú tự động khi lưu: "Thêm: … · Xoá: … · Đổi thứ tự · Đổi người làm: …" (null = không đổi gì trong 3 mục này). */
export function stepsChangeNote(prev: WorkflowSteps, next: WorkflowSteps): string | null {
  const ids = (s: WorkflowSteps) => s.list.map((e) => e.id);
  const added = next.list.filter((e) => !prev.list.some((p) => p.id === e.id)).map(stepTitleOf);
  const removed = prev.list.filter((e) => !next.list.some((n) => n.id === e.id)).map(stepTitleOf);
  const kept = (s: WorkflowSteps, other: WorkflowSteps) => ids(s).filter((id) => ids(other).includes(id));
  const reordered = kept(prev, next).join("|") !== kept(next, prev).join("|");
  const doer = (e: WorkflowStepEntry | undefined) => JSON.stringify(e?.doer ?? null);
  const doerChanged = next.list.filter((e) => prev.list.some((p) => p.id === e.id) && doer(e) !== doer(prev.list.find((p) => p.id === e.id))).map(stepTitleOf);
  const parts = [
    added.length > 0 ? `Thêm: ${added.join(", ")}` : null,
    removed.length > 0 ? `Xoá: ${removed.join(", ")}` : null,
    reordered ? "Đổi thứ tự" : null,
    doerChanged.length > 0 ? `Đổi người làm: ${doerChanged.join(", ")}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

// ---------- Hiệu lực trên 1 việc ----------

export interface EffectiveStep {
  enabled: boolean;
  instructions: string;
}

/** 1 bước theo thứ tự trong quy trình hiệu lực (task detail `workflow.order`; tên bot / người thêm ở server). */
export interface EffectiveStepView {
  id: string;
  kind: StepKind;
  title: string;
  /** Hiệu lực với việc (uiux / tester đã gộp ô người khoá + chế độ + lựa chọn agent). */
  enabled: boolean;
  instructions: string;
  doer: StepDoer;
}

/** Quy trình có tên đang áp cho 1 việc (workflow-choice-model.ts resolveItemWorkflow). */
export interface WorkflowIdentity {
  /** null = quy trình dựng sẵn (không có quy trình có tên nào áp được). */
  id: string | null;
  name: string;
  /** true = NGƯỜI đã chọn quy trình cho việc này — agent không đổi được. */
  locked: boolean;
}

export const BUILTIN_WORKFLOW_NAME = "Quy trình dựng sẵn";
export const BUILTIN_IDENTITY: WorkflowIdentity = { id: null, name: BUILTIN_WORKFLOW_NAME, locked: false };

export interface EffectiveWorkflow extends WorkflowIdentity {
  workType: WorkflowType;
  /** Bản 7 bước kiểu cũ (bộ chạy cũ đọc) — hiệu lực. */
  steps: Record<WorkflowStepKey, EffectiveStep>;
  /** Mọi bước theo thứ tự (gồm bước tự thêm) — hiệu lực. */
  order: EffectiveStepView[];
}

export interface WorkflowItemFacts {
  labels: readonly string[];
  checks: RunChecks;
}

/** Nhãn "có giao diện" — mặc định cũ của UI/UX khi chưa ai chọn. */
export const UI_LABEL = "giao-dien";

/**
 * uiux / tester: ô NGƯỜI khoá > quy trình on / off > lựa chọn của agent > mặc định cũ (UI/UX theo nhãn giao-dien, Tester chạy).
 */
function modeStepEnabled(key: ModeStepKey, step: WorkflowStepEntry, item: WorkflowItemFacts): boolean {
  const value = key === "uiux" ? item.checks.runUiux : item.checks.runTester;
  const locked = key === "uiux" ? item.checks.runUiuxLocked : item.checks.runTesterLocked;
  if (locked && value !== null) return value;
  const mode = step.mode ?? (step.enabled ? "po" : "off");
  if (mode === "on") return true;
  if (mode === "off") return false;
  if (value !== null) return value;
  return key === "uiux" ? item.labels.includes(UI_LABEL) : true;
}

function viewDoer(e: WorkflowStepEntry): StepDoer {
  const role = stepRoleOf(e);
  if (role) return { role, botId: e.doer?.botId ?? null };
  if (isPersonStep(e)) return { personId: e.doer?.personId ?? null };
  return {};
}

/** Bước của quy trình đã cấu hình dưới dạng xem (chưa gộp ô việc) — GET /workflows `order`. */
export function configuredOrder(steps: WorkflowSteps): EffectiveStepView[] {
  return steps.list.map((e) => ({ id: e.id, kind: stepKindOf(e), title: stepTitleOf(e), enabled: e.enabled, instructions: e.instructions, doer: viewDoer(e) }));
}

/**
 * Quy trình HIỆU LỰC của 1 việc (trả cho bộ chạy trong task detail — `task.workflow`): `{ id, name, locked, workType, steps, order }`.
 * `identity` = quy trình có tên đang áp (mặc định: dựng sẵn).
 */
export function effectiveWorkflow(
  workType: WorkflowType,
  steps: WorkflowSteps,
  item: WorkflowItemFacts,
  identity: WorkflowIdentity = BUILTIN_IDENTITY,
): EffectiveWorkflow {
  const enabledOf = (e: WorkflowStepEntry) => (e.kind === undefined && isModeStep(e.id) ? modeStepEnabled(e.id, e, item) : e.enabled);
  const order = configuredOrder(steps).map((v, i) => ({ ...v, enabled: enabledOf(steps.list[i]) }));
  const record = {} as Record<WorkflowStepKey, EffectiveStep>;
  for (const key of WORKFLOW_STEP_KEYS) {
    const view = order.find((v) => v.kind === "builtin" && v.id === key);
    record[key] = { enabled: view?.enabled ?? true, instructions: view?.instructions ?? "" };
  }
  return { id: identity.id, name: identity.name, locked: identity.locked, workType, steps: record, order };
}

/** Bước dựng sẵn trong quy trình hiệu lực. */
export function effectiveBuiltin(wf: EffectiveWorkflow, key: WorkflowStepKey): EffectiveStepView {
  return wf.order.find((s) => s.kind === "builtin" && s.id === key) ?? { id: key, kind: "builtin", title: STEP_META[key].title, enabled: true, instructions: "", doer: {} };
}
