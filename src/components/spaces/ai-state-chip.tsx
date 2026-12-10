import { AI_STATE_META, isAiState } from "@/lib/agent/pipeline";
import { stageChip } from "@/lib/agent/stage-chip";
import type { PointerStepInfo } from "@/lib/agent/human-step-model";
import { WORK_STAGE_TONE_CLASS } from "@/lib/work-stage-model";
import { useTranslations } from "next-intl";

// Chip việc agent làm (nhãn "ai:*" của task / cột subtask.aiState): chữ = GIAI ĐOẠN (Chờ duyệt / Chờ phát hành… — lib/agent/stage-chip.ts,
// lib/work-stage-model.ts), màu theo nhóm giai đoạn; tooltip = bước AI chi tiết (pipeline-chip.ts). Chấm màu = màu bước AI.
// `lastDevComment` (bình luận DEV-AI mới nhất) để nhận ra ca gộp hỏng → viền cam + tooltip "Đang giải xung đột khi gộp".
// Không có trạng thái / tên lạ / việc người tự Done giữa chừng → không hiện gì.

interface AiStateChipProps {
  state: string | null | undefined;
  /** Bình luận DEV-AI mới nhất có nghĩa (pipeline-chip.ts lastDevComment) — chỉ cần khi đang code. */
  lastDevComment?: string | null;
  /** compact = dòng bảng Subtasks: chỉ chấm màu + "AI", chữ đủ ở tooltip. */
  compact?: boolean;
  /** Bước tự thêm việc đang đứng (ai:cho-nguoi / ai:cho-buoc-agent) — chữ chip có tên bước. */
  step?: PointerStepInfo | null;
  /** Trạng thái việc (TODO / IN_PROGRESS / DONE) — thiếu thì coi như đang làm. */
  status?: string | null;
  /** Còn repo đã gộp chưa phát hành / mọi repo đã phát hành (lần gộp work_item_merge). */
  releasePending?: boolean;
  released?: boolean;
}

const WARN_CLASS = "border-orange-300 bg-orange-50 text-orange-800";

export function AiStateChip({ state, lastDevComment = null, compact = false, step = null, status = null, releasePending = false, released = false }: AiStateChipProps) {
  const t = useTranslations("components.spaces.aiStateChip");
  const chip = stageChip({ state, status, releasePending, released, lastDevComment, step });
  if (!chip || !state || !isAiState(state)) return null;
  const hint = `${chip.text} — ${chip.hint}`;
  const dot = <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: AI_STATE_META[state].color }} />;
  if (compact) {
    return (
      <span title={hint} aria-label={t("giaiDoan", { text: chip.text })}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-1.5 py-px text-[10px] font-semibold text-slate-500">
        {dot}
        AI
      </span>
    );
  }
  return (
    <span title={hint} aria-label={t("giaiDoan", { text: chip.text })}
      className={`inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${chip.warn ? WARN_CLASS : WORK_STAGE_TONE_CLASS[chip.tone]}`}>
      {dot}
      <span className="truncate">{chip.text}</span>
    </span>
  );
}
