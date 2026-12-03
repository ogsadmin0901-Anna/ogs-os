// Việc đi qua các bước của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 3.3, 3.4, 4): bước kế OS
// tính (runner không tự đoán), cạnh được đi, bình luận tự ghi khi bỏ người duyệt / gộp, /pending (vai + bot được giao), sơ đồ (bước của
// trạng thái, thời gian trung bình). THUẦN — có test (workflow-flow-model.test.ts). Kiểu bước / đọc / lưu: workflow-model.ts.
//
// Trạng thái vào bước: bước dựng sẵn theo nhãn cũ (ai:cho-review … ai:dang-gop); bước agent tự thêm = ai:cho-buoc-agent, bước người tự
// thêm = ai:cho-nguoi — cả 2 kèm con trỏ `ai_step` (id bước). Con trỏ chỉ có nghĩa ở 2 trạng thái chung (và lúc kẹt từ đó — ai:can-nguoi
// giữ con trỏ để làm tiếp về đúng bước).

import { AI_STATES, isAiState, type AiState } from "@/lib/agent/pipeline";
import type { AgentRole } from "@/lib/agent/pending";
import type { RunChecks } from "@/lib/agent/run-checks-model";
import {
  WORKFLOW_STEP_KEYS,
  builtin,
  effectiveBuiltin,
  isModeStep,
  type EffectiveStepView,
  type EffectiveWorkflow,
  type WorkflowStepKey,
  type WorkflowSteps,
} from "@/lib/agent/workflow-model";

/** Trạng thái việc vào khi tới bước dựng sẵn (bước sau Dev). */
const ENTRY_STATE: Partial<Record<WorkflowStepKey, AiState>> = {
  spec: AI_STATES.NEW,
  code: AI_STATES.CODING,
  review: AI_STATES.REVIEW,
  uiux: AI_STATES.UIUX,
  tester: AI_STATES.QA,
  approve: AI_STATES.CODE_REVIEW,
  merge: AI_STATES.MERGING,
};

/** Trạng thái chung có con trỏ ai_step. */
export const POINTER_STATES: readonly AiState[] = [AI_STATES.AGENT_STEP, AI_STATES.HUMAN_STEP];
export const isPointerState = (s: AiState | null): boolean => s !== null && POINTER_STATES.includes(s);

/** Trạng thái việc vào khi tới bước `step`. */
export function entryStateOf(step: Pick<EffectiveStepView, "id" | "kind">): AiState {
  if (step.kind === "agent") return AI_STATES.AGENT_STEP;
  if (step.kind === "human") return AI_STATES.HUMAN_STEP;
  return ENTRY_STATE[step.id as WorkflowStepKey] ?? AI_STATES.DONE;
}

/** Đích khi đi tiếp: trạng thái + bước (null = Xong). */
export interface NextTarget {
  state: AiState;
  step: EffectiveStepView | null;
}

/** Bước BẬT (hiệu lực của việc) đầu tiên sau bước `currentId` theo thứ tự; hết bước → null (Xong); `currentId` không có → undefined. */
export function nextStep(wf: EffectiveWorkflow, currentId: string): EffectiveStepView | null | undefined {
  const at = wf.order.findIndex((s) => s.id === currentId);
  if (at < 0) return undefined;
  return wf.order.slice(at + 1).find((s) => s.enabled) ?? null;
}

/** Đích đi tiếp sau bước `currentId` (null = bước không còn trong quy trình). */
export function nextTarget(wf: EffectiveWorkflow, currentId: string): NextTarget | null {
  const step = nextStep(wf, currentId);
  if (step === undefined) return null;
  return step ? { state: entryStateOf(step), step } : { state: AI_STATES.DONE, step: null };
}

