// Agent PO chấm Reach / Impact / Effort + viết spec cho mục trên bảng Feedback
// (docs/superpowers/specs/2026-11-11-feedback-po-score-design.md). Luật THUẦN (client + server) — có test:
//  - bot nào làm (feedbackOwnerBot — 1 bot cho toàn bộ bảng Feedback, không cần là thành viên space);
//  - mục nào cần (chấm) lại (needsFeedbackScore) và khi nào PUT bị chặn (feedbackScoreBlocker);
//  - kiểm body PUT (parseFeedbackScore), tham số limit (parseFeedbackLimit);
//  - mô tả work item khi Approved có spec (feedbackWorkItemHtml).
// Câu truy vấn của hàng chấm (lib/agent/feedback.ts) viết lại đúng luật needsFeedbackScore bằng SQL — sửa 1 chỗ thì sửa cả 2.

import { markdownToHtml } from "@/lib/agent/markdown";
import { discoveryOwnerBot, type PlanBot } from "@/lib/discovery-queue";
import { FEEDBACK_SCALE_KEYS, type FeedbackScaleKey } from "@/lib/feedback-scales";

/** Trạng thái chưa quyết — PO còn chấm được. Approved / Rejected / Converted = người đã quyết. */
export const FEEDBACK_OPEN_STATUSES = ["NEW", "REVIEWING", "DISCOVERY"] as const;

export function isFeedbackOpenStatus(status: string): boolean {
  return (FEEDBACK_OPEN_STATUSES as readonly string[]).includes(status);
}

/**
 * Bot làm cho toàn bộ bảng Feedback: bot canPlan (token còn hạn, chưa thu hồi) có username nhỏ nhất — một bot duy nhất, tránh 2 bot
 * chấm cùng mục. `bots` = mọi bot canPlan (không lọc theo space). Không có bot → null.
 */
export function feedbackOwnerBot(bots: readonly PlanBot[]): string | null {
  return discoveryOwnerBot({ projectPlannerId: null }, bots);
}

export function isFeedbackOwnerBot(botId: string, bots: readonly PlanBot[]): boolean {
  return feedbackOwnerBot(bots) === botId;
}

export interface FeedbackScoreFacts {
  scoredAt: Date | null;
  /** Người chấm lần cuối là bot (có agent_token). Người bị xoá (scoredById null) → false. */
  scoredByBot: boolean;
  /** Bình luận / insight mới nhất của NGƯỜI (không phải bot). */
  lastHumanActivityAt: Date | null;
}

/**
 * Cần PO (chấm + viết spec) lại: chưa ai chấm; hoặc bot chấm lần cuối mà NGƯỜI bình luận / thêm insight sau đó. Người đã chấm tay →
 * không bao giờ (người đã quyết điểm).
 */
export function needsFeedbackScore(f: FeedbackScoreFacts): boolean {
  if (!f.scoredAt) return true;
  if (!f.scoredByBot) return false;
  return f.lastHumanActivityAt !== null && f.lastHumanActivityAt.getTime() > f.scoredAt.getTime();
}

/** Lý do PUT /feedback/<id>/score bị chặn (409): người đã quyết, hoặc người đã chấm tay. null = được ghi. */
export function feedbackScoreBlocker(f: { status: string; scoredAt: Date | null; scoredByBot: boolean }): string | null {
  if (!isFeedbackOpenStatus(f.status)) return "Mục đã được quyết (Approved / Rejected) — PO không chấm lại";
  if (f.scoredAt && !f.scoredByBot) return "Người đã chấm tay — PO không ghi đè";
  return null;
}

export type FeedbackScoreReasons = Record<FeedbackScaleKey, string>;

export interface FeedbackScoreInput {
  reach: number;
  impact: number;
  effort: number;
  reasons: FeedbackScoreReasons;
  spec: string;
}

export const FEEDBACK_REASON_MAX = 500;
export const FEEDBACK_SPEC_MIN = 50;
export const FEEDBACK_SPEC_MAX = 20000;

