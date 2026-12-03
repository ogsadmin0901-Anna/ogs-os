// Chip đầu panel việc / subtask (components/spaces/ai-state-chip.tsx): chữ = GIAI ĐOẠN (lib/work-stage-model.ts — "Chờ duyệt", "Chờ
// phát hành"…), tooltip = bước AI chi tiết như chip cũ (pipeline-chip.ts — "Chờ Review", "Đang giải xung đột khi gộp"…). Bước tự thêm
// (ai:cho-nguoi / ai:cho-buoc-agent) hiện kèm tên bước. THUẦN — có test (stage-chip.test.ts).

import { AI_STATES } from "./pipeline";
import { pipelineChip } from "./pipeline-chip";
import type { PointerStepInfo } from "./human-step-model";
import { workStage, type WorkStageKey, type WorkStageTone } from "../work-stage-model";

export interface StageChip {
  key: WorkStageKey;
  text: string;
  tone: WorkStageTone;
  hint: string;
  /** Ca gộp hỏng (Dev đang giải xung đột) — chip viền cam để không trông như việc code thường. */
  warn: boolean;
}

export interface StageChipInput {
  state: string | null | undefined;
  /** Trạng thái việc (TODO / IN_PROGRESS / DONE). Thiếu → coi như đang làm (subtask cũ chưa tải xong). */
  status?: string | null;
  releasePending?: boolean;
  released?: boolean;
  lastDevComment?: string | null;
  step?: PointerStepInfo | null;
}

export function stageChip(input: StageChipInput): StageChip | null {
  const detail = pipelineChip(input.state, input.lastDevComment ?? null, input.step ?? null);
  if (!detail || !input.state) return null;
  const stage = workStage({
    status: input.status ?? "IN_PROGRESS",
    aiState: input.state,
    releasePending: input.releasePending ?? false,
    released: input.released ?? false,
  });
  if (!stage) return null;
  const pointer = input.state === AI_STATES.HUMAN_STEP || input.state === AI_STATES.AGENT_STEP;
  const stepTitle = pointer ? input.step?.title?.trim() : "";
  return {
    key: stage.key,
    text: stepTitle ? `${stage.label} · ${stepTitle}` : stage.label,
    tone: stage.tone,
    hint: stageHint(stage.key, detail.text, detail.hint.replace(/^AI: /, "")),
    warn: detail.tone === "warn",
  };
}

/** Tooltip: bước AI chi tiết, không lặp chữ ("Xong — Xong — …"); phát hành thì nói theo phát hành, không theo nhãn "Xong" cũ. */
function stageHint(key: WorkStageKey, text: string, hint: string): string {
  if (key === "released") return "Đã lên production cho khách dùng";
  if (key === "release" && text === "Xong") return "Đã gộp code — chờ lên production";
  return hint.startsWith(text) ? hint : `${text} — ${hint}`;
}