/** Bước mà việc ở `state` (con trỏ `pointer`) đang làm, để đi TIẾP từ đó: Dev code / bước kiểm / duyệt / gộp / bước tự thêm. */
const SOURCE_STEP: Partial<Record<AiState, WorkflowStepKey>> = {
  [AI_STATES.CODING]: "code",
  [AI_STATES.REVIEW]: "review",
  [AI_STATES.UIUX]: "uiux",
  [AI_STATES.QA]: "tester",
  [AI_STATES.CODE_REVIEW]: "approve",
  [AI_STATES.MERGING]: "merge",
};

export function sourceStepId(state: AiState | null, pointer: string | null): string | null {
  if (state === null) return null;
  if (isPointerState(state)) return pointer;
  return SOURCE_STEP[state] ?? null;
}

/** Đích có thể là "đi tới" trong quy trình. */
const FORWARD_TARGETS: readonly AiState[] = [
  AI_STATES.REVIEW,
  AI_STATES.UIUX,
  AI_STATES.QA,
  AI_STATES.CODE_REVIEW,
  AI_STATES.MERGING,
  AI_STATES.DONE,
  AI_STATES.AGENT_STEP,
  AI_STATES.HUMAN_STEP,
];

function builtinIndex(wf: EffectiveWorkflow, state: AiState): number {
  return wf.order.findIndex((s) => s.kind === "builtin" && ENTRY_STATE[s.id as WorkflowStepKey] === state);
}

/**
 * Loại cạnh `from` → `to` theo quy trình:
 * - "next": đi TỚI đúng bước kế OS tính (bước bật đầu tiên sau bước hiện tại; hết bước → Xong);
 * - "wrong-order": đi tới mà KHÔNG phải bước kế (nhảy cóc / vào bước đã tắt / bước con trỏ không còn) — server từ chối 409;
 * - "other": không phải cạnh đi tới trong quy trình (đi lùi về Dev / PO, báo kẹt, nhận việc, đường cũ ai:cho-test…) — luật cũ canTransition.
 */
export type EdgeVerdict = "next" | "wrong-order" | "other";

export function workflowEdge(wf: EffectiveWorkflow, from: AiState | null, to: AiState, pointer: string | null): EdgeVerdict {
  if (from === null || to === AI_STATES.NEEDS_HUMAN || !FORWARD_TARGETS.includes(to)) return "other";
  if (from === to && !isPointerState(from)) return "other";
  const src = sourceStepId(from, pointer);
  if (src === null) return "other";
  const srcIdx = wf.order.findIndex((s) => s.id === src);
  const next = nextTarget(wf, src);
  if (srcIdx < 0 || !next) return "wrong-order";
  if (!isPointerState(to)) {
    const tgtIdx = to === AI_STATES.DONE ? wf.order.length : builtinIndex(wf, to);
    // Đi lùi (vd Đang gộp → Chờ duyệt code khi gộp hỏng) — luật cũ.
    if (tgtIdx <= srcIdx) return "other";
  }
  return next.state === to ? "next" : "wrong-order";
}

/** Bot rời được bước hiện tại không: Chờ duyệt code CHỈ khi quy trình tắt người duyệt; bước người tự thêm — không bao giờ. */
export function botMayLeave(wf: EffectiveWorkflow, from: AiState | null): boolean {
  if (from === AI_STATES.CODE_REVIEW) return !effectiveBuiltin(wf, "approve").enabled;
  return from !== AI_STATES.HUMAN_STEP;
}

/**
 * Cạnh quy trình mở cho BOT: đi tới đúng bước kế (workflowEdge "next") từ bước bot được rời (botMayLeave). Gồm cả cạnh "nhảy qua bước
 * tắt" (vd Review tắt → Dev giao thẳng UI/UX), Chờ duyệt code → bước kế khi người duyệt tắt, Đang gộp → bước người sau gộp.
 */
export function workflowEdgeAllowed(wf: EffectiveWorkflow, from: AiState | null, to: AiState, pointer: string | null = null): boolean {
  return workflowEdge(wf, from, to, pointer) === "next" && botMayLeave(wf, from);
}

