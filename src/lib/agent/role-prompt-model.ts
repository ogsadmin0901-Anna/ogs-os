// File vai trò (prompts/<vai>.md của bộ chạy) sửa trên OS — luật phiên bản THUẦN (có test: role-prompt-model.test.ts). Server:
// lib/agent/role-prompt.ts; người sửa: actions/agent-role-prompts.ts; bộ chạy: GET /api/agent/v1/role-prompt?role=<vai>.
// Mỗi lần lưu = 1 phiên bản mới (agent_role_prompt), tối đa 1 bản active / vai. Không có bản active = bộ chạy dùng file gốc trong repo.

import { AGENT_ROLES, normalizeRole, type AgentRoleName } from "@/lib/agent/memory-model";

/**
 * Vai bộ chạy dựng prompt ở chỗ khác (không đọc prompts/<vai>.md qua GET /role-prompt) — sửa trên OS không có tác dụng, nên không cho
 * sửa: Agent CSKH, Agent Kế toán.
 */
export const RUNNER_BUILT_PROMPT_ROLES: readonly AgentRoleName[] = ["cskh", "ketoan"];

export function isPromptEditable(role: AgentRoleName): boolean {
  return !RUNNER_BUILT_PROMPT_ROLES.includes(role);
}

/** Chữ "bản đang dùng" của 1 bản chạy theo promptVersion nó báo: "Bản OS #3" / "Bản OS (đã xoá khỏi lịch sử)" / "File gốc". */
export function promptVersionLabel(promptVersion: string | null, numbers: ReadonlyMap<string, number>): string {
  if (!promptVersion) return "File gốc";
  const n = numbers.get(promptVersion);
  return n ? `Bản OS #${n}` : `Bản OS ${promptVersion.slice(0, 8)}`;
}

/** Trần độ dài file vai trò (file gốc dài nhất cỡ 30 nghìn ký tự). */
export const PROMPT_MAX = 100_000;
export const PROMPT_NOTE_MAX = 500;

export function parsePromptRole(raw: unknown): AgentRoleName | null {
  if (typeof raw !== "string") return null;
  const role = normalizeRole(raw);
  return (AGENT_ROLES as readonly string[]).includes(role) ? (role as AgentRoleName) : null;
}

const normalizeContent = (s: string): string => s.replace(/\r\n?/g, "\n").replace(/\s+$/, "");

export interface PromptInput {
  contentMd: string;
  note: string | null;
}

export type ValidatedPrompt = { ok: true; value: PromptInput } | { ok: false; error: string };

/** Nội dung bắt buộc, ≤ PROMPT_MAX (sau khi bỏ khoảng trắng cuối, CRLF → LF); ghi chú tuỳ chọn ≤ PROMPT_NOTE_MAX. */
export function validatePromptInput(input: { contentMd: unknown; note: unknown }): ValidatedPrompt {
  if (typeof input.contentMd !== "string") return { ok: false, error: "Nội dung không hợp lệ" };
  const contentMd = normalizeContent(input.contentMd);
  if (!contentMd.trim()) return { ok: false, error: "File vai trò không được để trống" };
  if (contentMd.length > PROMPT_MAX) return { ok: false, error: `File vai trò tối đa ${PROMPT_MAX.toLocaleString("vi-VN")} ký tự` };
  if (input.note != null && typeof input.note !== "string") return { ok: false, error: "Ghi chú không hợp lệ" };
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > PROMPT_NOTE_MAX) return { ok: false, error: `Ghi chú tối đa ${PROMPT_NOTE_MAX} ký tự` };
  return { ok: true, value: { contentMd, note: note || null } };
}

export function samePrompt(a: string, b: string): boolean {
  return normalizeContent(a) === normalizeContent(b);
}

/** Bản đang dùng của 1 vai: bản active mới nhất (DB có chỉ mục chặn 2 bản active — vẫn chọn an toàn). */
export function activePromptOf<R extends { active: boolean; createdAt: Date }>(rows: readonly R[]): R | null {
  return rows.filter((r) => r.active).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

/** Số thứ tự bản (1, 2, 3…) theo lúc tạo. */
export function numberVersions(rows: readonly { id: string; createdAt: Date }[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  return new Map(sorted.map((r, i) => [r.id, i + 1]));
}

/** Lưu: trùng bản đang dùng → không tạo gì; còn lại → bản mới, active (bản cũ thôi active). */
export function planPromptSave(active: { contentMd: string } | null, contentMd: string): { kind: "unchanged" } | { kind: "create" } {
  return active && samePrompt(active.contentMd, contentMd) ? { kind: "unchanged" } : { kind: "create" };
}

export function restoreNote(versionNumber: number, originalNote: string | null): string {
  const base = `Khôi phục bản #${versionNumber}`;
  return originalNote ? `${base} (${originalNote})`.slice(0, PROMPT_NOTE_MAX) : base;
}

export interface RolePromptApi {
  /** Id phiên bản — bộ chạy so để biết đã đổi. */
  version: string;
  contentMd: string;
}

export function promptApiPayload(active: { id: string; contentMd: string } | null): RolePromptApi | null {
  return active ? { version: active.id, contentMd: active.contentMd } : null;
}

// ---------- Dữ liệu cho màn sửa (actions/agent-role-prompts.ts) ----------

export interface RolePromptVersionView {
  id: string;
  /** Số thứ tự bản (1, 2, 3…). */
  number: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
  active: boolean;
  /** Ai làm bản này thôi dùng (lưu bản khác / Về bản gốc), lúc nào. */
  deactivatedBy: string | null;
  deactivatedAt: string | null;
}

export interface RolePromptState {
  /** Bản đang dùng (null = bộ chạy dùng file gốc trong repo). */
  active: (RolePromptVersionView & { contentMd: string }) | null;
  /** Mới nhất trước. */
  versions: RolePromptVersionView[];
  /** Người xem sửa được (người đăng nhập, không phải bot) VÀ vai sửa được trên OS (isPromptEditable). */
  canEdit: boolean;
  /** false = vai bộ chạy tự dựng prompt (CSKH, Kế toán) — sửa ở bộ chạy. */
  editableRole: boolean;
}
