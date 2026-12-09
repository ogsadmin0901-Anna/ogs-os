// Giai đoạn của việc (docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 3) — TÍNH RA từ trạng thái việc + bước dây
// chuyền AI (nhãn ai:*) + còn repo chưa phát hành không. Không lưu, không thêm status: To do / In progress / Done giữ nguyên cho KPI,
// báo cáo, bộ lọc. THUẦN — client lẫn server dùng chung (chip panel / backlog, API điện thoại, MCP), có test (work-stage-model.test.ts).
// Chữ thường tiếng Việt kinh doanh — không bao giờ lộ "ai:*" cho người dùng.

import { AI_STATE_META, AI_STATES, currentAiState, isAiState, type AiState } from "./agent/pipeline";
import { isClosedStatus } from "@/lib/work-item-status";

export const WORK_STAGE_KEYS = [
  "waiting",
  "spec",
  "clarify",
  "doing",
  "checking",
  "approval",
  "merging",
  "release",
  "needs-human",
  "released",
  "done",
] as const;

export type WorkStageKey = (typeof WORK_STAGE_KEYS)[number];

/** Nhóm màu: xám chờ · xanh dương làm · tím kiểm / duyệt · cam chờ phát hành · đỏ cần người · xanh lá xong. */
export type WorkStageTone = "gray" | "blue" | "purple" | "orange" | "red" | "green";

export interface WorkStage {
  key: WorkStageKey;
  label: string;
  tone: WorkStageTone;
}

export const WORK_STAGE_META: Record<WorkStageKey, { label: string; tone: WorkStageTone }> = {
  waiting: { label: "Hàng chờ", tone: "gray" },
  spec: { label: "Đang viết yêu cầu", tone: "blue" },
  clarify: { label: "Chờ làm rõ", tone: "gray" },
  doing: { label: "Đang làm", tone: "blue" },
  checking: { label: "Chờ kiểm", tone: "purple" },
  approval: { label: "Chờ duyệt", tone: "purple" },
  // Agent đang gộp code vào nhánh dev (ai:dang-gop) — owner 2026-11-27: "đang merge code sao để trạng thái chờ phát hành"; chỉ gộp
  // xong (ai:xong + còn repo chưa phát hành) mới là "Chờ phát hành".
  merging: { label: "Đang gộp code", tone: "blue" },
  release: { label: "Chờ phát hành", tone: "orange" },
  "needs-human": { label: "Cần người", tone: "red" },
  released: { label: "Đã phát hành", tone: "green" },
  // ai:xong mà không có gì để phát hành (việc không khai repo / gộp trước khi có tính năng / quy trình không gộp).
  done: { label: "Xong", tone: "green" },
};

/** Bước AI → giai đoạn (trừ ai:xong — tuỳ phát hành). */
const STAGE_OF_STATE: Record<Exclude<AiState, "ai:xong">, WorkStageKey> = {
  "ai:moi": "waiting",
  "ai:spec-san-sang": "waiting",
  "ai:dang-phan-tich": "spec",
  "ai:cho-duyet-spec": "spec",
  "ai:cho-lam-ro": "clarify",
  "ai:dev-cho-tra-loi": "clarify",
  "ai:dang-code": "doing",
  "ai:cho-review": "checking",
  "ai:cho-uiux": "checking",
  "ai:cho-kiem-thu": "checking",
  "ai:cho-test": "checking",
  "ai:cho-buoc-agent": "checking",
  "ai:cho-duyet-code": "approval",
  "ai:cho-nguoi": "approval",
  "ai:dang-gop": "merging",
  "ai:can-nguoi": "needs-human",
};

export interface WorkStageInput {
  /** TODO | IN_PROGRESS | DONE. */
  status: string;
  /** Nhãn ai:* hiện tại (null = việc thường không qua agent). */
  aiState: string | null | undefined;
  /** Còn lần gộp (work_item_merge) chưa phát hành. */
  releasePending: boolean;
  /** Có lần gộp và mọi lần đã phát hành (phân biệt "Đã phát hành" với "Xong" không có gì để phát hành). */
  released?: boolean;
}

const stageOf = (key: WorkStageKey): WorkStage => ({ key, ...WORK_STAGE_META[key] });

/**
 * Giai đoạn của 1 việc; null = việc thường không agent (chỉ hiện status). Việc đã DONE: chỉ hiện giai đoạn khi bước AI là ai:xong ("Đã
 * phát hành" / "Xong") — người tự bấm Done giữa chừng thì chỉ status nói được.
 */
export function workStage(input: WorkStageInput): WorkStage | null {
  const { status, aiState, releasePending, released = false } = input;
  if (!aiState || !isAiState(aiState)) return null;
  if (aiState === AI_STATES.DONE) {
    if (status !== "DONE" && releasePending) return stageOf("release");
    return stageOf(released && !releasePending ? "released" : "done");
  }
  if (isClosedStatus(status)) return null;
  return stageOf(STAGE_OF_STATE[aiState]);
}

/** Tình trạng phát hành của 1 việc từ các lần gộp: còn chờ / đã phát hành hết (có ít nhất 1 lần gộp). */
export function releaseFlags(merges: ReadonlyArray<{ releasedAt: Date | string | null }>): { releasePending: boolean; released: boolean } {
  const releasePending = merges.some((m) => m.releasedAt === null);
  return { releasePending, released: merges.length > 0 && !releasePending };
}

/** Giai đoạn kèm chữ tooltip (bước AI chi tiết, chữ thường — không phải tên nhãn ai:*). */
export interface WorkStageView extends WorkStage {
  hint: string;
}

/**
 * Giai đoạn của 1 dòng việc đọc từ DB: tên nhãn của việc (chỉ cần nhãn ai:*) + các lần gộp. Danh sách việc (backlog, app điện thoại,
 * MCP, Việc của tôi) dùng chung.
 */
export function workStageOf(row: {
  status: string;
  labelNames: readonly string[];
  merges: ReadonlyArray<{ releasedAt: Date | string | null }>;
}): WorkStageView | null {
  const aiState = currentAiState(row.labelNames);
  const stage = workStage({ status: row.status, aiState, ...releaseFlags(row.merges) });
  return stage && aiState ? { ...stage, hint: AI_STATE_META[aiState].title } : null;
}

/** Giai đoạn có trong danh sách việc (theo thứ tự WORK_STAGE_KEYS) — tuỳ chọn bộ lọc "Giai đoạn" của Backlog. */
export function collectWorkStages(items: ReadonlyArray<{ workStage?: { key: string } | null }>): { key: WorkStageKey; label: string }[] {
  const present = new Set(items.map((i) => i.workStage?.key).filter((k): k is string => !!k));
  return WORK_STAGE_KEYS.filter((k) => present.has(k)).map((k) => ({ key: k, label: WORK_STAGE_META[k].label }));
}

export function isWorkStageKey(value: string): value is WorkStageKey {
  return (WORK_STAGE_KEYS as readonly string[]).includes(value);
}

/** Lớp màu chip theo nhóm (Tailwind) — chip panel / dòng backlog / việc của tôi dùng chung. */
export const WORK_STAGE_TONE_CLASS: Record<WorkStageTone, string> = {
  gray: "border-slate-200 bg-slate-50 text-slate-600",
  blue: "border-blue-200 bg-blue-50 text-blue-700",
  purple: "border-violet-200 bg-violet-50 text-violet-700",
  orange: "border-orange-200 bg-orange-50 text-orange-700",
  red: "border-red-200 bg-red-50 text-red-700",
  green: "border-emerald-200 bg-emerald-50 text-emerald-700",
};