/** Thang điểm từng trục: Reach 0–5 (0 = chưa release), Impact / Effort 1–5. */
const SCORE_RANGE: Record<FeedbackScaleKey, { label: string; min: number; max: number }> = {
  reach: { label: "Reach", min: 0, max: 5 },
  impact: { label: "Impact", min: 1, max: 5 },
  effort: { label: "Effort", min: 1, max: 5 },
};

/** Kiểm body PUT /feedback/<id>/score. Sai → Error câu tiếng Việt rõ (route đổi thành 400). */
export function parseFeedbackScore(input: unknown): FeedbackScoreInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Body phải là JSON object");
  const raw = input as Record<string, unknown>;
  const rawReasons = raw.reasons && typeof raw.reasons === "object" && !Array.isArray(raw.reasons) ? (raw.reasons as Record<string, unknown>) : null;
  if (!rawReasons) throw new Error("Thiếu reasons { reach, impact, effort }");
  const scores = {} as Record<FeedbackScaleKey, number>;
  const reasons = {} as FeedbackScoreReasons;
  for (const key of FEEDBACK_SCALE_KEYS) {
    const { label, min, max } = SCORE_RANGE[key];
    const v = raw[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new Error(`${label} phải là số nguyên từ ${min} đến ${max}`);
    const reason = typeof rawReasons[key] === "string" ? (rawReasons[key] as string).trim() : "";
    if (!reason) throw new Error(`Nhập lý do cho ${label} (reasons.${key})`);
    if (reason.length > FEEDBACK_REASON_MAX) throw new Error(`Lý do của ${label} tối đa ${FEEDBACK_REASON_MAX} ký tự`);
    scores[key] = v;
    reasons[key] = reason;
  }
  const spec = typeof raw.spec === "string" ? raw.spec.trim() : "";
  if (spec.length < FEEDBACK_SPEC_MIN || spec.length > FEEDBACK_SPEC_MAX) {
    throw new Error(`spec (Markdown) phải dài ${FEEDBACK_SPEC_MIN}–${FEEDBACK_SPEC_MAX} ký tự`);
  }
  return { ...scores, reasons, spec };
}

/** Lý do đã lưu (idea.scoreReasons, jsonb) → đủ 3 chuỗi, không thì null (dữ liệu lạ không làm hỏng màn hình / API). */
export function readScoreReasons(raw: unknown): FeedbackScoreReasons | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!FEEDBACK_SCALE_KEYS.every((k) => typeof r[k] === "string")) return null;
  return { reach: r.reach as string, impact: r.impact as string, effort: r.effort as string };
}

export const FEEDBACK_LIST_DEFAULT = 10;
export const FEEDBACK_LIST_MAX = 50;

/** `?limit=` của GET /feedback: trống → 10, quá 50 → 50, không phải số nguyên dương → Error. */
export function parseFeedbackLimit(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === "") return FEEDBACK_LIST_DEFAULT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error("limit phải là số nguyên dương");
  return Math.min(n, FEEDBACK_LIST_MAX);
}

/** Cắt chuỗi về tối đa `max` ký tự (thêm "…" khi cắt). */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Chữ thuần (mô tả feedback gõ trong ô textarea) → HTML: dòng trống tách đoạn, xuống dòng giữ nguyên. */
function plainToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("");
}

/**
 * Mô tả work item tạo khi Approved: có spec PO → spec (Markdown → HTML như API agent làm cho mô tả task) + đoạn "Feedback gốc" (mô tả
 * người gửi, nếu có); không có spec → null (giữ như cũ — mô tả gốc).
 */
export function feedbackWorkItemHtml(specMd: string | null, originalDescription: string | null): string | null {
  const spec = specMd?.trim();
  if (!spec) return null;
  const original = originalDescription?.trim();
  return markdownToHtml(spec) + (original ? `<h2>Feedback gốc</h2>${plainToHtml(original)}` : "");
}