export const SKIP_APPROVE_MERGE = "🤖 AI · Quy trình không có bước người duyệt — tự gộp";
export const SKIP_APPROVE_DONE = "🤖 AI · Quy trình không có bước người duyệt, không có bước gộp — người gộp PR";
export const SKIP_APPROVE = "🤖 AI · Quy trình không có bước người duyệt";

/**
 * Bình luận server tự ghi khi bot đi cạnh BỎ bước người duyệt (đã tắt) — để ai đọc việc cũng biết không ai duyệt code: → Đang gộp
 * "tự gộp"; bỏ cả gộp → "người gộp PR"; còn lại (vd sang bước tự thêm) → "không có bước người duyệt". null = cạnh không bỏ người duyệt.
 */
export function skipComment(wf: EffectiveWorkflow, from: AiState | null, to: AiState, pointer: string | null = null): string | null {
  if (!workflowEdgeAllowed(wf, from, to, pointer)) return null;
  const src = sourceStepId(from, pointer);
  const srcIdx = wf.order.findIndex((s) => s.id === src);
  const next = src ? nextTarget(wf, src) : null;
  const tgtIdx = next?.step ? wf.order.findIndex((s) => s.id === next.step?.id) : wf.order.length;
  const idx = (key: WorkflowStepKey) => wf.order.findIndex((s) => s.kind === "builtin" && s.id === key);
  // Bỏ qua bước nằm giữa (hoặc chính bước đang rời, khi người duyệt tắt lúc việc đang chờ duyệt).
  const skipped = (i: number) => i >= srcIdx && i < tgtIdx;
  if (!skipped(idx("approve"))) return null;
  if (to === AI_STATES.MERGING) return SKIP_APPROVE_MERGE;
  return skipped(idx("merge")) ? SKIP_APPROVE_DONE : SKIP_APPROVE;
}

/**
 * Bot NHẬN việc ở bước đã tắt → lý do chặn (null = được): Dev tắt → không nhận code (chưa có → Đang code, Spec sẵn sàng → Đang code);
 * PO tắt → không mở vòng viết yêu cầu (chưa có → Mới, Mới → Đang phân tích). Việc đang chạy dở (trả về Dev, phân tích lại) không chặn.
 */
export function workflowClaimBlock(wf: EffectiveWorkflow, from: AiState | null, to: AiState): string | null {
  if (!wf.steps.code.enabled && to === AI_STATES.CODING && (from === null || from === AI_STATES.SPEC_READY)) {
    return `Quy trình "${wf.name}" của việc không có bước Agent Dev — việc này do người làm`;
  }
  const opensSpec = (from === null && to === AI_STATES.NEW) || (from === AI_STATES.NEW && to === AI_STATES.ANALYZING);
  if (!wf.steps.spec.enabled && opensSpec) {
    return `Quy trình "${wf.name}" của việc không có bước Agent PO — giao thẳng cho Agent Dev`;
  }
  return null;
}

/** Bình luận khi NGƯỜI bấm Duyệt code. */
export const APPROVE_COMMENT = "✅ Duyệt code — gộp vào nhánh dev";
/** Bình luận khi NGƯỜI bấm Duyệt code mà quy trình tắt bước gộp → việc Xong luôn (hoặc sang bước người sau gộp), PR để mở. */
export const APPROVE_NO_MERGE_COMMENT = "✅ Duyệt code — Quy trình không có bước gộp — người gộp PR";

/** Bình luận Duyệt code theo đích đi tiếp: Đang gộp / bỏ gộp (Xong hoặc bước người sau gộp) / bước tự thêm trước gộp. */
export function approveCommentFor(wf: EffectiveWorkflow, target: NextTarget): string {
  if (target.state === AI_STATES.MERGING) return APPROVE_COMMENT;
  const mergeIdx = wf.order.findIndex((s) => s.kind === "builtin" && s.id === "merge");
  const tgtIdx = target.step ? wf.order.findIndex((s) => s.id === target.step?.id) : wf.order.length;
  if (tgtIdx > mergeIdx) return APPROVE_NO_MERGE_COMMENT;
  return `✅ Duyệt code — chuyển sang bước "${target.step?.title ?? ""}"`;
}

