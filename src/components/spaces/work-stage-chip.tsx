import { WORK_STAGE_TONE_CLASS, type WorkStageTone } from "@/lib/work-stage-model";
import { useTranslations } from "next-intl";

// Chip giai đoạn của việc (lib/work-stage-model.ts) cạnh status: dòng backlog / sprint, Việc của tôi. Chữ = giai đoạn (tiếng Việt kinh
// doanh), tooltip = bước AI chi tiết. Không có giai đoạn (việc thường) → không hiện gì.

interface WorkStageChipProps {
  stage: { label: string; tone: WorkStageTone; hint?: string } | null | undefined;
  className?: string;
}

export function WorkStageChip({ stage, className = "" }: WorkStageChipProps) {
  const t = useTranslations("components.spaces.workStageChip");
  if (!stage) return null;
  return (
    <span
      title={stage.hint ? `${stage.label} — ${stage.hint}` : stage.label}
      aria-label={t("giaiDoan", { label: stage.label })}
      className={`inline-flex max-w-[120px] shrink-0 items-center truncate rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${WORK_STAGE_TONE_CLASS[stage.tone]} ${className}`}
    >
      {stage.label}
    </span>
  );
}
