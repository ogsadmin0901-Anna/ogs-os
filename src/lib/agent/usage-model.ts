import { AGENT_ROLES, normalizeRole, type AgentRoleName } from "./memory-model";

// Mức dùng của agent (docs/superpowers/specs/2026-11-12-agent-usage-design.md): kiểm body POST /api/agent/v1/usage + ngày giờ VN cho
// bộ đếm request theo ngày và kỳ xem (Hôm nay / 7 ngày / 30 ngày). THUẦN — có test (usage-model.test.ts).

export const USAGE_LIMITS = {
  tokens: 50_000_000,
  durationMs: 24 * 3_600_000,
  turns: 10_000,
  costUsd: 10_000,
  agentName: 60,
  taskCode: 30,
  step: 60,
  model: 80,
  error: 300,
} as const;

export class UsageInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageInputError";
  }
}

export interface UsageReport {
  agentName: string;
  role: AgentRoleName;
  taskCode: string | null;
  step: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
  durationMs: number;
  turns: number;
  ok: boolean;
  /** Lý do lỗi (≤ 300 ký tự) — chỉ khi ok = false; null = thành công / không gửi. */
  error: string | null;
  /** Độ dài (ký tự) từng phần ngữ cảnh đầu vào của lượt; null = bộ chạy không gửi (lượt không tự ghép prompt / bản cũ). */
  promptParts: PromptParts | null;
}

/** Các phần ngữ cảnh đầu vào bộ chạy đo (arena-agent src/prompt-parts.ts) — thứ tự hiển thị. */
export const PROMPT_SECTIONS = ["role", "step", "task", "comments", "knowledge", "memory", "diff", "other"] as const;
export type PromptSection = (typeof PROMPT_SECTIONS)[number];
export type PromptParts = Record<PromptSection, number>;

export const PROMPT_SECTION_LABEL: Readonly<Record<PromptSection, string>> = {
  role: "Vai trò",
  step: "Hướng dẫn bước",
  task: "Việc / spec",
  comments: "Bình luận",
  knowledge: "Kiến thức",
  memory: "Bộ nhớ",
  diff: "Thay đổi code",
  other: "Khác",
};

const REPORT_KEYS = [
  "agentName",
  "role",
  "taskCode",
  "step",
  "model",
  "inputTokens",
  "outputTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "costUsd",
  "durationMs",
  "turns",
  "ok",
  "error",
  "promptParts",
] as const;

const TOKEN_FIELDS = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const;
const TASK_CODE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/;

function fail(message: string): never {
  throw new UsageInputError(message);
}

function text(body: Record<string, unknown>, field: string, max: number): string {
  const value = body[field];
  if (typeof value !== "string" || !value.trim()) fail(`Thiếu "${field}" (chữ)`);
  const out = value.trim();
  if (out.length > max) fail(`"${field}" dài quá ${max} ký tự`);
  return out;
}

function count(body: Record<string, unknown>, field: string, max: number, prefix = ""): number {
  const value = body[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) fail(`"${prefix}${field}" phải là số nguyên ≥ 0`);
  if (value > max) fail(`"${prefix}${field}" vượt trần ${max}`);
  return value;
}

function cost(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail(`"costUsd" phải là số ≥ 0 hoặc null`);
  if (value > USAGE_LIMITS.costUsd) fail(`"costUsd" vượt trần ${USAGE_LIMITS.costUsd}`);
  return Math.round(value * 10_000) / 10_000;
}

function taskCode(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !TASK_CODE.test(value.trim())) fail(`"taskCode" phải dạng KEY-12 hoặc null`);
  return value.trim().toUpperCase();
}

/** Lý do lỗi: chuỗi tuỳ chọn, cắt khoảng trắng, dài quá 300 thì cắt bớt (bộ chạy đã cắt sẵn — đây chỉ là chặn cuối). Thành công → luôn null. */
function errorReason(value: unknown, ok: boolean): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") fail(`"error" phải là chữ hoặc null`);
  if (ok) return null;
  const out = value.trim().slice(0, USAGE_LIMITS.error).trim();
  return out || null;
}

/**
 * promptParts: object tuỳ chọn { role, step, task, comments, knowledge, memory, diff, other } (số nguyên ≥ 0, ký tự). Phần thiếu = 0;
 * phần lạ bỏ qua (bộ chạy bản sau đo thêm phần không làm hỏng báo cáo); không có phần nào đã biết → null.
 */
function promptParts(value: unknown): PromptParts | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) fail(`"promptParts" phải là object { role, step, task, … } hoặc null`);
  const record = value as Record<string, unknown>;
  if (!PROMPT_SECTIONS.some((k) => k in record)) return null;
  const parts = Object.fromEntries(PROMPT_SECTIONS.map((k) => [k, record[k] === undefined ? 0 : count(record, k, USAGE_LIMITS.tokens, "promptParts.")]));
  return parts as PromptParts;
}

/** promptParts đã lưu (JSON trong DB) → phần đã biết; giá trị hỏng = 0; không phải object / không phần nào → null. Không ném. */
export function readStoredPromptParts(raw: unknown): PromptParts | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!PROMPT_SECTIONS.some((k) => k in record)) return null;
  const value = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return Object.fromEntries(PROMPT_SECTIONS.map((k) => [k, value(record[k])])) as PromptParts;
}

