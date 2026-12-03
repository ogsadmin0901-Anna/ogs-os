// Quy trình CÓ TÊN + mỗi việc chọn 1 (docs/superpowers/specs/2026-11-18-agent-workflow-editor-design.md, mục "Đổi 2026-11-18 tối").
// THUẦN — dùng được cả server lẫn client, có test (workflow-choice-model.test.ts). Các bước của 1 quy trình: workflow-model.ts.
//
// Hiệu lực trên 1 việc: quy trình NGƯỜI chọn (workflowLocked) > quy trình agent chọn (workflowId, chưa khoá) > mặc định của loại việc
// (defaultFor có loại, không có thì "*") > quy trình dựng sẵn. Ô UI/UX / Tester từng việc vẫn thắng quy trình (workflow-model.ts).

import type { Prisma } from "@prisma/client";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import {
  BUILTIN_IDENTITY,
  WORKFLOW_TYPES,
  WORKFLOW_TYPE_LABEL,
  STEP_META,
  builtin,
  stepTitleOf,
  defaultSteps,
  patchBuiltin,
  typeNamesFor,
  type WorkflowIdentity,
  type WorkflowStepKey,
  type WorkflowSteps,
  type WorkflowType,
} from "@/lib/agent/workflow-model";

export interface NamedWorkflow {
  id: string;
  name: string;
  whenToUse: string;
  defaultFor: WorkflowType[];
  archived: boolean;
  steps: WorkflowSteps;
}

/** 2 cột của việc (work_item / subtask cùng tên trường). */
export interface ItemWorkflowChoice {
  workflowId: string | null;
  workflowLocked: boolean;
}

export const NO_WORKFLOW_CHOICE: ItemWorkflowChoice = { workflowId: null, workflowLocked: false };
export const WORKFLOW_CHOICE_SELECT = { workflowId: true, workflowLocked: true } as const;

export function pickWorkflowChoice(row: ItemWorkflowChoice): ItemWorkflowChoice {
  return { workflowId: row.workflowId, workflowLocked: row.workflowLocked };
}

export type WorkflowSource = "locked" | "agent" | "type-default" | "other-default" | "builtin";

export interface ResolvedWorkflow {
  /** null = quy trình dựng sẵn. */
  workflow: NamedWorkflow | null;
  source: WorkflowSource;
}

const isDefaultFor = (w: NamedWorkflow, type: WorkflowType) => !w.archived && w.defaultFor.includes(type);

/** Quy trình mặc định của loại `type`: quy trình (chưa lưu trữ) có loại trong defaultFor → có "*" → null (dựng sẵn). */
export function defaultWorkflowFor(workflows: readonly NamedWorkflow[], type: WorkflowType): ResolvedWorkflow {
  const own = workflows.find((w) => isDefaultFor(w, type));
  if (own) return { workflow: own, source: "type-default" };
  const other = workflows.find((w) => isDefaultFor(w, "*"));
  return other ? { workflow: other, source: "other-default" } : { workflow: null, source: "builtin" };
}

/**
 * Quy trình áp cho 1 việc. Việc đã chọn quy trình (kể cả quy trình đã lưu trữ sau đó) → quy trình đó; chọn quy trình không còn (id lạ)
 * → như chưa chọn.
 */
export function resolveItemWorkflow(workflows: readonly NamedWorkflow[], type: WorkflowType, choice: ItemWorkflowChoice): ResolvedWorkflow {
  const chosen = choice.workflowId ? workflows.find((w) => w.id === choice.workflowId) : undefined;
  if (chosen) return { workflow: chosen, source: choice.workflowLocked ? "locked" : "agent" };
  return defaultWorkflowFor(workflows, type);
}

export function stepsOfResolved(r: ResolvedWorkflow): WorkflowSteps {
  return r.workflow?.steps ?? defaultSteps();
}

export function identityOf(r: ResolvedWorkflow): WorkflowIdentity {
  if (!r.workflow) return BUILTIN_IDENTITY;
  return { id: r.workflow.id, name: r.workflow.name, locked: r.source === "locked" };
}

// ---------- Quy trình mẫu (SQL 2026-11-18e tạo sẵn — workflow-choice-model.test.ts kiểm SQL khớp) ----------

function stepsWith(off: readonly WorkflowStepKey[]): WorkflowSteps {
  return off.reduce((steps, key) => patchBuiltin(steps, key, { enabled: false }), defaultSteps());
}