// ---------- POST /tasks/KEY-12/advance ----------

/** Trạng thái bot "xong bước" đi tiếp được bằng /advance: Dev giao code / gộp xong, bước kiểm đạt, bước agent tự thêm đạt, Chờ duyệt
 *  code khi quy trình tắt người duyệt (botMayLeave). Bước người (ai:cho-nguoi) CHỈ người — server action. */
export const ADVANCE_FROM: readonly AiState[] = [
  AI_STATES.CODING,
  AI_STATES.REVIEW,
  AI_STATES.UIUX,
  AI_STATES.QA,
  AI_STATES.AGENT_STEP,
  AI_STATES.CODE_REVIEW,
  AI_STATES.MERGING,
];

/** Vai bot làm bước việc đang rời (để /advance kiểm người gọi): Dev code / gộp → dev; bước kiểm → vai đó; bước agent tự thêm → doer.role. */
export function advanceRoleOf(wf: EffectiveWorkflow, state: AiState, pointer: string | null): AgentRole | null {
  if (state === AI_STATES.CODING || state === AI_STATES.MERGING) return "dev";
  if (state === AI_STATES.REVIEW) return "review";
  if (state === AI_STATES.UIUX) return "uiux";
  if (state === AI_STATES.QA) return "tester";
  if (state === AI_STATES.AGENT_STEP) return wf.order.find((s) => s.id === pointer && s.kind === "agent")?.doer.role ?? null;
  return null;
}

export type ParsedAdvance = { ok: true; value: { from: AiState; step: string | null } } | { ok: false; error: string };

/** Body `{ from: AiState, step?: string }` (`step` = con trỏ khi `from` là ai:cho-buoc-agent / ai:cho-nguoi). */
export function parseAdvanceBody(body: Record<string, unknown>): ParsedAdvance {
  const unknownKey = Object.keys(body).find((k) => k !== "from" && k !== "step");
  if (unknownKey) return { ok: false, error: `Trường "${unknownKey}" không hợp lệ (chỉ nhận from, step)` };
  if (typeof body.from !== "string" || !isAiState(body.from)) return { ok: false, error: '"from" phải là trạng thái ai:* việc đang ở' };
  const from = body.from;
  if (body.step !== undefined && body.step !== null && (typeof body.step !== "string" || !/^c_[a-z0-9]{4,8}$/.test(body.step))) {
    return { ok: false, error: '"step" phải là id bước tự thêm (workflow.current.id)' };
  }
  const step = typeof body.step === "string" ? body.step : null;
  if (isPointerState(from) && step === null) return { ok: false, error: `Việc ở "${from}" phải gửi kèm "step" (workflow.current.id)` };
  return { ok: true, value: { from, step } };
}

// ---------- Bước việc đang đứng ----------

export const STEP_STATES: Record<WorkflowStepKey, readonly AiState[]> = {
  spec: [AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW],
  code: [AI_STATES.SPEC_READY, AI_STATES.CODING, AI_STATES.DEV_BLOCKED],
  review: [AI_STATES.REVIEW],
  uiux: [AI_STATES.UIUX],
  tester: [AI_STATES.QA, AI_STATES.TESTING],
  approve: [AI_STATES.CODE_REVIEW],
  merge: [AI_STATES.MERGING],
};

/** Bước dựng sẵn chứa trạng thái; Xong / Cần người / bước tự thêm → null. */
export function stepOfState(state: AiState): WorkflowStepKey | null {
  return WORKFLOW_STEP_KEYS.find((k) => STEP_STATES[k].includes(state)) ?? null;
}

