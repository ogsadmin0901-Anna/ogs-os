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
  ctx: { hasOwner: boolean } = { hasOwner: true },
): { ok: true; action: ControlAction; next: AgentControlFlags; reason: string | null } | { ok: false; error: string } {
  const reason = cmd.reason.trim().slice(0, REASON_MAX);
  if (cmd.kind !== "READONLY") {
    if (!reason) return { ok: false, error: cmd.kind === "STOP" ? "Nhập lý do dừng agent" : "Nhập lý do chạy lại agent" };
    if (cmd.kind === "STOP" && flags.stopped) return { ok: false, error: "Agent đã ở trạng thái Đã dừng" };
    if (cmd.kind === "RESUME" && !flags.stopped) return { ok: false, error: "Agent đang chạy — không cần Chạy lại" };
    // OGS-206: bật agent phải có Agent owner (người thật) — chặn ở máy chủ, kể cả khi gọi thẳng action.
    if (cmd.kind === "RESUME" && !canEnable(ctx.hasOwner)) return { ok: false, error: OWNER_REQUIRED_MESSAGE };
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

// ---------- OGS-206: Agent owner + trần chi phí (₫) ----------
// Agent owner = ô picUserId của hồ sơ (người thật đang hoạt động). Trần mỗi việc / trần tháng là số nguyên ₫ (1–2.000.000.000), CEO đặt;
// chi phí USD (AgentUsageRun.costUsd, bộ chạy báo) đổi sang ₫ bằng tỷ giá hiện tại trong cấu hình (SystemConfig "agent.cost.usdVndRate")
// rồi làm tròn. KHÔNG có số trần / tỷ giá mặc định trong code: chưa đặt = không kiểm.

export const OWNER_REQUIRED_MESSAGE = "Cần chọn Agent owner trước khi bật agent";
export const OWNER_NOT_HUMAN_MESSAGE = "Agent owner phải là tài khoản người thật đang hoạt động";
export const OWNER_REMOVE_RUNNING_MESSAGE = "Agent đang chạy — Dừng agent trước khi bỏ Agent owner";

/** Bật được agent khi đã có Agent owner. */
export function canEnable(owner: string | boolean | null | undefined): boolean {
  return typeof owner === "string" ? owner.trim().length > 0 : owner === true;
}

/** Bỏ owner (có → không) khi agent đang chạy → từ chối (phải Dừng trước). */
export function ownerRemovalBlocked(before: { picUserId: string | null; stopped: boolean } | null, nextOwner: string | null): boolean {
  if (!before?.picUserId || nextOwner) return false;
  return !before.stopped;
}

/** Lý do đang dừng. MANUAL = người bấm Dừng; MONTHLY_CAP = OS tự dừng vì chạm trần tháng. */
export const PAUSE_REASONS = ["MANUAL", "MONTHLY_CAP"] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

export function parsePauseReason(v: unknown): PauseReason | null {
  return typeof v === "string" && (PAUSE_REASONS as readonly string[]).includes(v) ? (v as PauseReason) : null;
}

/** Khoá cấu hình tỷ giá USD→₫ (bảng system_config). */
export const USD_VND_RATE_KEY = "agent.cost.usdVndRate";

export const COST_CAP_MIN = 1;
export const COST_CAP_MAX = 2_000_000_000;
/** Tỷ giá tối đa nhận (chặn gõ nhầm thêm số 0) — không phải tỷ giá mặc định. */
export const USD_VND_RATE_MAX = 10_000_000;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const COST_CAP_INVALID = "Trần chi phí là số nguyên ₫ từ 1 đến 2.000.000.000";
export const USD_VND_RATE_INVALID = "Tỷ giá USD→₫ phải là số dương";

/**
 * Ô trần (₫): rỗng / null → null (chưa đặt); số nguyên 1–2.000.000.000 (nhận cả chuỗi "2.000.000" có dấu chấm / phẩy / khoảng trắng
 * phân cách nghìn). Sai → lỗi.
 */
export function parseCostCap(raw: unknown): ParseResult<number | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string") {
    const t = raw.replace(/[\s.,₫]/g, "");
    if (!t) return { ok: true, value: null };
    if (!/^\d+$/.test(t)) return { ok: false, error: COST_CAP_INVALID };
    n = Number(t);
  } else return { ok: false, error: COST_CAP_INVALID };
  if (!Number.isSafeInteger(n) || n < COST_CAP_MIN || n > COST_CAP_MAX) return { ok: false, error: COST_CAP_INVALID };
  return { ok: true, value: n };
}

/** Tỷ giá: số dương (cho phép phần thập phân, dấu "." hoặc ","), ≤ USD_VND_RATE_MAX. Trả chuỗi chuẩn để lưu ("25400.5"). */
export function parseUsdVndRate(raw: unknown): ParseResult<string> {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim().replace(/\s/g, "").replace(",", ".") : "";
  if (!/^\d+(\.\d{1,6})?$/.test(text)) return { ok: false, error: USD_VND_RATE_INVALID };
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0 || n > USD_VND_RATE_MAX) return { ok: false, error: USD_VND_RATE_INVALID };
  return { ok: true, value: String(n) };
}

