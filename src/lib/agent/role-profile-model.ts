// Hồ sơ vai của agent (tab Training → "Hồ sơ vai"): bộ chạy arena-agent báo lên POST /api/agent/v1/me/profile lúc khởi động + định kỳ —
// khung vai trò (prompts/<vai>.md — nguyên văn file gốc) + cấu hình đang dùng + `promptVersion` (bản file vai trò sửa trên OS đang dùng,
// GET /role-prompt; thiếu = file gốc). OS chỉ lưu để người XEM.
// THUẦN — có test (role-profile-model.test.ts).

import { AGENT_ROLES, findSecret, normalizeRole, type AgentRoleName } from "@/lib/agent/memory-model";

export const ROLE_PROFILE_LIMITS = {
  promptChars: 100_000,
  agentName: 60,
  model: 80,
  effort: 20,
  tools: 40,
  tool: 80,
  runnerVersion: 80,
  promptVersion: 40,
  /** Số bản chạy (agentName khác nhau) tối đa mỗi bot — chặn 1 token tạo dòng vô hạn. */
  instancesPerBot: 20,
} as const;

/** Trần của `limits` bộ chạy báo lên (số lớn hơn = cấu hình sai, không nhận). */
export const ROLE_PROFILE_LIMIT_CAPS = { maxTurns: 500, maxBudgetUsd: 100, runTimeoutMin: 240 } as const;

/** Bộ chạy cứ chừng này lại báo lại hồ sơ (cùng lúc khởi động). Quá 2 lần chưa báo → trang hiện "lâu chưa báo". */
export const ROLE_PROFILE_REPORT_HOURS = 6;

export interface RoleProfileLimits {
  maxTurns: number;
  maxBudgetUsd: number;
  runTimeoutMin: number;
  /** null = tắt trần ngày. */
  dailyBudgetUsd: number | null;
}

/** Body POST /api/agent/v1/me/profile (đã kiểm). */
export interface RoleProfileReport {
  role: AgentRoleName;
  /** AGENT_NAME của bản chạy: po, dev-1, dev-2… */
  agentName: string;
  /** Nguyên văn khung vai trò bộ chạy đang dùng. */
  promptMd: string;
  model: string;
  effort: string | null;
  /** Công cụ Claude được dùng (Read, Grep, Glob, Edit, Write, Bash, WebSearch, WebFetch…). */
  tools: string[];
  browser: boolean;
  limits: RoleProfileLimits;
  knowledgeSource: "os" | "file";
  runnerVersion: string | null;
  /** Bản file vai trò sửa trên OS bộ chạy đang dùng (id phiên bản agent_role_prompt); null = file gốc trong repo. */
  promptVersion: string | null;
}

// ---------- Kiểm body ----------

/** Body hồ sơ vai sai → route trả 400. */
export class RoleProfileInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoleProfileInputError";
  }
}

const fail = (message: string): never => {
  throw new RoleProfileInputError(message);
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const REPORT_KEYS = ["role", "agentName", "promptMd", "model", "effort", "tools", "browser", "limits", "knowledgeSource", "runnerVersion", "promptVersion"] as const;
const LIMIT_KEYS = ["maxTurns", "maxBudgetUsd", "runTimeoutMin", "dailyBudgetUsd"] as const;
const KNOWLEDGE_SOURCES = ["os", "file"] as const;
const AGENT_NAME_RE = /^[A-Za-z0-9_-]+$/;
/** Tên công cụ Claude: "Read", "mcp__browser__browser_click", "Bash(npm test:*)" (khoảng trắng chỉ ở giữa — đã trim). */
const TOOL_RE = /^[A-Za-z0-9_:.*()/~ -]+$/;

/** Trường lạ → lỗi (không lặng lẽ bỏ qua: bộ chạy gửi sai tên trường thì phải biết). */
function strictKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string): void {
  const extra = Object.keys(obj).find((k) => !allowed.includes(k));
  if (extra !== undefined) fail(`${where}: trường lạ "${extra.slice(0, 40)}" (chỉ nhận ${allowed.join(", ")})`);
}

