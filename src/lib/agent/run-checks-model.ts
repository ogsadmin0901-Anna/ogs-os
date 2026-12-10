// Bỏ qua UI/UX / Tester từng việc — luật THUẦN (có test: run-checks-model.test.ts). Server: lib/agent/run-checks.ts; panel:
// components/spaces/agent-checks-field.tsx; bot: PUT /api/agent/v1/tasks/KEY-12/checks.
//
// Mỗi việc (work item / subtask) có 2 ô độc lập: Agent UI/UX (runUiux) và Agent Tester (runTester).
//   null  = chưa chọn = như cũ (UI/UX chạy khi US có nhãn giao-dien; Tester luôn chạy).
//   true  = chạy (UI/UX: chạy cả khi không có nhãn giao-dien), false = bỏ qua.
//   *Locked = NGƯỜI đã chọn trên panel → agent không đổi được nữa.
// Agent PO chọn mặc định, Agent Dev chỉ được bật lại; người chọn lúc nào cũng được và luôn thắng.

import { AI_STATES, type AiState } from "@/lib/agent/pipeline";

export type CheckKey = "uiux" | "tester";
export const CHECK_KEYS: readonly CheckKey[] = ["uiux", "tester"];

/** 4 cột của việc (work_item / subtask) — cùng tên với khoá JSON trả cho bộ chạy. */
export interface RunChecks {
  runUiux: boolean | null;
  runUiuxLocked: boolean;
  runTester: boolean | null;
  runTesterLocked: boolean;
}

export const NO_CHECKS: RunChecks = { runUiux: null, runUiuxLocked: false, runTester: null, runTesterLocked: false };

/** Select Prisma cho 4 cột (work_item lẫn subtask cùng tên trường). */
export const RUN_CHECKS_SELECT = { runUiux: true, runUiuxLocked: true, runTester: true, runTesterLocked: true } as const;

interface CheckField {
  value: "runUiux" | "runTester";
  locked: "runUiuxLocked" | "runTesterLocked";
  /** Tên ô trên panel + lịch sử việc. */
  label: string;
}

export const CHECK_FIELDS: Record<CheckKey, CheckField> = {
  uiux: { value: "runUiux", locked: "runUiuxLocked", label: "Agent UI/UX" },
  tester: { value: "runTester", locked: "runTesterLocked", label: "Agent Tester" },
};

export interface CheckValue {
  value: boolean | null;
  locked: boolean;
}

export function checkValueOf(checks: RunChecks, key: CheckKey): CheckValue {
  const f = CHECK_FIELDS[key];
  return { value: checks[f.value], locked: checks[f.locked] };
}

/** Chỉ 4 khoá của RunChecks (bỏ các trường khác của bản ghi). */
/**
 * Ogs OS có bot Agent UI/UX / Agent Tester chưa. false: mọi chỗ đọc (bộ chạy agent, server chuyển bước, panel) thấy 2 bước luôn BỎ QUA
 * + khoá, panel ẩn 2 ô — tránh việc đứng chờ bot không tồn tại (OGS-35, 64, 73 kẹt ở "Chờ Agent UI/UX" trước 10/12).
 * 10/12: đã dựng bot ogs-uiux / ogs-tester (bản chạy thử riêng 127.0.0.5 / 127.0.0.6 trên server agent) → true.
 */
export const CHECK_AGENTS_ENABLED = true;

const CHECKS_OFF: RunChecks = { runUiux: false, runUiuxLocked: true, runTester: false, runTesterLocked: true };

export function pickRunChecks(row: RunChecks, enabled: boolean = CHECK_AGENTS_ENABLED): RunChecks {
  if (!enabled) return CHECKS_OFF;
  return { runUiux: row.runUiux, runUiuxLocked: row.runUiuxLocked, runTester: row.runTester, runTesterLocked: row.runTesterLocked };
}

/** Việc đã chọn bỏ qua Tester → server mở cạnh Review / UI/UX → Chờ duyệt code (canTransition `skipTester`). */
export function skipsTester(runTester: boolean | null): boolean {
  return runTester === false;
}

