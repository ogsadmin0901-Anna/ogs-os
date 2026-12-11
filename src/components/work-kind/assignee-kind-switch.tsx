"use client";

import type { ReactNode } from "react";
import { Bot, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { AssigneeKind, KindCounts, WorkKind } from "@/lib/work-kind/work-kind-model";

// OGS-118: bộ chuyển "Người | Agent AI | Tất cả" (1 hàng ngay trên danh sách, không nằm trong Bộ lọc — 390px vẫn 1 hàng), chip "AI"
// cạnh tên người làm của việc agent, tiêu đề nhóm thu gọn được ở chế độ "Tất cả" và câu trống theo chế độ.

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

export function AssigneeKindSwitch({
  value,
  onChange,
  counts,
  className,
  trailing,
}: {
  value: AssigneeKind;
  onChange: (kind: AssigneeKind) => void;
  counts: KindCounts;
  className?: string;
  /** Chữ phụ cuối hàng (vd số liệu Agent AI cho Admin). */
  trailing?: ReactNode;
}) {
  const t = useTranslations("components.workKind");
  const options: { key: AssigneeKind; label: string }[] = [
    { key: "people", label: t("nguoi") },
    { key: "agent", label: t("agentAi") },
    { key: "all", label: t("tatCa") },
  ];
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1", className)} data-assignee-kind-switch>
      <div role="group" aria-label={t("locTheoNguoiLam")} className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5">
        {options.map((o) => {
          const on = value === o.key;
          return (
            <button
              key={o.key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.key)}
              data-assignee-kind={o.key}
              className={cn(
                "whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-medium transition-colors sm:px-2.5",
                on ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50",
                FOCUS,
              )}
            >
              {o.label} <span className="tabular-nums">({counts[o.key]})</span>
            </button>
          );
        })}
      </div>
      {trailing}
    </div>
  );
}

/** Chip nhỏ "AI" cạnh tên người làm — chỉ đặt ở việc của agent. */
export function AiChip({ className }: { className?: string }) {
  const t = useTranslations("components.workKind");
  return (
    <span
      title={t("viecCuaAgentAi")}
      aria-label={t("viecCuaAgentAi")}
      data-ai-chip
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded bg-violet-100 px-1 py-px text-[9px] font-bold leading-none text-violet-700",
        className,
      )}
    >
      <Bot size={9} aria-hidden />
      {t("ai")}
    </span>
  );
}

/** Tiêu đề nhóm ở chế độ "Tất cả": "Việc của người (n)" / "Việc của Agent AI (n)" + mũi tên thu gọn. */
export function WorkKindGroupHeader({
  kind,
  count,
  collapsed,
  onToggle,
  className,
}: {
  kind: WorkKind;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const t = useTranslations("components.workKind");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      data-work-kind-group={kind}
      className={cn(
        "flex w-full items-center gap-1.5 text-left text-[12px] font-semibold",
        kind === "agent" ? "text-violet-700" : "text-slate-700",
        FOCUS,
        className,
      )}
    >
      <ChevronRight size={13} aria-hidden className={cn("shrink-0 transition-transform motion-reduce:transition-none", collapsed ? "" : "rotate-90")} />
      {kind === "agent" ? t("viecCuaAgentAiN", { count }) : t("viecCuaNguoiN", { count })}
    </button>
  );
}

/** Câu trống theo chế độ: "Không có việc của người" / "Không có việc của Agent AI". */
export function workKindEmptyText(t: (key: string) => string, kind: AssigneeKind): string | null {
  if (kind === "people") return t("khongCoViecCuaNguoi");
  if (kind === "agent") return t("khongCoViecCuaAgentAi");
  return null;
}

export function WorkKindEmpty({ kind, className }: { kind: AssigneeKind; className?: string }) {
  const t = useTranslations("components.workKind");
  const text = workKindEmptyText(t, kind);
  if (!text) return null;
  return <p className={cn("px-3 py-6 text-center text-[13px] text-slate-500", className)}>{text}</p>;
}

/** Dòng phụ Admin: "Agent AI: x/y (z%)". */
export function AgentStatsLine({ done, total, className }: { done: number; total: number; className?: string }) {
  const t = useTranslations("components.workKind");
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] text-violet-700", className)} data-agent-stats>
      <Bot size={12} aria-hidden />
      {t("agentAiStats", { done, total, percent })}
    </span>
  );
}
