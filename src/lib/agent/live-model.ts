// Màn "Agent đang làm gì" (/agents/live — docs/superpowers/specs/2026-11-17-agent-live-board-design.md): luật hiển thị thuần —
// trạng thái làn (mất kết nối sau 5 phút), cột luồng việc theo nhãn ai:*, "có thể kẹt" sau 2 giờ, hàng việc của từng agent, kết quả
// trong bình luận bot, chữ thời gian. THUẦN — client lẫn server dùng chung, có test (live-model.test.ts).

import { isDirectOutputText } from "./direct-work-model";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { isMergeConflictReturn, MERGE_CONFLICT_TEXT } from "@/lib/agent/pipeline-chip";
import type { AgentStatusState } from "@/lib/agent/status-model";

// ---------- Trạng thái làn ----------

/** Thêm 2 trạng thái màn tự suy: offline = quá 5 phút không báo; unknown = bản chạy chưa báo lần nào. */
export type LaneState = AgentStatusState | "offline" | "unknown";
export const OFFLINE_AFTER_MS = 5 * 60_000;

export function laneState(row: { state: string; updatedAt: Date | string } | null, now: Date = new Date()): LaneState {
  if (!row) return "unknown";
  if (now.getTime() - new Date(row.updatedAt).getTime() > OFFLINE_AFTER_MS) return "offline";
  const known: readonly string[] = ["working", "idle", "paused", "waiting", "error"];
  return known.includes(row.state) ? (row.state as AgentStatusState) : "unknown";
}

/** Tông màu: good = xanh lá, calm = xám, hold = vàng, wait = cam, alert = đỏ. */
export type Tone = "good" | "calm" | "hold" | "wait" | "alert";

export const LANE_STATE_META: Record<LaneState, { label: string; tone: Tone }> = {
  working: { label: "Đang làm", tone: "good" },
  idle: { label: "Rảnh, chờ việc", tone: "calm" },
  paused: { label: "Tạm nghỉ", tone: "hold" },
  waiting: { label: "Đang chờ máy", tone: "wait" },
  error: { label: "Vừa gặp lỗi", tone: "alert" },
  offline: { label: "Mất kết nối", tone: "alert" },
  unknown: { label: "Chưa báo trạng thái", tone: "calm" },
};

// ---------- Chữ thời gian ----------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const VN_OFFSET_MS = 7 * HOUR;

/** Đã bao lâu kể từ `from`: "vừa xong" · "12 phút" · "2 giờ 5 phút" · "3 ngày". */
export function elapsedLabel(from: Date | string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(from).getTime());
  if (ms < MINUTE) return "vừa xong";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} phút`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.floor((ms % HOUR) / MINUTE);
    return m ? `${h} giờ ${m} phút` : `${h} giờ`;
  }
  return `${Math.floor(ms / DAY)} ngày`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Giờ VN "12:51"; khác ngày VN với `now` → "12:51 18/11". */
export function clockLabel(at: Date | string, now: Date = new Date()): string {
  const vn = new Date(new Date(at).getTime() + VN_OFFSET_MS);
  const today = new Date(now.getTime() + VN_OFFSET_MS);
  const time = `${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
  const sameDay = vn.toISOString().slice(0, 10) === today.toISOString().slice(0, 10);
  return sameDay ? time : `${time} ${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}`;
}

/** 00:00 giờ VN của ngày chứa `now`. */
export function vnTodayStart(now: Date = new Date()): Date {
  const key = new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
  return new Date(new Date(`${key}T00:00:00.000Z`).getTime() - VN_OFFSET_MS);
}

// ---------- Luồng việc (cột) ----------

export const PIPELINE_COLUMNS = [
  { key: "needs-human", title: "Cần người" },
  { key: "po", title: "Chờ PO" },
  { key: "code", title: "Đang code" },
  { key: "review", title: "Review" },
  { key: "uiux", title: "UI/UX" },
  { key: "tester", title: "Tester" },
  { key: "approve", title: "Chờ duyệt code" },
  { key: "merge", title: "Đang gộp" },
  { key: "done", title: "Xong hôm nay" },
] as const;
export type ColumnKey = (typeof PIPELINE_COLUMNS)[number]["key"];