/** Id bước việc đang đứng (bước tự thêm theo con trỏ); Xong / Cần người → null. */
export function stepIdOf(state: AiState, pointer: string | null): string | null {
  return isPointerState(state) ? pointer : stepOfState(state);
}

/** Bước việc đang đứng trong quy trình hiệu lực (task detail `workflow.current`); không thuộc bước nào / con trỏ lạ → null. */
export function currentStepOf(wf: EffectiveWorkflow, state: AiState | null, pointer: string | null): EffectiveStepView | null {
  if (state === null) return null;
  const id = stepIdOf(state, pointer);
  const step = id ? wf.order.find((s) => s.id === id) : undefined;
  if (!step) return null;
  // Con trỏ phải đúng loại trạng thái (ai:cho-buoc-agent ↔ bước agent, ai:cho-nguoi ↔ bước người).
  if (isPointerState(state) && entryStateOf(step) !== state) return null;
  return step;
}

/** Bước tự thêm mà việc ở `to` (trạng thái chung) làm tiếp về được: con trỏ còn trong quy trình, đúng loại, đang bật. */
export function resumableStep(wf: EffectiveWorkflow, to: AiState, pointer: string | null): EffectiveStepView | null {
  const step = pointer ? wf.order.find((s) => s.id === pointer) : undefined;
  return step && step.enabled && entryStateOf(step) === to ? step : null;
}

// ---------- /pending ----------

const SPEC_WORK_STATES: readonly AiState[] = [AI_STATES.NEW, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW];

/** Bước mà vai `role` làm khi việc ở `state` (để /pending ẩn việc khi bước tắt). [] = không thuộc bước nào (trả lời câu hỏi, gỡ kẹt). */
export function stepsOfPendingRole(state: AiState, role: AgentRole): WorkflowStepKey[] {
  if (role === "pm") return SPEC_WORK_STATES.includes(state) ? ["spec"] : [];
  // Đang gộp mà gộp đã tắt (đổi quy trình lúc việc đang gộp): Dev vẫn thấy để đóng Xong không gộp (Đang gộp → Xong có sẵn).
  if (role === "dev") return ["code"];
  // Review soát phần vừa gỡ xung đột lúc gộp (ai:dang-gop — pending.ts isMergeCheckRequest) cũng là bước Review.
  if (role === "review" && (state === AI_STATES.REVIEW || state === AI_STATES.MERGING)) return ["review"];
  if (role === "uiux" && state === AI_STATES.UIUX) return ["uiux"];
  if (role === "tester" && state === AI_STATES.QA) return ["tester"];
  return [];
}

/**
 * Bước TẮT HẲN với việc: bước thường theo quy trình; uiux / tester chỉ khi người khoá Bỏ qua, hoặc quy trình "Luôn bỏ" (người không
 * khoá Chạy) — "Để agent chọn" không ẩn (agent Review đã đưa việc sang UI/UX thì UI/UX phải thấy).
 */
function hardOff(steps: WorkflowSteps, checks: RunChecks, key: WorkflowStepKey): boolean {
  const step = builtin(steps, key);
  if (!isModeStep(key)) return !step.enabled;
  const value = key === "uiux" ? checks.runUiux : checks.runTester;
  const locked = key === "uiux" ? checks.runUiuxLocked : checks.runTesterLocked;
  if (locked && value !== null) return !value;
  return (step.mode ?? (step.enabled ? "po" : "off")) === "off";
}

/** Bước agent tự thêm mà con trỏ chỉ tới (đang bật); không có → undefined. */
function pointedAgentStep(steps: WorkflowSteps, pointer: string | null) {
  return pointer ? steps.list.find((e) => e.id === pointer && e.kind === "agent" && e.enabled) : undefined;
}

