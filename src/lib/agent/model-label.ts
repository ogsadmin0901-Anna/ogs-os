// Model · mức suy nghĩ · trần lượt của 1 bản chạy agent, viết cho người xem ("Opus 5.5 · Cao · 200 lượt"). Nguồn: agent_role_profile
// (bộ chạy arena-agent báo mỗi lần khởi động — lib/agent/role-profile-model.ts). Dùng ở Agent Control (/agents/live) và Users → Agent AI.
// THUẦN — có test (model-label.test.ts). Client lẫn server dùng chung.

import { vnParts } from "@/lib/vn-time";

const FAMILY_LABEL: Readonly<Record<string, string>> = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" };

/** claude-opus-5-5 · claude-opus-4-5-20251101 · claude-sonnet-4 · claude-3-5-sonnet-20241022 (cách đặt tên cũ). */
const NEW_NAME_RE = /^claude-(opus|sonnet|haiku)-(\d+)(?:[-.](\d{1,2}))?(?:-\d{8})?$/;
const OLD_NAME_RE = /^claude-(\d+)(?:[-.](\d{1,2}))?-(opus|sonnet|haiku)(?:-\d{8})?$/;

const version = (major: string, minor: string | undefined) => (minor === undefined ? major : `${major}.${minor}`);

/** "claude-opus-5-5" → "Opus 5.5"; "opus" → "Opus"; không nhận ra → nguyên văn; trống → "—". */
export function modelLabel(model: string | null | undefined): string {
  const raw = (model ?? "").trim();
  if (!raw) return "—";
  const id = raw.toLowerCase();
  const alias = FAMILY_LABEL[id];
  if (alias) return alias;
  const m = NEW_NAME_RE.exec(id);
  if (m) return `${FAMILY_LABEL[m[1]]} ${version(m[2], m[3])}`;
  const old = OLD_NAME_RE.exec(id);
  if (old) return `${FAMILY_LABEL[old[3]]} ${version(old[1], old[2])}`;
  return raw;
}

const EFFORT_LABEL: Readonly<Record<string, string>> = { low: "Thấp", medium: "Vừa", high: "Cao", xhigh: "Rất cao", max: "Tối đa" };

/** Mức suy nghĩ; null / trống = mặc định của model; lạ → nguyên văn. */
export function effortLabel(effort: string | null | undefined): string {
  const v = (effort ?? "").trim();
  if (!v) return "Mặc định";
  return EFFORT_LABEL[v.toLowerCase()] ?? v;
}

/** Trần lượt (limits.maxTurns của hồ sơ vai) — cột `limits` là JSON; thiếu / sai kiểu → null. */
export function turnCapOf(limits: unknown): number | null {
  if (typeof limits !== "object" || limits === null || Array.isArray(limits)) return null;
  const v = (limits as Record<string, unknown>).maxTurns;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
}

/** Cấu hình chạy của 1 bản chạy (đã tuần tự hoá — client đọc được). */
export interface AgentRunConfig {
  /** Tên bản chạy (AGENT_NAME: po, dev-1…). */
  agentName: string;
  /** Model id nguyên văn (claude-opus-5-5). */
  model: string;
  /** Nguyên văn (low | medium | high | xhigh | max); null = mặc định. */
  effort: string | null;
  /** limits.maxTurns; null = không đọc được. */
  maxTurns: number | null;
  /** Lúc bộ chạy báo hồ sơ, ISO. */
  reportedAt: string;
}

export interface RunConfigRow {
  agentName: string;
  model: string;
  effort: string | null;
  limits: unknown;
  reportedAt: Date;
}

/** 1 dòng agent_role_profile → cấu hình chạy. */
export function toRunConfig(row: RunConfigRow): AgentRunConfig {
  return { agentName: row.agentName, model: row.model, effort: row.effort, maxTurns: turnCapOf(row.limits), reportedAt: row.reportedAt.toISOString() };
}

/** Chữ trên chip: "Opus 5.5 · Cao · 200 lượt" (không biết trần lượt → bỏ phần lượt). */
export function runConfigText(config: Pick<AgentRunConfig, "model" | "effort" | "maxTurns">): string {
  const parts = [modelLabel(config.model), effortLabel(config.effort)];
  if (config.maxTurns !== null) parts.push(`${config.maxTurns} lượt`);
  return parts.join(" · ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "14:05" theo giờ VN; khác ngày với `now` → "14:05 16/11". */
export function reportedClock(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  const p = vnParts(at);
  const n = vnParts(now);
  const clock = `${pad(p.hour)}:${pad(p.minute)}`;
  return p.year === n.year && p.month === n.month && p.day === n.day ? clock : `${clock} ${pad(p.day)}/${pad(p.month)}`;
}

/** Chú thích khi rê chuột: giá trị gốc + lúc báo, mỗi thứ 1 dòng. */
export function runConfigTitle(config: AgentRunConfig, now: Date): string {
  return [
    `Model: ${config.model}`,
    `Mức suy nghĩ: ${config.effort ?? "mặc định"}`,
    `Trần lượt: ${config.maxTurns ?? "không rõ"}`,
    `Báo lúc ${reportedClock(config.reportedAt, now)}`,
  ].join("\n");
}