/** Giá trị đã lưu → tỷ giá (null = chưa đặt / hỏng → không đổi được sang ₫). */
export function rateOf(stored: string | null | undefined): number | null {
  if (!stored) return null;
  const r = parseUsdVndRate(stored);
  return r.ok ? Number(r.value) : null;
}

/** USD → ₫ (làm tròn). Chưa có tỷ giá → null. Lượt không có costUsd tính là 0. */
export function usdToVnd(usd: number | null | undefined, rate: number | null): number | null {
  if (rate === null || !(rate > 0)) return null;
  const v = typeof usd === "number" && Number.isFinite(usd) ? usd : 0;
  return Math.round(v * rate);
}

export type CapAction = "blockTask" | "pauseAgent";

export interface CapCheckInput {
  /** Tỷ giá hiện tại; null = chưa đặt → không kiểm trần nào. */
  rate: number | null;
  /** Tổng costUsd của agent trên việc của lượt vừa báo (null = lượt không gắn việc). */
  taskCostUsd: number | null;
  /** Tổng costUsd của agent trong tháng dương lịch hiện tại (giờ VN). */
  monthCostUsd: number;
  capPerTaskVnd: number | null;
  capMonthlyVnd: number | null;
  /** Việc đã ở "Cần người" (hoặc đã Xong) → không chuyển / báo lại. */
  taskAlreadyBlocked: boolean;
  /** Agent đang có cờ Dừng (người bấm hay trần tháng) → không dừng / báo lại. */
  agentStopped: boolean;
}

/**
 * Kiểm 2 trần sau mỗi lượt chạy → hành động: [] (none) · "blockTask" (việc sang "Cần người", báo Agent owner) · "pauseAgent" (Dừng agent,
 * pauseReason MONTHLY_CAP, báo owner + CEO). Có thể cả hai. Chạm trần = chi phí ≥ trần. Lượt đang chạy không bị cắt — chặn từ lượt sau.
 */
export function checkCostCaps(i: CapCheckInput): CapAction[] {
  if (i.rate === null) return [];
  const out: CapAction[] = [];
  if (i.capPerTaskVnd !== null && i.taskCostUsd !== null && !i.taskAlreadyBlocked) {
    const vnd = usdToVnd(i.taskCostUsd, i.rate);
    if (vnd !== null && vnd >= i.capPerTaskVnd) out.push("blockTask");
  }
  if (i.capMonthlyVnd !== null && !i.agentStopped) {
    const vnd = usdToVnd(i.monthCostUsd, i.rate);
    if (vnd !== null && vnd >= i.capMonthlyVnd) out.push("pauseAgent");
  }
  return out;
}

/**
 * CEO lưu Trần tháng mới: agent đang tạm dừng VÌ TRẦN THÁNG tự chạy lại khi trần mới > chi phí tháng hiện tại (₫). Dừng tay (MANUAL),
 * bỏ trần (null) hay chưa có tỷ giá → không tự chạy lại.
 */
export function shouldAutoResume(i: { stopped: boolean; pauseReason: PauseReason | null; newCapMonthlyVnd: number | null; monthCostVnd: number | null }): boolean {
  return i.stopped && i.pauseReason === "MONTHLY_CAP" && i.newCapMonthlyVnd !== null && i.monthCostVnd !== null && i.newCapMonthlyVnd > i.monthCostVnd;
}

/** Tỷ lệ chi phí tháng / trần: ≥ 80% → chữ đỏ. Chưa có trần / chưa đổi được ₫ → false. */
export const COST_WARN_RATIO = 0.8;
export function costNearCap(costVnd: number | null, capVnd: number | null): boolean {
  return costVnd !== null && capVnd !== null && capVnd > 0 && costVnd >= capVnd * COST_WARN_RATIO;
}

// ---------- Tháng dương lịch, giờ Asia/Ho_Chi_Minh (UTC+7, không đổi giờ mùa hè) ----------

const VN_OFFSET_MS = 7 * 3_600_000;

/** "YYYY-MM" của thời điểm `d` theo giờ VN. */
export function vnMonthOf(d: Date): string {
  return new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 7);
}

/** "YYYY-MM" hợp lệ (năm 2000–2999) → chính nó; sai → null. */
export function parseMonth(v: unknown): string | null {
  return typeof v === "string" && /^2\d{3}-(0[1-9]|1[0-2])$/.test(v) ? v : null;
}

/** Khoảng [from, to) theo UTC của tháng "YYYY-MM" giờ VN. */
export function vnMonthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1) - VN_OFFSET_MS), to: new Date(Date.UTC(y, m, 1) - VN_OFFSET_MS) };
}

/** Khoảng [from, to) của ngày (giờ VN) chứa `d`. */
export function vnDayRange(d: Date): { from: Date; to: Date } {
  const day = new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - VN_OFFSET_MS);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}

/** Số dòng mỗi trang của Nhật ký chi phí. */
export const COST_LOG_PAGE_SIZE = 50;