// ── Bot (PUT /tasks/KEY-12/checks) ──

/** Bước đã qua vòng kiểm — bot không bật thêm bước kiểm nữa. */
const FROZEN_STATES: readonly AiState[] = [AI_STATES.CODE_REVIEW, AI_STATES.MERGING, AI_STATES.DONE];

/** Bot chỉ được Bỏ qua trước vòng kiểm (PO viết spec / Dev đang code) — agent kiểm (Review / UI/UX / Tester) không tự tắt bước kiểm. */
const SKIP_STATES: readonly (AiState | null)[] = [
  null,
  AI_STATES.NEW,
  AI_STATES.ANALYZING,
  AI_STATES.NEEDS_CLARIFICATION,
  AI_STATES.SPEC_REVIEW,
  AI_STATES.SPEC_READY,
  AI_STATES.CODING,
  AI_STATES.DEV_BLOCKED,
];

export type BotCheckOutcome =
  | { kind: "set"; value: boolean }
  | { kind: "unchanged" }
  /** Người đã chọn — bỏ qua, không lỗi. */
  | { kind: "ignored" }
  | { kind: "denied"; reason: string };

/**
 * Bot xin đặt 1 ô: người đã chọn → ignored; trùng giá trị → unchanged; Bỏ qua (false) chỉ khi ô chưa chọn (bot không tắt bước kiểm đã
 * bật) và việc chưa tới Review (SKIP_STATES); Chạy (true) được mọi lúc trừ khi việc đã ở Chờ duyệt code / Đang gộp / Xong.
 */
export function botCheckOutcome(current: CheckValue, requested: boolean, aiState: AiState | null): BotCheckOutcome {
  if (current.locked) return { kind: "ignored" };
  if (current.value === requested) return { kind: "unchanged" };
  if (!requested) {
    if (current.value !== null) return { kind: "denied", reason: "bước kiểm đã bật — agent không tắt lại được" };
    return SKIP_STATES.includes(aiState)
      ? { kind: "set", value: false }
      : { kind: "denied", reason: "việc đã vào vòng kiểm — agent chỉ được bỏ qua bước kiểm trước khi Review" };
  }
  if (aiState !== null && FROZEN_STATES.includes(aiState)) {
    return { kind: "denied", reason: "việc đã qua vòng kiểm (chờ duyệt code / đang gộp / xong) — không bật thêm bước kiểm" };
  }
  return { kind: "set", value: true };
}

export interface BotChecksRequest {
  uiux?: boolean;
  tester?: boolean;
}

export interface BotChecksPlan {
  /** Giá trị sau khi áp (ô bị bỏ qua / từ chối giữ nguyên). */
  next: RunChecks;
  ignored: CheckKey[];
  denied: { key: CheckKey; reason: string }[];
  changes: { key: CheckKey; from: boolean | null; to: boolean }[];
}

/** Áp từng ô độc lập (botCheckOutcome). Người gọi quyết có ghi khi `denied` không rỗng (route: có ô bị từ chối → 409, không ghi gì). */
export function planBotChecks(current: RunChecks, req: BotChecksRequest, aiState: AiState | null): BotChecksPlan {
  let next: RunChecks = { ...current };
  const ignored: CheckKey[] = [];
  const denied: BotChecksPlan["denied"] = [];
  const changes: BotChecksPlan["changes"] = [];
  for (const key of CHECK_KEYS) {
    const requested = req[key];
    if (requested === undefined) continue;
    const cur = checkValueOf(current, key);
    const out = botCheckOutcome(cur, requested, aiState);
    if (out.kind === "ignored") ignored.push(key);
    else if (out.kind === "denied") denied.push({ key, reason: out.reason });
    else if (out.kind === "set") {
      next = { ...next, [CHECK_FIELDS[key].value]: out.value };
      changes.push({ key, from: cur.value, to: out.value });
    }
  }
  return { next, ignored, denied, changes };
}

