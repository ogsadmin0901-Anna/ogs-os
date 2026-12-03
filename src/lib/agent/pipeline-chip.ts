// Chip bước dây chuyền AI trên panel việc / subtask, dòng phụ thẻ Agent Control, thông báo ở khối "Duyệt code". THUẦN — có test
// (pipeline-chip.test.ts), client lẫn server dùng chung.
// Ca riêng: PIC duyệt code mà gộp hỏng (PR xung đột với nhánh dev…) → bộ chạy (arena-agent src/roles/dev-merge.ts) ghi
// "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · KEY-12" và đưa việc ai:dang-gop → ai:dang-code; Dev gộp nhánh dev vào nhánh rồi giải xung đột, việc
// đi lại Review → UI/UX → Tester → chờ duyệt code. Không có ca này thì việc chỉ hiện "Đang code" — nhìn như việc thường.

import { AI_STATE_META, AI_STATES, isAiState, type AiState } from "./pipeline";
import { pointerChipText, type PointerStepInfo } from "./human-step-model";

/** neutral = chip trắng + chấm màu của bước; warn = cam; danger = đỏ; success = xanh lá. */
export type PipelineChipTone = "neutral" | "warn" | "danger" | "success";

export interface PipelineChip {
  text: string;
  tone: PipelineChipTone;
  /** Tooltip. */
  hint: string;
}

/** Chữ ngắn, tiếng Việt thường cho từng bước (tooltip vẫn là AI_STATE_META.title đầy đủ). */
export const PIPELINE_CHIP_TEXT: Record<AiState, { text: string; tone: PipelineChipTone }> = {
  "ai:moi": { text: "Chờ PO nhận", tone: "neutral" },
  "ai:dang-phan-tich": { text: "Đang phân tích", tone: "neutral" },
  "ai:cho-lam-ro": { text: "Chờ làm rõ", tone: "neutral" },
  "ai:cho-duyet-spec": { text: "Chờ duyệt spec", tone: "neutral" },
  "ai:spec-san-sang": { text: "Spec sẵn sàng", tone: "neutral" },
  "ai:dang-code": { text: "Đang code", tone: "neutral" },
  "ai:dev-cho-tra-loi": { text: "Dev chờ PO trả lời", tone: "neutral" },
  "ai:cho-review": { text: "Chờ Review", tone: "neutral" },
  "ai:cho-uiux": { text: "Chờ UI/UX", tone: "neutral" },
  "ai:cho-kiem-thu": { text: "Chờ Tester", tone: "neutral" },
  "ai:cho-test": { text: "Chờ người test", tone: "neutral" },
  "ai:cho-duyet-code": { text: "Chờ duyệt code", tone: "neutral" },
  "ai:dang-gop": { text: "Đang gộp", tone: "neutral" },
  // Bước tự thêm: chip có tên bước khi biết (pointerChipText — "Chờ Bình — Người test tay"); chữ này khi chưa tải được bước.
  "ai:cho-buoc-agent": { text: "Agent làm bước thêm", tone: "neutral" },
  "ai:cho-nguoi": { text: "Chờ người làm bước", tone: "neutral" },
  "ai:xong": { text: "Xong", tone: "success" },
  "ai:can-nguoi": { text: "Cần người", tone: "danger" },
};

export const MERGE_CONFLICT_TEXT = "Đang giải xung đột khi gộp";
export const MERGE_CONFLICT_HINT = "Code xung đột với develop khi gộp — Agent Dev đang giải, rồi kiểm lại và cần duyệt lại";
export const MERGE_CONFLICT_NOTICE =
  "Chưa gộp — code xung đột với nhánh develop. Agent Dev đang giải xung đột, sau đó kiểm lại (Review → UI/UX → Tester) và cần duyệt lại.";

const DEV_PREFIX = "🤖 DEV-AI";
/** Dòng đầu bộ chạy ghi khi gộp hỏng (arena-agent pipeline.ts KIND.mergeBack). */
const MERGE_BACK_HEAD = `${DEV_PREFIX} · CẦN CẬP NHẬT NHÁNH`;
const ACK_PREFIX = "🤖 AI · ĐÃ NHẬN";
/**
 * Bình luận DEV-AI không đổi "Dev đang làm gì": "ĐANG SỬA" (Dev nhận sửa — ghi NGAY SAU bình luận gộp hỏng), câu hỏi / trả lời giữa
 * các agent, "ĐÃ NHẬN". Bỏ qua khi tìm bình luận Dev mới nhất — không thì chip "đang giải xung đột" tắt ngay khi Dev bắt đầu giải.
 */