/** Vai làm bước agent tự thêm mà việc ở ai:cho-buoc-agent đang chờ (doer.role) — /pending roleNeededAt. Không có → null. */
export function agentStepRole(steps: WorkflowSteps, pointer: string | null): AgentRole | null {
  return pointedAgentStep(steps, pointer)?.doer?.role ?? null;
}

/**
 * /pending: việc ở `state` có trả cho vai `role` không (không trả khi bước của vai đang tắt với việc ấy). ai:cho-buoc-agent: bước con
 * trỏ còn, đang bật, đúng vai.
 */
export function pendingAllowed(steps: WorkflowSteps, checks: RunChecks, state: AiState, role: AgentRole, pointer: string | null = null): boolean {
  if (state === AI_STATES.AGENT_STEP) return agentStepRole(steps, pointer) === role;
  if (state === AI_STATES.HUMAN_STEP) return false;
  return stepsOfPendingRole(state, role).every((k) => !hardOff(steps, checks, k));
}

/**
 * Vai /pending giao cho việc: như `role` (roleNeededAt), trừ lời nhờ Review soát phần gộp (ai:dang-gop → review) khi bước Review của việc
 * đang tắt (quy trình đổi sau khi nhờ) → trả lượt về Dev (bộ chạy Dev thấy đầu nhánh chưa qua kiểm → về vòng sửa thường), không treo.
 */
export function pendingRole(steps: WorkflowSteps, checks: RunChecks, state: AiState, role: AgentRole | null, pointer: string | null = null): AgentRole | null {
  if (role === "review" && state === AI_STATES.MERGING && !pendingAllowed(steps, checks, state, role, pointer)) return "dev";
  return role;
}

/** Bot được giao riêng cho bước việc đang chờ (review / uiux / tester / bước agent tự thêm); null = bot nào đúng vai cũng được. */
export function assignedBotOf(steps: WorkflowSteps, state: AiState | null, pointer: string | null): string | null {
  if (state === AI_STATES.AGENT_STEP) return pointedAgentStep(steps, pointer)?.doer?.botId ?? null;
  const key = state === AI_STATES.REVIEW ? "review" : state === AI_STATES.UIUX ? "uiux" : state === AI_STATES.QA ? "tester" : null;
  return key ? (builtin(steps, key).doer?.botId ?? null) : null;
}

/**
 * Đường cũ "→ ai:cho-test" (Dev / Tester: việc không có nhánh code — người test rồi xác nhận Xong) KHÔNG đi qua bước kế OS tính → vá
 * bảo mật: chặn khi phía sau bước hiện tại còn bước TỰ THÊM đang bật (agent / người) hoặc "Người duyệt code" đang bật có người được chỉ
 * định — nhảy sang chờ test là bỏ qua các bước đó. Quy trình mặc định (không bước tự thêm, người duyệt để trống) giữ đường cũ. Bước hiện
 * tại không rõ (vd làm tiếp sau kẹt ở bước PO) → tính từ sau Code. null = được.
 */
export function testingPathBlock(wf: EffectiveWorkflow, from: AiState | null, pointer: string | null): string | null {
  const src = sourceStepId(from, pointer) ?? "code";
  const at = Math.max(wf.order.findIndex((s) => s.id === src), wf.order.findIndex((s) => s.kind === "builtin" && s.id === "code"));
  const ahead = wf.order.slice(at + 1).find((s) => s.enabled && (s.kind !== "builtin" || (s.id === "approve" && !!s.doer.personId)));
  return ahead ? `Quy trình "${wf.name}" còn bước "${ahead.title}" — không chuyển thẳng sang chờ người test, đi tiếp đúng bước kế` : null;
}