export interface WorkflowTemplate {
  name: string;
  whenToUse: string;
  defaultFor: WorkflowType[];
  steps: WorkflowSteps;
}

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    name: "Tính năng lớn",
    whenToUse: "Dùng khi làm tính năng mới hoặc thay đổi lớn: cần viết yêu cầu rõ và đi đủ các bước soát code, kiểm giao diện, kiểm thử, người duyệt.",
    defaultFor: ["Story", "Subtask", "*"],
    steps: stepsWith([]),
  },
  {
    name: "Việc nhỏ / sửa nhanh",
    whenToUse: "Dùng khi sửa nhỏ, đã rõ (đổi chữ, chỉnh nhỏ, cấu hình): bỏ kiểm giao diện và kiểm thử, vẫn soát code và người duyệt.",
    defaultFor: ["Task"],
    steps: stepsWith(["uiux", "tester"]),
  },
  {
    name: "Bug gấp",
    whenToUse: "Dùng khi sửa lỗi gấp đã rõ chỗ hỏng: bỏ bước PO viết yêu cầu, Dev sửa luôn; vẫn soát code, kiểm thử và người duyệt.",
    defaultFor: ["Bug"],
    steps: stepsWith(["spec"]),
  },
  {
    name: "Không code",
    whenToUse: "Dùng cho việc không phải viết code (tài liệu, số liệu, việc người tự làm): Agent Dev không nhận việc.",
    defaultFor: [],
    steps: stepsWith(["code"]),
  },
];

// ---------- Tên / Dùng khi / Mặc định cho (người sửa) ----------

export const WORKFLOW_NAME_MAX = 80;
export const WHEN_TO_USE_MAX = 600;

export interface WorkflowMeta {
  name: string;
  whenToUse: string;
  defaultFor: WorkflowType[];
}

export type ParsedMeta = { ok: true; value: WorkflowMeta } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Tên gọn: bỏ khoảng trắng thừa. */
export const normalizeWorkflowName = (name: string): string => name.trim().replace(/\s+/g, " ");

/** So tên không phân biệt hoa thường (tên trùng → lỗi). */
export const sameWorkflowName = (a: string, b: string): boolean =>
  normalizeWorkflowName(a).toLocaleLowerCase("vi") === normalizeWorkflowName(b).toLocaleLowerCase("vi");

/** `{ name, whenToUse, defaultFor }` — tên 1..80 ký tự, Dùng khi ≤ 600, defaultFor là các loại hợp lệ (bỏ trùng, giữ thứ tự chuẩn). */
export function parseWorkflowMeta(raw: unknown): ParsedMeta {
  if (!isRecord(raw)) return { ok: false, error: "Dữ liệu quy trình không hợp lệ" };
  if (typeof raw.name !== "string") return { ok: false, error: "Tên quy trình không hợp lệ" };
  const name = normalizeWorkflowName(raw.name);
  if (name === "") return { ok: false, error: "Cần đặt tên quy trình" };
  if (name.length > WORKFLOW_NAME_MAX) return { ok: false, error: `Tên quy trình tối đa ${WORKFLOW_NAME_MAX} ký tự` };
  const whenRaw = raw.whenToUse ?? "";
  if (typeof whenRaw !== "string") return { ok: false, error: '"Dùng khi" không hợp lệ' };
  const whenToUse = whenRaw.trim();
  if (whenToUse.length > WHEN_TO_USE_MAX) return { ok: false, error: `"Dùng khi" tối đa ${WHEN_TO_USE_MAX} ký tự` };
  const typesRaw = raw.defaultFor ?? [];
  if (!Array.isArray(typesRaw) || typesRaw.some((t) => typeof t !== "string" || !(WORKFLOW_TYPES as readonly string[]).includes(t))) {
    return { ok: false, error: "Loại việc mặc định không hợp lệ" };
  }
  const defaultFor = WORKFLOW_TYPES.filter((t) => typesRaw.includes(t));
  return { ok: true, value: { name, whenToUse, defaultFor } };
}

/** Dòng lưu (jsonb text[]) → loại hợp lệ, thứ tự chuẩn. */
export function readDefaultFor(raw: readonly string[]): WorkflowType[] {
  return WORKFLOW_TYPES.filter((t) => raw.includes(t));
}

