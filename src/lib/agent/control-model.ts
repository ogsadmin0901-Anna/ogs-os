import { z } from "zod";
import { PENDING_KINDS, type PendingKind } from "@/lib/agent/pending";

// Agent Control (OGS-83 · Data Hub 07.3) — luật THUẦN dùng chung server + client + test (control-model.test.ts):
//  - Cờ Dừng: API giao việc (GET /pending, /tasks danh sách, /inbox, /groups/inbox) không trả việc mới; việc dở vẫn cập nhật được
//    (route ghi theo mã việc KHÔNG bị chặn vì Dừng).
//  - Cờ Chỉ đọc: mọi lệnh GHI qua /api/agent/v1 (POST / PUT / PATCH / DELETE) bị từ chối 403 + log WRITE_BLOCKED; đọc vẫn chạy. Ngoại lệ
//    = báo trạng thái / mức dùng / đang gõ (bộ chạy tự báo, không đổi dữ liệu nghiệp vụ) — route khai `controlExempt`.
//  - Bot chưa có hồ sơ (hoặc không đọc được bảng) = Đang chạy, Chỉ đọc tắt → hành vi y như trước OGS-83.
// Cờ chỉ là cờ trên OS: không thu hồi token, bộ chạy ngoài OS vẫn sống — chỉ không nhận việc mới / không ghi được.

export interface AgentControlFlags {
  stopped: boolean;
  readOnly: boolean;
}

/** Bot chưa có hồ sơ: Đang chạy, Chỉ đọc tắt. */
export const DEFAULT_CONTROL: AgentControlFlags = Object.freeze({ stopped: false, readOnly: false });

export function controlFlagsOf(row: { stopped: boolean; readOnly: boolean } | null | undefined): AgentControlFlags {
  return row ? { stopped: row.stopped === true, readOnly: row.readOnly === true } : DEFAULT_CONTROL;
}

// ---------- Hành động + nhật ký ----------

export const CONTROL_ACTIONS = ["PROFILE", "STOP", "RESUME", "READONLY_ON", "READONLY_OFF", "WRITE_BLOCKED"] as const;
export type ControlAction = (typeof CONTROL_ACTIONS)[number];

export function isControlAction(v: string): v is ControlAction {
  return (CONTROL_ACTIONS as readonly string[]).includes(v);
}

export const AGENT_STOPPED_MESSAGE = "Agent đã dừng trên OS (Data Hub → Agent Control) — không nhận việc mới. Việc đang làm dở vẫn cập nhật được.";
export const AGENT_READ_ONLY_MESSAGE =
  "Agent đang ở chế độ Chỉ đọc (Data Hub → Agent Control) — OS chặn lệnh ghi này và đã ghi log \"đã chặn\". Lệnh đọc vẫn chạy.";

// ---------- Chặn ghi (Chỉ đọc) ----------

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Lệnh ghi = mọi method trừ GET / HEAD / OPTIONS. */
export function isWriteMethod(method: string): boolean {
  return !READ_METHODS.has(method.toUpperCase());
}

export type AgentGateDecision = { ok: true } | { ok: false; status: 403; message: string };

/**
 * Cổng chung của route agent: chặn lệnh ghi khi bot bật Chỉ đọc. Cờ tắt (hoặc chưa có hồ sơ) → luôn cho qua, y như trước.
 * `exempt` = route báo trạng thái / mức dùng / đang gõ (không đổi dữ liệu nghiệp vụ).
 */
export function agentWriteGate(flags: AgentControlFlags, method: string, opts: { exempt?: boolean } = {}): AgentGateDecision {
  if (!flags.readOnly || opts.exempt || !isWriteMethod(method)) return { ok: true };
  return { ok: false, status: 403, message: AGENT_READ_ONLY_MESSAGE };
}

/** Bot có nhận việc mới không (cờ Dừng tắt). */
export function acceptsNewWork(flags: AgentControlFlags): boolean {
  return !flags.stopped;
}