const COLUMN_OF: Record<AiState, ColumnKey> = {
  "ai:can-nguoi": "needs-human",
  "ai:moi": "po",
  "ai:dang-phan-tich": "po",
  "ai:cho-lam-ro": "po",
  "ai:cho-duyet-spec": "po",
  "ai:spec-san-sang": "code",
  "ai:dang-code": "code",
  "ai:dev-cho-tra-loi": "code",
  "ai:cho-review": "review",
  "ai:cho-uiux": "uiux",
  "ai:cho-kiem-thu": "tester",
  "ai:cho-test": "tester",
  "ai:cho-duyet-code": "approve",
  "ai:dang-gop": "merge",
  // Bước tự thêm của quy trình: bước agent nằm trong khúc kiểm (cột Review), bước người chờ người như Chờ duyệt code.
  "ai:cho-buoc-agent": "review",
  "ai:cho-nguoi": "approve",
  "ai:xong": "done",
};

export function columnOf(state: AiState): ColumnKey {
  return COLUMN_OF[state];
}

/** Câu ngắn cho người xem (không thuật ngữ) — dòng phụ trên thẻ việc. */
export const STATE_PLAIN: Record<AiState, string> = {
  "ai:moi": "Chờ PO nhận",
  "ai:dang-phan-tich": "PO đang viết yêu cầu",
  "ai:cho-lam-ro": "PO đang hỏi người",
  "ai:cho-duyet-spec": "Chờ người duyệt yêu cầu",
  "ai:spec-san-sang": "Chờ Dev nhận",
  "ai:dang-code": "Dev đang code",
  "ai:dev-cho-tra-loi": "Dev đợi PO trả lời",
  "ai:cho-review": "Đang soát code",
  "ai:cho-uiux": "Đang kiểm giao diện",
  "ai:cho-kiem-thu": "Đang chạy thử",
  "ai:cho-test": "Chờ người test",
  "ai:cho-duyet-code": "Chờ người duyệt code",
  "ai:dang-gop": "Đang gộp code",
  "ai:cho-buoc-agent": "Agent đang làm bước thêm của quy trình",
  "ai:cho-nguoi": "Chờ người làm bước của quy trình",
  "ai:xong": "Xong",
  "ai:can-nguoi": "Cần người giúp",
};

/**
 * Dòng phụ thẻ việc: STATE_PLAIN, trừ ca gộp hỏng — đang code mà bình luận Dev mới nhất (lastDevComment) là "CẦN CẬP NHẬT NHÁNH" →
 * "Đang giải xung đột khi gộp" (pipeline-chip.ts), để thẻ không trông như việc code thường.
 */
export function plainOf(state: AiState, lastDev: string | null = null): string {
  return isMergeConflictReturn(state, lastDev) ? MERGE_CONFLICT_TEXT : STATE_PLAIN[state];
}

export const STUCK_AFTER_MS = 2 * HOUR;

/** Ở 1 bước quá 2 giờ → "có thể kẹt". Cột Xong / Cần người không tính (Cần người đã đỏ sẵn). */
export function isStuck(since: Date | string, column: ColumnKey, now: Date = new Date()): boolean {
  if (column === "done" || column === "needs-human") return false;
  return now.getTime() - new Date(since).getTime() > STUCK_AFTER_MS;
}

/**
 * Lúc việc vào trạng thái hiện tại. Lịch sử aiState không ghi mọi lần đổi, nên: dòng lịch sử MỚI NHẤT có newValue = trạng thái hiện
 * tại thì lấy lúc đó; không thì updatedAt (đổi nhãn / cột aiState chạm updatedAt). `activities` mới → cũ.
 */