/**
 * Body POST /usage → UsageReport. Chặt: trường lạ → lỗi; role ∈ po / dev / review / uiux / tester / research ("pm" = "po"); số token,
 * durationMs, turns là số nguyên ≥ 0 trong trần USAGE_LIMITS; costUsd số ≥ 0 hoặc null; chuỗi theo độ dài cột; error chữ / null,
 * chỉ giữ khi ok = false (cắt 300 ký tự); promptParts tuỳ chọn (xem promptParts()).
 */
export function parseUsageReport(body: unknown): UsageReport {
  if (typeof body !== "object" || body === null || Array.isArray(body)) fail("Body phải là object JSON");
  const record = body as Record<string, unknown>;
  const extra = Object.keys(record).filter((k) => !(REPORT_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) fail(`Trường không nhận: ${extra.join(", ")}`);
  const role = normalizeRole(text(record, "role", 30));
  if (!(AGENT_ROLES as readonly string[]).includes(role)) fail(`"role" phải là một trong: ${AGENT_ROLES.join(", ")}`);
  if (typeof record.ok !== "boolean") fail(`"ok" phải là true / false`);
  const tokens = Object.fromEntries(TOKEN_FIELDS.map((f) => [f, count(record, f, USAGE_LIMITS.tokens)])) as Record<
    (typeof TOKEN_FIELDS)[number],
    number
  >;
  return {
    agentName: text(record, "agentName", USAGE_LIMITS.agentName),
    role: role as AgentRoleName,
    taskCode: taskCode(record.taskCode),
    step: text(record, "step", USAGE_LIMITS.step),
    model: text(record, "model", USAGE_LIMITS.model),
    ...tokens,
    costUsd: cost(record.costUsd),
    durationMs: count(record, "durationMs", USAGE_LIMITS.durationMs),
    turns: count(record, "turns", USAGE_LIMITS.turns),
    ok: record.ok,
    error: errorReason(record.error, record.ok),
    promptParts: promptParts(record.promptParts),
  };
}

// ---------- Ngày giờ VN ----------

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/** Ngày giờ VN của thời điểm `now`, dạng "YYYY-MM-DD" (khoá của agent_api_day). */
export function vnDayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → Date 00:00 UTC (giá trị cột kiểu date cho Prisma). */
export function dayKeyToDate(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

/** Thời điểm bắt đầu ngày VN `key` (00:00 giờ VN = 17:00 UTC hôm trước). */
export function vnDayStart(key: string): Date {
  return new Date(dayKeyToDate(key).getTime() - VN_OFFSET_MS);
}

// ---------- Kỳ xem ----------

export const USAGE_RANGES = ["today", "7d", "30d"] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
export const USAGE_RANGE_LABEL: Record<UsageRange, string> = { today: "Hôm nay", "7d": "7 ngày", "30d": "30 ngày" };
const RANGE_DAYS: Record<UsageRange, number> = { today: 1, "7d": 7, "30d": 30 };
export const DEFAULT_USAGE_RANGE: UsageRange = "7d";

/** `?range=` trên URL → kỳ; sai / trống → mặc định 7 ngày. */
export function parseUsageRange(raw: string | string[] | null | undefined): UsageRange {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (USAGE_RANGES as readonly string[]).includes(value ?? "") ? (value as UsageRange) : DEFAULT_USAGE_RANGE;
}

export interface UsageWindow {
  /** Các ngày VN trong kỳ, cũ → mới (ngày cuối = hôm nay). */
  days: string[];
  /** Bắt đầu kỳ (00:00 giờ VN của ngày đầu) — lọc agent_usage_run.createdAt. */
  since: Date;
}

export function usageWindow(range: UsageRange, now: Date = new Date()): UsageWindow {
  const today = dayKeyToDate(vnDayKey(now)).getTime();
  const n = RANGE_DAYS[range];
  const days = Array.from({ length: n }, (_, i) => new Date(today - (n - 1 - i) * DAY_MS).toISOString().slice(0, 10));
  return { days, since: vnDayStart(days[0]) };
}

// ---------- Hiển thị ----------

/** Số gọn kiểu Việt: 950 · 35 N · 1,2 tr · 3,4 tỷ (dưới 10 giữ 1 chữ số thập phân, bỏ ",0"). */
export function compactNumber(n: number): string {
  const units: [number, string][] = [
    [1e9, "tỷ"],
    [1e6, "tr"],
    [1e3, "N"],
  ];
  for (const [size, unit] of units) {
    if (Math.abs(n) >= size) {
      const v = n / size;
      const shown = Math.abs(v) < 10 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString();
      return `${shown.replace(".", ",")} ${unit}`;
    }
  }
  return String(Math.round(n));
}

/** Tiền quy đổi USD: $0 · $0,42 · $12,30 · $1.234 (≥ 1000 bỏ phần lẻ). */
export function formatUsd(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1000) return `$${Math.round(n).toLocaleString("vi-VN")}`;
  return `$${n.toFixed(2).replace(".", ",")}`;
}