/**
 * Mỗi loại tối đa 1 quy trình mặc định: quy trình `selfId` nhận `defaultFor` → các quy trình KHÁC đang mặc định cho loại đó bị bỏ loại
 * ấy. Trả các quy trình khác cần đổi (id + defaultFor mới); [] = không đụng ai.
 */
export function reassignDefaults(
  workflows: readonly Pick<NamedWorkflow, "id" | "defaultFor">[],
  selfId: string | null,
  defaultFor: readonly WorkflowType[],
): { id: string; defaultFor: WorkflowType[] }[] {
  return workflows
    .filter((w) => w.id !== selfId && w.defaultFor.some((t) => defaultFor.includes(t)))
    .map((w) => ({ id: w.id, defaultFor: w.defaultFor.filter((t) => !defaultFor.includes(t)) }));
}

/** Loại → quy trình đang là mặc định (chưa lưu trữ). */
export function defaultOwners(workflows: readonly NamedWorkflow[]): Partial<Record<WorkflowType, { id: string; name: string }>> {
  const out: Partial<Record<WorkflowType, { id: string; name: string }>> = {};
  for (const type of WORKFLOW_TYPES) {
    const w = workflows.find((x) => isDefaultFor(x, type));
    if (w) out[type] = { id: w.id, name: w.name };
  }
  return out;
}

/** "Story, Task" / "Loại khác" — chữ cột "Mặc định cho". */
export function defaultForText(types: readonly WorkflowType[]): string {
  return types.map((t) => WORKFLOW_TYPE_LABEL[t]).join(", ");
}

/** Tên bản sao khi nhân bản: "<tên> (bản sao)", "(bản sao 2)"… không trùng tên đang có. */
export function copyName(name: string, taken: readonly string[]): string {
  const base = normalizeWorkflowName(name);
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " (bản sao)" : ` (bản sao ${n})`;
    const candidate = `${base.slice(0, WORKFLOW_NAME_MAX - suffix.length)}${suffix}`;
    if (!taken.some((t) => sameWorkflowName(t, candidate))) return candidate;
  }
}

// ---------- Bot chọn quy trình (PUT /tasks/KEY-12/workflow) ----------

/** Bot chỉ đổi quy trình trước bước Soát code (PO viết spec / lên plan, Dev tiếp nhận / đang code). */
export const BOT_PICK_STATES: readonly (AiState | null)[] = [
  null,
  AI_STATES.NEW,
  AI_STATES.ANALYZING,
  AI_STATES.NEEDS_CLARIFICATION,
  AI_STATES.SPEC_REVIEW,
  AI_STATES.SPEC_READY,
  AI_STATES.CODING,
  AI_STATES.DEV_BLOCKED,
];

export type BotPickOutcome = { kind: "set" } | { kind: "unchanged" } | { kind: "denied"; reason: string };

/** Người đã khoá → từ chối; việc đã tới Soát code (hoặc sau, hay đang cần người) → từ chối; trùng → unchanged. */
export function botWorkflowPick(choice: ItemWorkflowChoice, requestedId: string, aiState: AiState | null): BotPickOutcome {
  if (choice.workflowLocked) return { kind: "denied", reason: "Người đã chọn quy trình cho việc này — agent không đổi được" };
  if (!BOT_PICK_STATES.includes(aiState)) {
    return { kind: "denied", reason: "Việc đã tới bước Soát code (hoặc sau) — không đổi quy trình được nữa" };
  }
  return choice.workflowId === requestedId ? { kind: "unchanged" } : { kind: "set" };
}

/** Bước an toàn: agent không được tự chọn quy trình tắt bước này khi quy trình hiện tại của việc đang bật (soát bảo mật 2026-11-19). */
export const SAFETY_STEPS = ["review", "approve"] as const;
export type SafetyStep = (typeof SAFETY_STEPS)[number];

/**
 * Bước an toàn đầu tiên bị tắt nếu agent chọn quy trình `target`, null = được chọn. Người chọn tay không qua luật này. Bước tự thêm KHÔNG
 * thay được Soát code / Người duyệt code (chỉ xét 2 bước dựng sẵn). THUẦN.
 */
export function botPickDropsSafetyStep(current: Record<SafetyStep, boolean>, target: WorkflowSteps): SafetyStep | null {
  return SAFETY_STEPS.find((k) => current[k] && !builtin(target, k).enabled) ?? null;
}

