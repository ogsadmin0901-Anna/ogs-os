// Trạng thái trực tiếp của bản chạy agent (docs/superpowers/specs/2026-11-17-agent-live-board-design.md): kiểm body POST
// /api/agent/v1/status. THUẦN — có test (status-model.test.ts). Lưu: status.ts. Xem: màn /agents/live.

export const AGENT_STATUS_STATES = ["working", "idle", "paused", "waiting", "error"] as const;
export type AgentStatusState = (typeof AGENT_STATUS_STATES)[number];

export const STATUS_LIMITS = {
  agentName: 60,
  taskCode: 40,
  step: 60,
  label: 200,
  detail: 300,
} as const;

/** `since` ở tương lai quá mức này (đồng hồ máy bộ chạy lệch) → lấy giờ server. */
const SINCE_FUTURE_SLACK_MS = 2 * 60_000;
/** `since` cũ hơn mức này coi như sai (bộ chạy không giữ 1 bước quá 30 ngày). */
const SINCE_MAX_AGE_MS = 30 * 86_400_000;
/** `until` (paused: giờ chạy lại) xa quá mức này coi như sai. */
const UNTIL_MAX_AHEAD_MS = 31 * 86_400_000;

export class StatusInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatusInputError";
  }
}

export interface StatusReport {
  agentName: string;
  state: AgentStatusState;
  taskCode: string | null;
  step: string | null;
  label: string | null;
  detail: string | null;
  since: Date;
  until: Date | null;
}

const REPORT_KEYS = ["agentName", "state", "taskCode", "step", "label", "since", "until", "detail"] as const;
const TASK_CODE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/;

function fail(message: string): never {
  throw new StatusInputError(message);
}

/** Chữ tuỳ chọn: thiếu / null / rỗng → null; khác chữ → lỗi; dài quá → cắt (bộ chạy đã cắt sẵn, đây là chặn cuối). */
function clipped(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") fail(`"${field}" phải là chữ hoặc null`);
  const out = value.trim().slice(0, max).trim();
  return out || null;
}

function taskCode(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > STATUS_LIMITS.taskCode || !TASK_CODE.test(value.trim())) {
    fail(`"taskCode" phải dạng KEY-12 hoặc null`);
  }
  return value.trim().toUpperCase();
}

function isoDate(value: unknown, field: string): Date {
  if (typeof value !== "string" || !value.trim()) fail(`"${field}" phải là chuỗi ngày giờ ISO`);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) fail(`"${field}" không phải ngày giờ ISO hợp lệ`);
  return d;
}

function since(value: unknown, now: Date): Date {
  const d = isoDate(value, "since");
  if (d.getTime() < now.getTime() - SINCE_MAX_AGE_MS) fail(`"since" cũ quá 30 ngày`);
  return d.getTime() > now.getTime() + SINCE_FUTURE_SLACK_MS ? now : d;
}

function until(value: unknown, now: Date): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const d = isoDate(value, "until");
  if (d.getTime() > now.getTime() + UNTIL_MAX_AHEAD_MS) fail(`"until" xa quá 31 ngày`);
  return d;
}

/**
 * Body POST /status → StatusReport. Chặt: trường lạ → lỗi; agentName bắt buộc ≤ 60; state ∈ working / idle / paused / waiting /
 * error; taskCode KEY-12 hoặc null (in hoa); step / label / detail chữ hoặc null, cắt 60 / 200 / 300 ký tự; since ISO bắt buộc
 * (tương lai quá 2 phút → giờ server); until ISO hoặc null (chỉ giữ khi paused / waiting).
 */
export function parseStatusReport(body: unknown, now: Date = new Date()): StatusReport {
  if (typeof body !== "object" || body === null || Array.isArray(body)) fail("Body phải là object JSON");
  const record = body as Record<string, unknown>;
  const extra = Object.keys(record).filter((k) => !(REPORT_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) fail(`Trường không nhận: ${extra.join(", ")}`);

  const name = record.agentName;
  if (typeof name !== "string" || !name.trim()) fail(`Thiếu "agentName" (chữ)`);
  if (name.trim().length > STATUS_LIMITS.agentName) fail(`"agentName" dài quá ${STATUS_LIMITS.agentName} ký tự`);
  const state = record.state;
  if (typeof state !== "string" || !(AGENT_STATUS_STATES as readonly string[]).includes(state)) {
    fail(`"state" phải là một trong: ${AGENT_STATUS_STATES.join(", ")}`);
  }
  const keepUntil = state === "paused" || state === "waiting";
  const untilAt = until(record.until, now);
  return {
    agentName: name.trim(),
    state: state as AgentStatusState,
    taskCode: taskCode(record.taskCode),
    step: clipped(record.step, "step", STATUS_LIMITS.step),
    label: clipped(record.label, "label", STATUS_LIMITS.label),
    detail: clipped(record.detail, "detail", STATUS_LIMITS.detail),
    since: since(record.since, now),
    until: keepUntil ? untilAt : null,
  };
}