export const REASON_MAX = 2000;
const BODY_KEYS = new Set(["uiux", "tester", "reason"]);

export type ParsedBotChecks = { ok: true; value: BotChecksRequest & { reason: string | null } } | { ok: false; error: string };

/** Body `{ uiux?: boolean, tester?: boolean, reason?: string }` — ít nhất 1 trong uiux / tester; khoá lạ / sai kiểu → lỗi. */
export function parseBotChecksBody(body: Record<string, unknown>): ParsedBotChecks {
  const unknownKey = Object.keys(body).find((k) => !BODY_KEYS.has(k));
  if (unknownKey) return { ok: false, error: `Trường "${unknownKey}" không hợp lệ (chỉ nhận uiux, tester, reason)` };
  const value: BotChecksRequest & { reason: string | null } = { reason: null };
  for (const key of CHECK_KEYS) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return { ok: false, error: `"${key}" phải là true (chạy) hoặc false (bỏ qua)` };
    value[key] = body[key];
  }
  if (value.uiux === undefined && value.tester === undefined) return { ok: false, error: 'Cần ít nhất 1 trong "uiux" / "tester"' };
  if (body.reason !== undefined) {
    if (typeof body.reason !== "string") return { ok: false, error: '"reason" phải là chuỗi' };
    if (body.reason.length > REASON_MAX) return { ok: false, error: `"reason" dài quá ${REASON_MAX} ký tự` };
    value.reason = body.reason.trim() || null;
  }
  return { ok: true, value };
}

// ── Người (panel) ──

export type CheckChoice = "auto" | "run" | "skip";
const CHOICES: readonly CheckChoice[] = ["auto", "run", "skip"];

export const CHOICE_LABELS: Record<CheckChoice, string> = { auto: "Để agent chọn", run: "Chạy", skip: "Bỏ qua" };

export function parseCheckChoice(v: unknown): CheckChoice | null {
  return typeof v === "string" && (CHOICES as readonly string[]).includes(v) ? (v as CheckChoice) : null;
}

/** Người chọn: Để agent chọn → null + mở khoá; Chạy / Bỏ qua → giá trị + khoá. */
export function choiceToValue(choice: CheckChoice): CheckValue {
  if (choice === "auto") return { value: null, locked: false };
  return { value: choice === "run", locked: true };
}

/** Giá trị trên ô chọn của panel: chưa khoá = agent giữ quyền chọn ("auto"), dù agent đã đặt giá trị. */
export function checkChoiceOf(value: boolean | null, locked: boolean): CheckChoice {
  if (!locked) return "auto";
  return value ? "run" : "skip";
}

const valueLabel = (value: boolean): string => (value ? CHOICE_LABELS.run : CHOICE_LABELS.skip);

/** Chữ hiện trên ô: người chọn → "Chạy" / "Bỏ qua"; agent đã chọn → "Bỏ qua · <tên> chọn"; chưa ai chọn → "Để agent chọn". */
export function checkDisplay(value: boolean | null, locked: boolean, chosenBy: string | null): string {
  if (value === null) return CHOICE_LABELS.auto;
  if (locked) return valueLabel(value);
  return `${valueLabel(value)} · ${chosenBy ?? "agent"} chọn`;
}

/** Trần giá trị lịch sử (task_activity.newValue VarChar(500)). */
export const ACTIVITY_VALUE_MAX = 500;

/** Chữ ghi vào lịch sử việc: "Để agent chọn" / "Chạy" / "Bỏ qua", kèm lý do của agent (cắt vừa cột). */
export function activityText(value: boolean | null, locked: boolean, reason?: string | null): string {
  const base = value === null && !locked ? CHOICE_LABELS.auto : valueLabel(value === true);
  const text = reason ? `${base} — ${reason}` : base;
  return text.length > ACTIVITY_VALUE_MAX ? `${text.slice(0, ACTIVITY_VALUE_MAX - 1)}…` : text;
}