/**
 * Agent chọn quy trình `target` làm mất / đổi người làm bước NGƯỜI của quy trình hiện tại `current` (đã cấu hình) → tên bước bị ảnh
 * hưởng; null = được (vá bảo mật): người duyệt được chỉ định khác (kể cả bỏ / đặt mới), hoặc bỏ / tắt / đổi người 1 bước người tự thêm
 * đang bật (so id + loại). Người chọn tay không qua luật này. THUẦN.
 */
export function botPickDropsDoer(current: WorkflowSteps, target: WorkflowSteps): string | null {
  const personOf = (e: { doer?: { personId?: string | null } } | undefined) => e?.doer?.personId ?? null;
  if (personOf(builtin(current, "approve")) !== personOf(builtin(target, "approve"))) return STEP_META.approve.title;
  for (const e of current.list) {
    if (e.kind !== "human" || !e.enabled) continue;
    const same = target.list.find((t) => t.id === e.id && t.kind === "human");
    if (!same || !same.enabled || personOf(same) !== personOf(e)) return stepTitleOf(e);
  }
  return null;
}

export const PICK_REASON_MAX = 2000;
const ID_RE = /^[A-Za-z0-9_-]{1,30}$/;

export type ParsedBotPick = { ok: true; value: { workflowId: string; reason: string | null } } | { ok: false; error: string };

/** Body `{ workflowId: string, reason?: string }`. */
export function parseBotPickBody(body: Record<string, unknown>): ParsedBotPick {
  const unknownKey = Object.keys(body).find((k) => k !== "workflowId" && k !== "reason");
  if (unknownKey) return { ok: false, error: `Trường "${unknownKey}" không hợp lệ (chỉ nhận workflowId, reason)` };
  if (typeof body.workflowId !== "string" || !ID_RE.test(body.workflowId)) {
    return { ok: false, error: '"workflowId" phải là id của 1 quy trình (GET /workflows)' };
  }
  let reason: string | null = null;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== "string") return { ok: false, error: '"reason" phải là chuỗi' };
    if (body.reason.length > PICK_REASON_MAX) return { ok: false, error: `"reason" dài quá ${PICK_REASON_MAX} ký tự` };
    reason = body.reason.trim() || null;
  }
  return { ok: true, value: { workflowId: body.workflowId, reason } };
}

// ---------- Người chọn trên panel việc ----------

/** Giá trị "Để agent chọn" trên ô Quy trình (còn lại là id quy trình). */
export const AGENT_PICKS = "auto";
export const AGENT_PICKS_LABEL = "Để agent chọn";

/**
 * NGƯỜI đổi quy trình của việc đang ở `state` → lý do chặn (null = được): đang ở bước tự thêm (ai:cho-nguoi / ai:cho-buoc-agent — con
 * trỏ mất nghĩa, spec 2026-11-20 mục 3.4); đang chờ duyệt code / đang gộp (đổi quy trình = đổi được người duyệt được chỉ định / tắt
 * bước duyệt giữa chừng — vá bảo mật). `stepTitle` = tên bước con trỏ.
 */