/** Chuỗi bắt buộc, đã trim, ≤ max ký tự. */
function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || value.trim() === "") return fail(`Thiếu trường "${field}"`);
  const v = value.trim();
  return v.length > max ? fail(`"${field}" dài quá ${max} ký tự`) : v;
}

/** Chuỗi không bắt buộc: thiếu / null / rỗng → null. */
function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) return null;
  if (typeof value !== "string") return fail(`"${field}" phải là chuỗi`);
  return requiredText(value, field, max);
}

const PROMPT_VERSION_RE = /^[A-Za-z0-9_.-]+$/;

/** Bản file vai trò OS: chuỗi / số (đổi ra chuỗi), không khoảng trắng; thiếu / null / rỗng → null (file gốc). */
function promptVersion(value: unknown): string | null {
  const v = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  const text = optionalText(v, "promptVersion", ROLE_PROFILE_LIMITS.promptVersion);
  return text === null || PROMPT_VERSION_RE.test(text) ? text : fail('"promptVersion" chỉ gồm chữ, số, ".", "_" và "-"');
}

function role(value: unknown): AgentRoleName {
  const r = typeof value === "string" ? normalizeRole(value) : "";
  if (!(AGENT_ROLES as readonly string[]).includes(r)) fail(`role phải là một trong: ${AGENT_ROLES.join(", ")}`);
  return r as AgentRoleName;
}

function agentName(value: unknown): string {
  const v = requiredText(value, "agentName", ROLE_PROFILE_LIMITS.agentName);
  return AGENT_NAME_RE.test(v) ? v : fail(`agentName chỉ gồm chữ, số, "_" và "-" (vd po, dev-1)`);
}

/** Nguyên văn — không trim, không đổi xuống dòng. */
function promptMd(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") return fail('Thiếu trường "promptMd" (khung vai trò)');
  const max = ROLE_PROFILE_LIMITS.promptChars;
  return value.length > max ? fail(`"promptMd" dài quá ${max} ký tự (đang ${value.length})`) : value;
}

/** Mảng tên công cụ: trim, bỏ trùng (giữ thứ tự), ≤ ROLE_PROFILE_LIMITS.tools mục. */
function tools(value: unknown): string[] {
  if (!Array.isArray(value)) return fail('"tools" phải là mảng chuỗi');
  const names = value.map((item, i) => {
    const v = requiredText(item, `tools[${i}]`, ROLE_PROFILE_LIMITS.tool);
    return TOOL_RE.test(v) ? v : fail(`tools[${i}] có ký tự lạ (chỉ chữ, số, _ : . * ( ) / ~ - và khoảng trắng)`);
  });
  const unique = [...new Set(names)];
  return unique.length > ROLE_PROFILE_LIMITS.tools ? fail(`"tools" tối đa ${ROLE_PROFILE_LIMITS.tools} công cụ`) : unique;
}

/** Số dương hữu hạn ≤ max (max undefined = không trần). */
function positive(value: unknown, field: string, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fail(`limits.${field} phải là số dương`);
  return max !== undefined && value > max ? fail(`limits.${field} tối đa ${max}`) : value;
}

function limits(value: unknown): RoleProfileLimits {
  if (!isObject(value)) return fail('"limits" phải là object { maxTurns, maxBudgetUsd, runTimeoutMin, dailyBudgetUsd }');
  strictKeys(value, LIMIT_KEYS, "limits");
  const maxTurns = positive(value.maxTurns, "maxTurns", ROLE_PROFILE_LIMIT_CAPS.maxTurns);
  if (!Number.isInteger(maxTurns)) fail("limits.maxTurns phải là số nguyên");
  const daily = value.dailyBudgetUsd;
  return {
    maxTurns,
    maxBudgetUsd: positive(value.maxBudgetUsd, "maxBudgetUsd", ROLE_PROFILE_LIMIT_CAPS.maxBudgetUsd),
    runTimeoutMin: positive(value.runTimeoutMin, "runTimeoutMin", ROLE_PROFILE_LIMIT_CAPS.runTimeoutMin),
    dailyBudgetUsd: daily === undefined || daily === null ? null : positive(daily, "dailyBudgetUsd"),
  };
}