const DEV_CHATTER_KINDS = ["ĐANG SỬA", "CÂU HỎI", "TRẢ LỜI", "ĐÃ NHẬN"] as const;

function firstLine(text: string): string {
  return text.trimStart().split("\n", 1)[0] ?? "";
}

function devKind(text: string): string | null {
  const first = firstLine(text);
  if (!first.startsWith(DEV_PREFIX)) return null;
  return first.split(" · ")[1]?.trim() ?? "";
}

/** 1 bình luận đã bỏ HTML (htmlToText). */
export interface DevCommentInput {
  text: string;
  authorIsBot: boolean;
  createdAt: Date;
}

/**
 * Chữ bình luận DEV-AI mới nhất có nghĩa (bot; bỏ "🤖 AI · ĐÃ NHẬN" và DEV_CHATTER_KINDS). Không có → null. Thứ tự đầu vào tuỳ ý.
 */
export function lastDevComment(comments: readonly DevCommentInput[]): string | null {
  const sorted = [...comments].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const c of sorted) {
    if (!c.authorIsBot || c.text.trimStart().startsWith(ACK_PREFIX)) continue;
    const kind = devKind(c.text);
    if (kind === null || DEV_CHATTER_KINDS.some((k) => kind.startsWith(k))) continue;
    return c.text;
  }
  return null;
}

/** Việc vừa bị trả về vì gộp hỏng: đang code VÀ bình luận Dev mới nhất là "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH". */
export function isMergeConflictReturn(state: string | null | undefined, lastDev: string | null | undefined): boolean {
  return state === AI_STATES.CODING && !!lastDev && firstLine(lastDev).startsWith(MERGE_BACK_HEAD);
}

/**
 * Chip của 1 việc. Không có trạng thái AI / tên lạ → null. `step` = bước tự thêm việc đang đứng (2 trạng thái chung) → chữ có tên bước +
 * ai làm ("Chờ Bình — Người test tay", "Agent UI/UX — Marketing duyệt nội dung").
 */
export function pipelineChip(state: string | null | undefined, lastDev: string | null | undefined, step?: PointerStepInfo | null): PipelineChip | null {
  if (!state || !isAiState(state)) return null;
  if (isMergeConflictReturn(state, lastDev)) return { text: MERGE_CONFLICT_TEXT, tone: "warn", hint: MERGE_CONFLICT_HINT };
  const stepText = pointerChipText(state, step);
  if (stepText) return { text: stepText, tone: "neutral", hint: `AI: ${AI_STATE_META[state].title} — ${step?.title ?? ""}` };
  return { ...PIPELINE_CHIP_TEXT[state], hint: `AI: ${AI_STATE_META[state].title}` };
}

const DETAIL_MAX_LINES = 3;
const DETAIL_MAX_CHARS = 160;
/** Câu mở đầu / dòng "Đã gộp: …" của bộ chạy — đã nói trong MERGE_CONFLICT_NOTICE, không lặp lại. */
const SKIP_LINE = /^(Chưa gộp\b|Đã gộp:)/;
const FAST_FALLBACK = /^Không gộp nhanh được \([^)]*\):\s*/;

function clip(line: string): string {
  return line.length > DETAIL_MAX_CHARS ? `${line.slice(0, DETAIL_MAX_CHARS - 1)}…` : line;
}

/**
 * Lý do / tệp xung đột trong bình luận "CẦN CẬP NHẬT NHÁNH" (chữ đã bỏ HTML, hoặc markdown thô): tối đa 3 dòng, bỏ dòng tiêu đề, câu
 * mở đầu, dòng "Đã gộp", dấu gạch đầu dòng và dấu `code`; "Không gộp nhanh được (…): lý do" rút còn "Không gộp nhanh được: lý do".
 */
export function mergeConflictDetails(text: string): string[] {
  return text
    .split("\n")
    .slice(1)
    .map((l) => l.trim().replace(/^[-*•]\s+/, "").replace(/`/g, "").replace(FAST_FALLBACK, "Không gộp nhanh được: ").trim())
    .filter((l) => l && !SKIP_LINE.test(l))
    .slice(0, DETAIL_MAX_LINES)
    .map(clip);
}

/** Khối "Duyệt code" lúc việc vừa bị trả về vì gộp hỏng: lý do / tệp ngắn gọn (mergeConflictDetails). */
export interface MergeConflictView {
  details: string[];
}

/** Ca gộp hỏng (isMergeConflictReturn) → lý do để hiện; không phải → null. */
export function mergeConflictOf(state: string | null | undefined, lastDev: string | null | undefined): MergeConflictView | null {
  return lastDev && isMergeConflictReturn(state, lastDev) ? { details: mergeConflictDetails(lastDev) } : null;
}