export function humanPickBlock(state: AiState | null, stepTitle: string | null, stuckFrom?: AiState | null): string | null {
  if (state === AI_STATES.CODE_REVIEW || state === AI_STATES.MERGING) return "Việc đang chờ duyệt code — duyệt xong rồi đổi quy trình";
  if (state === AI_STATES.HUMAN_STEP || state === AI_STATES.AGENT_STEP) return `Việc đang ở bước "${stepTitle ?? "tự thêm"}" — xong bước này rồi đổi quy trình`;
  // Đang "Cần người" mà kẹt từ các bước trên: đổi quy trình rồi làm tiếp = bỏ được người duyệt / bước người → chặn như lúc chưa kẹt.
  if (state === AI_STATES.NEEDS_HUMAN && stuckFrom && stuckFrom !== AI_STATES.NEEDS_HUMAN) {
    const reason = humanPickBlock(stuckFrom, stepTitle);
    return reason ? `Việc đang cần người, kẹt lúc ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : null;
  }
  return null;
}

/** Người chọn: "auto" → bỏ khoá + xoá lựa chọn (về mặc định, agent chọn lại được); id → khoá vào quy trình đó. */
export function humanChoiceToColumns(value: string): ItemWorkflowChoice {
  return value === AGENT_PICKS ? NO_WORKFLOW_CHOICE : { workflowId: value, workflowLocked: true };
}

/**
 * Chữ hiện trên ô khi CHƯA khoá: agent đã chọn → "<tên> · <ai> chọn"; chưa ai chọn → "Để agent chọn · đang theo <tên> (mặc định)".
 */
export function unlockedDisplay(r: ResolvedWorkflow, chosenBy: string | null): string {
  const name = identityOf(r).name;
  if (r.source === "agent") return `${name} · ${chosenBy ?? "agent"} chọn`;
  return `${AGENT_PICKS_LABEL} · đang theo ${name}`;
}

/** Trần giá trị lịch sử (task_activity.newValue). */
const ACTIVITY_MAX = 500;

/** Chữ lịch sử việc: "<tên>" / "<tên> (người chọn)" / "Để agent chọn", kèm lý do agent. */
export function workflowActivityText(name: string | null, locked: boolean, reason?: string | null): string {
  const base = name === null ? AGENT_PICKS_LABEL : locked ? `${name} (người chọn)` : name;
  const text = reason ? `${base} — ${reason}` : base;
  return text.length > ACTIVITY_MAX ? `${text.slice(0, ACTIVITY_MAX - 1)}…` : text;
}

// ---------- Lọc việc theo bước bật (truy vấn Prisma) ----------

const insensitiveNames = (names: string[]) => ({ name: { in: names, mode: "insensitive" as const } });
const SPECIFIC_TYPES = WORKFLOW_TYPES.filter((t) => t !== "*" && t !== "Subtask");

function splitByStep(workflows: readonly NamedWorkflow[], step: WorkflowStepKey): { on: string[]; off: string[] } {
  return {
    on: workflows.filter((w) => builtin(w.steps, step).enabled).map((w) => w.id),
    off: workflows.filter((w) => !builtin(w.steps, step).enabled).map((w) => w.id),
  };
}

const defaultStepOn = (workflows: readonly NamedWorkflow[], type: WorkflowType, step: WorkflowStepKey) =>
  builtin(stepsOfResolved(defaultWorkflowFor(workflows, type)), step).enabled;

/** Việc KHÔNG chọn quy trình (hoặc chọn quy trình chưa biết) thì theo mặc định của loại: điều kiện loại có bước `step` bật. */
function typeDefaultWhere(workflows: readonly NamedWorkflow[], step: WorkflowStepKey): Prisma.WorkItemWhereInput | null {
  const disabled = SPECIFIC_TYPES.filter((t) => !defaultStepOn(workflows, t, step));
  if (defaultStepOn(workflows, "*", step)) {
    if (disabled.length === 0) return null;
    return { NOT: { workItemType: { is: insensitiveNames(disabled.flatMap(typeNamesFor)) } } };
  }
  const enabled = SPECIFIC_TYPES.filter((t) => defaultStepOn(workflows, t, step));
  return { workItemType: { is: insensitiveNames(enabled.flatMap(typeNamesFor)) } };
}

/**
 * Điều kiện Prisma: work item mà bước `step` BẬT theo quy trình áp cho nó (đã chọn → quy trình đó; chưa → mặc định của loại).
 * null = không cần lọc.
 */
export function stepEnabledWhere(workflows: readonly NamedWorkflow[], step: WorkflowStepKey): Prisma.WorkItemWhereInput | null {
  const { on, off } = splitByStep(workflows, step);
  const notOff: Prisma.WorkItemWhereInput | null = off.length > 0 ? { OR: [{ workflowId: null }, { workflowId: { notIn: off } }] } : null;
  const typeFilter = typeDefaultWhere(workflows, step);
  if (!typeFilter) return notOff;
  const onOrType: Prisma.WorkItemWhereInput = on.length > 0 ? { OR: [{ workflowId: { in: on } }, typeFilter] } : typeFilter;
  return notOff ? { AND: [notOff, onOrType] } : onOrType;
}

/** Như stepEnabledWhere cho subtask (mặc định loại "Subtask", không có thì "*"). */
export function stepEnabledSubtaskWhere(workflows: readonly NamedWorkflow[], step: WorkflowStepKey): Prisma.SubtaskWhereInput | null {
  const { on, off } = splitByStep(workflows, step);
  if (defaultStepOn(workflows, "Subtask", step)) {
    return off.length > 0 ? { OR: [{ workflowId: null }, { workflowId: { notIn: off } }] } : null;
  }
  return { workflowId: { in: on } };
}