export function stateSince(
  activities: readonly { newValue: string | null; createdAt: Date }[],
  current: AiState,
  updatedAt: Date,
): Date {
  const latest = activities[0];
  return latest && latest.newValue === current ? latest.createdAt : updatedAt;
}

// ---------- Thanh bước của việc đang làm ----------

/** Tên ngắn 8 bước (owner chốt 2026-11-17) — thanh bước luôn ghi "Bước 4/8 · UI/UX", không bao giờ chỉ "4/8". */
export const STAGES = ["Spec (PO phân tích)", "Code", "Review", "UI/UX", "Tester", "Chờ duyệt code", "Gộp", "Xong"] as const;

const STAGE_OF: Partial<Record<ColumnKey, number>> = { po: 0, code: 1, review: 2, uiux: 3, tester: 4, approve: 5, merge: 6, done: 7 };

/** Vị trí của trạng thái trên thanh bước (0…7); Cần người / không rõ → null. */
export function stageIndex(state: AiState | null): number | null {
  if (!state) return null;
  return STAGE_OF[columnOf(state)] ?? null;
}

/** Bước việc đã chọn rõ "Bỏ qua" (Agent UI/UX / Agent Tester — lib/agent/run-checks-model.ts) → thanh bước ghi "bỏ qua". */
export function skippedStages(checks: { runUiux: boolean | null; runTester: boolean | null }): number[] {
  return [checks.runUiux === false && STAGES.indexOf("UI/UX"), checks.runTester === false && STAGES.indexOf("Tester")].filter(
    (i): i is number => typeof i === "number",
  );
}

/** Nhãn thanh bước: "Bước 4/8 · UI/UX". */
export function stageLabel(at: number): string {
  return `Bước ${at + 1}/${STAGES.length} · ${STAGES[at]}`;
}

// ---------- Ước lượng thời gian của bước đang chạy ----------

/** Lấy mẫu trong 14 ngày gần nhất; cần ≥ 3 lượt chạy thành công mới ước lượng. */
export const ETA_WINDOW_MS = 14 * DAY;
export const ETA_MIN_SAMPLES = 3;

/** 1 lượt chạy đã báo (agent_usage_run). */
export interface UsageSample {
  agentName: string;
  role: string;
  step: string;
  durationMs: number;
  ok: boolean;
  createdAt: Date | string;
}

/** Ước lượng cho bước đang chạy: `typicalMs` = trung vị; null = chưa đủ dữ liệu. */
export interface StepEta {
  typicalMs: number | null;
  samples: number;
}

/** Trung vị; mảng rỗng → null. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Thời gian thường lệ của 1 bước: trung vị durationMs các lượt ok cùng `step` của chính bản chạy (agentName) trong 14 ngày; không đủ
 * 3 mẫu → cùng vai (mọi bản chạy); vẫn không đủ → typicalMs null.
 */
export function estimateStep(
  runs: readonly UsageSample[],
  target: { agentName: string; role: string | null; step: string },
  now: Date = new Date(),
): StepEta {
  const from = now.getTime() - ETA_WINDOW_MS;
  const pool = runs.filter((r) => r.ok && r.step === target.step && new Date(r.createdAt).getTime() >= from);
  const own = pool.filter((r) => r.agentName === target.agentName);
  if (own.length >= ETA_MIN_SAMPLES) return { typicalMs: median(own.map((r) => r.durationMs)), samples: own.length };
  const sameRole = target.role ? pool.filter((r) => r.role === target.role) : [];
  if (sameRole.length >= ETA_MIN_SAMPLES) return { typicalMs: median(sameRole.map((r) => r.durationMs)), samples: sameRole.length };
  return { typicalMs: null, samples: Math.max(own.length, sameRole.length) };
}

/** "~12 phút" · "~1 giờ 5 phút" (làm tròn phút, tối thiểu 1 phút). */
export function durationLabel(ms: number): string {
  const min = Math.max(1, Math.round(ms / MINUTE));
  if (min < 60) return `~${min} phút`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `~${h} giờ ${m} phút` : `~${h} giờ`;
}