/** Bot được giao riêng cho bước việc đang rời (review / uiux / tester / bước agent tự thêm) — quy trình hiệu lực; null = bot nào cũng được. */
export function stepBotOf(wf: EffectiveWorkflow, state: AiState | null, pointer: string | null): string | null {
  const key = state === AI_STATES.REVIEW ? "review" : state === AI_STATES.UIUX ? "uiux" : state === AI_STATES.QA ? "tester" : null;
  const id = state === AI_STATES.AGENT_STEP ? pointer : key;
  const step = id ? wf.order.find((s) => s.id === id && s.kind !== "human") : undefined;
  return step?.doer.botId ?? null;
}

/** /pending: bot `callerId` thấy việc không (bước giao riêng cho bot khác → không). */
export function pendingForBot(steps: WorkflowSteps, state: AiState, pointer: string | null, callerId: string): boolean {
  const assigned = assignedBotOf(steps, state, pointer);
  return assigned === null || assigned === callerId;
}

// ---------- Quy trình bị sửa khi việc đang chạy dở (mục 3.4) ----------

/**
 * Bước tự thêm `stepId` bị xoá / tắt khi việc đang đứng ở đó: đi tiếp theo thứ tự BẢN CŨ (`before`), tới bước đầu tiên còn có + đang
 * bật ở BẢN MỚI (`after`); hết → Xong. Đích = bước của bản mới.
 */
export function relocateTarget(before: EffectiveWorkflow, after: EffectiveWorkflow, stepId: string): NextTarget {
  const at = before.order.findIndex((s) => s.id === stepId);
  for (const s of at < 0 ? [] : before.order.slice(at + 1)) {
    const now = after.order.find((n) => n.id === s.id);
    if (now?.enabled) return { state: entryStateOf(now), step: now };
  }
  return { state: AI_STATES.DONE, step: null };
}

// ---------- Sơ đồ: thời gian trung bình ở bước ----------

export interface StepDuration {
  avgMs: number;
  samples: number;
}

/** 1 dòng lịch sử việc: đổi trạng thái AI (field "aiState", mặc định) hoặc đổi con trỏ bước tự thêm (field "aiStep"). */
export interface StepHistoryRow {
  field?: "aiState" | "aiStep";
  newValue: string | null;
  createdAt: Date;
}

/**
 * Thời gian trung bình ở mỗi bước từ lịch sử (task_activity / subtask_activity — mỗi việc 1 mảng). Bước tự thêm theo con trỏ (dòng
 * "aiStep"). Các trạng thái liền nhau cùng bước gộp thành 1 lượt; lượt chưa rời bước (dòng cuối) không tính. Khoá = id bước; bước dựng
 * sẵn luôn có khoá (không có mẫu → null).
 */
export function averageStepDurations(histories: readonly (readonly StepHistoryRow[])[]): Record<string, StepDuration | null> {
  const totals = new Map<string, { sum: number; n: number }>();
  const add = (step: string, ms: number) => {
    const t = totals.get(step) ?? { sum: 0, n: 0 };
    totals.set(step, { sum: t.sum + ms, n: t.n + 1 });
  };
  for (const history of histories) {
    // Cùng lúc: đổi con trỏ trước, đổi trạng thái sau (server ghi con trỏ trước trong cùng giao dịch).
    const rank = (r: StepHistoryRow) => (r.field === "aiStep" ? 0 : 1);
    const rows = [...history].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || rank(a) - rank(b));
    let pointer: string | null = null;
    let state: AiState | null = null;
    let current: { step: string | null; since: number } | null = null;
    for (const row of rows) {
      if (row.field === "aiStep") pointer = row.newValue;
      else state = row.newValue as AiState | null;
      const step = state ? stepIdOf(state, pointer) : null;
      const at = row.createdAt.getTime();
      if (current && current.step === step) continue;
      if (current?.step) add(current.step, at - current.since);
      current = { step, since: at };
    }
  }
  const out: Record<string, StepDuration | null> = Object.fromEntries(WORKFLOW_STEP_KEYS.map((k) => [k, null]));
  for (const [step, t] of totals) out[step] = { avgMs: t.sum / t.n, samples: t.n };
  return out;
}