function knowledgeSource(value: unknown): RoleProfileReport["knowledgeSource"] {
  const ok = (KNOWLEDGE_SOURCES as readonly unknown[]).includes(value);
  return ok ? (value as RoleProfileReport["knowledgeSource"]) : fail(`knowledgeSource phải là ${KNOWLEDGE_SOURCES.join(" | ")}`);
}

/** Hồ sơ vai không bao giờ mang token / khoá: chuỗi nào có vẻ là bí mật → lỗi (không nhắc lại giá trị). */
function assertNoSecretIn(report: RoleProfileReport): void {
  const fields: ReadonlyArray<[string, string | null]> = [
    ["promptMd", report.promptMd],
    ["agentName", report.agentName],
    ["model", report.model],
    ["effort", report.effort],
    ["runnerVersion", report.runnerVersion],
    ...report.tools.map((t, i): [string, string] => [`tools[${i}]`, t]),
  ];
  for (const [field, value] of fields) {
    const label = value ? findSecret(value) : null;
    if (label) fail(`"${field}" có vẻ chứa ${label} — hồ sơ vai không được mang token / mật khẩu`);
  }
}

/**
 * Body POST /api/agent/v1/me/profile → RoleProfileReport. Chặt: trường lạ → lỗi; role ∈ AGENT_ROLES ("pm" = "po"); effort,
 * runnerVersion, limits.dailyBudgetUsd được bỏ trống (null). Có thứ giống token / mật khẩu → lỗi. Sai → RoleProfileInputError.
 */
export function parseRoleProfileReport(body: unknown): RoleProfileReport {
  if (!isObject(body)) return fail("Body phải là JSON object");
  strictKeys(body, REPORT_KEYS, "Hồ sơ vai");
  if (typeof body.browser !== "boolean") fail('"browser" phải là true / false');
  const report: RoleProfileReport = {
    role: role(body.role),
    agentName: agentName(body.agentName),
    promptMd: promptMd(body.promptMd),
    model: requiredText(body.model, "model", ROLE_PROFILE_LIMITS.model),
    effort: optionalText(body.effort, "effort", ROLE_PROFILE_LIMITS.effort),
    tools: tools(body.tools),
    browser: body.browser as boolean,
    limits: limits(body.limits),
    knowledgeSource: knowledgeSource(body.knowledgeSource),
    runnerVersion: optionalText(body.runnerVersion, "runnerVersion", ROLE_PROFILE_LIMITS.runnerVersion),
    promptVersion: promptVersion(body.promptVersion),
  };
  assertNoSecretIn(report);
  return report;
}

/**
 * Vai của 1 bot chốt theo lần báo hồ sơ đầu tiên: mọi bản chạy (AGENT_NAME) của cùng bot phải cùng vai. Vai này OS dùng để cho phép đổi
 * bước (/advance) và trả Dev theo bình luận người (/send-back) — nếu bot tự báo vai khác được thì bot Tester cũng tự xưng "po" để mượn
 * quyền. Đổi vai thật = admin xoá hồ sơ cũ của bot (bảng agent_role_profile) rồi để bộ chạy báo lại. null = được.
 */
export function roleLockError(existingRoles: readonly string[], role: string): string | null {
  const locked = existingRoles.find((r) => r !== role);
  return locked === undefined ? null : `Bot này đã chốt vai "${locked}" — không tự đổi sang "${role}" được; admin xoá hồ sơ vai cũ nếu cần đổi`;
}