export type EtaView = { kind: "estimate"; text: string } | { kind: "late"; text: string } | { kind: "none"; text: string };

/** Câu ước lượng cho bước đang chạy (bắt đầu lúc `since`): đúng hạn / quá thường lệ / chưa đủ dữ liệu. */
export function etaView(eta: StepEta, since: Date | string, now: Date = new Date()): EtaView {
  if (eta.typicalMs === null) return { kind: "none", text: "chưa đủ dữ liệu để ước lượng" };
  const typical = durationLabel(eta.typicalMs);
  const endsAt = new Date(new Date(since).getTime() + eta.typicalMs);
  if (endsAt.getTime() < now.getTime()) return { kind: "late", text: `đang lâu hơn thường lệ (${typical})` };
  return { kind: "estimate", text: `thường ${typical} · dự kiến xong ~${clockLabel(endsAt, now)}` };
}

// ---------- Hàng việc của từng agent ----------

export type QueueGroup = "doing" | "todo" | "waiting";
export interface QueuePlace {
  group: QueueGroup;
  /** Lý do đang đợi (chip). */
  reason?: string;
  tone?: Tone;
}

/** Vai tự nhận việc trong hàng chung theo bước (không cần được giao). */
export const CHECKER_QUEUE_STATE = {
  review: AI_STATES.REVIEW,
  uiux: AI_STATES.UIUX,
  tester: AI_STATES.QA,
} as const satisfies Record<string, AiState>;
export type CheckerRole = keyof typeof CHECKER_QUEUE_STATE;
export const isCheckerRole = (role: string | null): role is CheckerRole => role === "review" || role === "uiux" || role === "tester";

const DOING_STATES: readonly AiState[] = [AI_STATES.ANALYZING, AI_STATES.CODING, AI_STATES.MERGING];
const TODO_STATES: readonly AiState[] = [AI_STATES.NEW, AI_STATES.SPEC_READY];
const WAIT_REASON: Partial<Record<AiState, { reason: string; tone: Tone }>> = {
  "ai:dev-cho-tra-loi": { reason: "Đợi PO trả lời", tone: "wait" },
  "ai:cho-lam-ro": { reason: "Đợi người trả lời", tone: "wait" },
  "ai:cho-duyet-spec": { reason: "Đợi người duyệt yêu cầu", tone: "wait" },
  "ai:cho-review": { reason: "Đang qua kiểm", tone: "calm" },
  "ai:cho-uiux": { reason: "Đang qua kiểm", tone: "calm" },
  "ai:cho-kiem-thu": { reason: "Đang qua kiểm", tone: "calm" },
  "ai:cho-test": { reason: "Đợi người test", tone: "wait" },
  "ai:cho-duyet-code": { reason: "Đợi người duyệt code", tone: "wait" },
  "ai:cho-buoc-agent": { reason: "Đang qua kiểm", tone: "calm" },
  "ai:cho-nguoi": { reason: "Đợi người làm bước", tone: "wait" },
  "ai:can-nguoi": { reason: "Cần người", tone: "alert" },
};

/**
 * Việc ĐƯỢC GIAO cho bot nằm ở nhóm nào: chưa có trạng thái AI / chờ nhận → Chưa làm; đang phân tích / code / gộp → Đang làm; các
 * bước chờ (PO, người, vòng kiểm, Cần người) → Đang đợi + lý do; Xong → không hiện. Việc trong hàng chung của vai kiểm (Review /
 * UI-UX / Tester) không qua hàm này — luôn là Chưa làm.
 */
export function queuePlaceOf(state: AiState | null): QueuePlace | null {
  if (state === null || TODO_STATES.includes(state)) return { group: "todo" };
  if (DOING_STATES.includes(state)) return { group: "doing" };
  const wait = WAIT_REASON[state];
  return wait ? { group: "waiting", ...wait } : null;
}

