import { runConfigText, runConfigTitle, type AgentRunConfig } from "@/lib/agent/model-label";
import { cn } from "@/lib/utils";

// Chip xám "Opus 5.5 · Cao · 200 lượt" của 1 bản chạy agent (model · mức suy nghĩ · trần lượt — lib/agent/model-label.ts). Rê chuột → giá
// trị gốc + lúc báo. Dùng ở Agent Control (/agents/live) và Users → Agent AI.

export const RUN_CONFIG_CHIP =
  "inline-flex items-center whitespace-nowrap rounded border border-slate-200 bg-white px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600";

interface RunConfigChipProps {
  /** null = bản chạy chưa báo hồ sơ → không hiện. */
  config: AgentRunConfig | null;
  now: Date;
  /** Ghi đè cả kiểu chip (vd lớp CSS module của làn). */
  className?: string;
  /** Hiện tên bản chạy trước ("dev-1 · Opus 5.5 · …") — bot có nhiều bản chạy. */
  withName?: boolean;
}

export function RunConfigChip({ config, now, className, withName = false }: RunConfigChipProps) {
  if (!config) return null;
  const text = runConfigText(config);
  return (
    <span title={runConfigTitle(config, now)} aria-label={`Model, mức suy nghĩ, trần lượt${withName ? ` của ${config.agentName}` : ""}: ${text}`} className={cn(className ?? RUN_CONFIG_CHIP)}>
      {withName && <span className="mr-1 font-mono text-slate-500">{config.agentName}</span>}
      {text}
    </span>
  );
}