/** Chi tiết log chặn ghi: "POST /api/agent/v1/tasks/OGS-1/comments" (cắt 300 ký tự). */
export function blockedDetail(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`.slice(0, 300);
}

// ---------- /pending khi bot đã dừng ----------

export type StoppedPending = Record<PendingKind, number> & {
  summaryBackfill: number;
  unstarted: number;
  tasks: never[];
  ackAware: true;
  sprintAware: true;
  /** Bộ chạy biết vì sao không có việc. */
  agentStopped: true;
  message: string;
};

/** Kết quả /pending cho bot đã dừng: cùng dạng như thường, mọi số = 0, không có việc. */
export function stoppedPendingWork(): StoppedPending {
  const counts = Object.fromEntries(PENDING_KINDS.map((k) => [k, 0])) as Record<PendingKind, number>;
  return {
    ...counts,
    summaryBackfill: 0,
    unstarted: 0,
    tasks: [],
    ackAware: true,
    sprintAware: true,
    agentStopped: true,
    message: AGENT_STOPPED_MESSAGE,
  };
}

// ---------- Dừng / Chạy lại / Chỉ đọc ----------

export const REASON_MAX = 1000;

export type ControlCommand = { kind: "STOP" | "RESUME"; reason: string } | { kind: "READONLY"; on: boolean; reason: string };

/**
 * Kiểm 1 lệnh điều khiển trên cờ hiện tại → hành động ghi log + cờ mới, hoặc câu lỗi. Dừng / Chạy lại bắt buộc lý do; bấm Dừng khi
 * đã dừng (2 người bấm cùng lúc) → báo lỗi, không ghi log trùng.
 */
export function applyControlCommand(
  flags: AgentControlFlags,
  cmd: ControlCommand,
): { ok: true; action: ControlAction; next: AgentControlFlags; reason: string | null } | { ok: false; error: string } {
  const reason = cmd.reason.trim().slice(0, REASON_MAX);
  if (cmd.kind !== "READONLY") {
    if (!reason) return { ok: false, error: cmd.kind === "STOP" ? "Nhập lý do dừng agent" : "Nhập lý do chạy lại agent" };
    if (cmd.kind === "STOP" && flags.stopped) return { ok: false, error: "Agent đã ở trạng thái Đã dừng" };
    if (cmd.kind === "RESUME" && !flags.stopped) return { ok: false, error: "Agent đang chạy — không cần Chạy lại" };
    return { ok: true, action: cmd.kind, next: { ...flags, stopped: cmd.kind === "STOP" }, reason };
  }
  if (flags.readOnly === cmd.on) return { ok: false, error: cmd.on ? "Chỉ đọc đã bật" : "Chỉ đọc đã tắt" };
  return { ok: true, action: cmd.on ? "READONLY_ON" : "READONLY_OFF", next: { ...flags, readOnly: cmd.on }, reason: reason || null };
}

// ---------- Hồ sơ vận hành ----------

export const PROFILE_FIELDS = ["goal", "scope", "dataAllowed", "approvalNeeded", "picUserId", "schedule", "stopCondition"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type AgentProfileInput = Record<ProfileField, string | null>;

const LONG_TEXT_MAX = 5000;
const optText = (max: number) =>
  z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => (typeof v === "string" ? v.trim() : ""))
    .refine((v) => v.length <= max, { message: `Tối đa ${max} ký tự` })
    .transform((v) => (v ? v : null));

export const agentProfileSchema = z.object({
  goal: optText(LONG_TEXT_MAX),
  scope: optText(LONG_TEXT_MAX),
  dataAllowed: optText(LONG_TEXT_MAX),
  approvalNeeded: optText(LONG_TEXT_MAX),
  picUserId: optText(30),
  schedule: optText(500),
  stopCondition: optText(1000),
});

/** Ô hồ sơ đã đổi (so trước / sau) — ghi vào chi tiết log "Sửa hồ sơ". */
export function changedProfileFields(before: Partial<AgentProfileInput> | null, after: AgentProfileInput): ProfileField[] {
  return PROFILE_FIELDS.filter((f) => (before?.[f] ?? null) !== after[f]);
}