/**
 * Việc giao thẳng (chưa có trạng thái AI) mà bot được giao đã trả lời xong (KẾT QUẢ / TÌM HIỂU / CẦN THÊM THÔNG TIN — direct-work) và
 * chưa có người nói thêm → Đang đợi người, không phải Chưa làm. `comments` mới nhất trước; bỏ qua dòng "🤖 AI · ĐÃ NHẬN". THUẦN.
 */
export function directReplyWait(comments: readonly { byAssignee: boolean; isBot: boolean; text: string }[]): QueuePlace | null {
  const last = comments.find((c) => !(c.isBot && c.text.trimStart().startsWith("🤖 AI · ĐÃ NHẬN")));
  if (!last || !last.byAssignee || !isDirectOutputText(last.text)) return null;
  return /CẦN THÊM THÔNG TIN/.test(last.text.split("\n", 1)[0] ?? "")
    ? { group: "waiting", reason: "Chờ người bổ sung thông tin", tone: "wait" }
    : { group: "waiting", reason: "Chờ người xem kết quả", tone: "wait" };
}

// ---------- Kết quả trong bình luận bot ----------

export type OutcomeKind = "done" | "passed" | "returned" | "needs-human" | "error";
export interface Outcome {
  kind: OutcomeKind;
  label: string;
  /** Mã việc ghi trên dòng đầu (nếu có). */
  code: string | null;
}

const OUTCOME_OF: Record<string, { kind: OutcomeKind; label: string }> = {
  "HOÀN THÀNH": { kind: "done", label: "Làm xong" },
  "ĐÃ SỬA": { kind: "done", label: "Đã sửa xong" },
  "ĐÃ GỘP": { kind: "done", label: "Đã gộp code" },
  "KẾT QUẢ": { kind: "done", label: "Có kết quả" },
  "TÌM HIỂU": { kind: "done", label: "Đã tìm hiểu xong" },
  PLAN: { kind: "done", label: "Đã lên kế hoạch" },
  "ĐÃ VIẾT SPEC": { kind: "done", label: "Đã viết yêu cầu" },
  "BẢN NHÁP": { kind: "done", label: "Đã viết bản nháp" },
  "ĐẠT": { kind: "passed", label: "Kiểm đạt" },
  "TRẢ VỀ": { kind: "returned", label: "Trả về để sửa" },
  "CẦN NGƯỜI": { kind: "needs-human", label: "Cần người giúp" },
  "LỖI": { kind: "error", label: "Gặp lỗi" },
};

const CODE_RE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/;

/**
 * Dòng đầu bình luận bot "🤖 DEV-AI · HOÀN THÀNH · KEY-12" (hoặc "🤖 TEST-AI · ĐẠT — …") → kết quả. Không phải kết quả (câu hỏi,
 * đã nhận, làm tiếp…) → null. `text` = chữ thường (đã bỏ HTML).
 */
export function parseOutcome(text: string): Outcome | null {
  const first = text.trimStart().split("\n")[0] ?? "";
  if (!first.startsWith("🤖")) return null;
  const all = first.split("·").map((p) => p.trim());
  // Bước agent tự thêm của quy trình: "🤖 UIUX-AI · “Tên bước” · ĐẠT · KEY-12" — bỏ phần tên bước.
  const parts = /^“.*”$/.test(all[1] ?? "") ? [all[0], ...all.slice(2)] : all;
  if (parts.length < 2) return null;
  const kind = parts[1].split(/\s+[—-]\s+/)[0].trim().toUpperCase();
  const hit = OUTCOME_OF[kind];
  if (!hit) return null;
  const code = parts.slice(2).map((p) => p.split(/\s/)[0]).find((p) => CODE_RE.test(p)) ?? null;
  return { ...hit, code: code?.toUpperCase() ?? null };
}

/** Bình luận "trả về" của vai kiểm (đếm "lần trả về hôm nay"). */
export const RETURN_PREFIXES = ["🤖 REVIEW-AI · TRẢ VỀ", "🤖 UIUX-AI · TRẢ VỀ", "🤖 TEST-AI · TRẢ VỀ"] as const;
