"use client";

import { useState } from "react";
import Link from "next/link";
import { Coins, Cpu, Sparkles, type LucideIcon } from "lucide-react";
import type { UsageOverview } from "@/actions/agent-usage";
import { compactNumber, formatUsd, USAGE_RANGE_LABEL, USAGE_RANGES, type UsageRange } from "@/lib/agent/usage-model";
import { USAGE_PATH } from "@/lib/agent-training/hub";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";
import { UsageTable, type UsageSelection } from "@/components/agent-usage/usage-table";
import { UsagePanel } from "@/components/agent-usage/usage-panel";
import { UsageFailuresPanel, type UsageFailureScope } from "@/components/agent-usage/usage-failures";

// Tab "Mức dùng": chọn kỳ (trên URL), 3 ô tổng, danh sách 1 dòng / bản chạy (usage-table), bấm dòng → panel theo ngày + việc tốn nhiều
// token nhất (usage-panel); bấm "x lỗi" (dòng hoặc ô tổng) → panel request lỗi kèm lý do (usage-failures). Số liệu: actions/agent-usage.ts.

interface TotalCell {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
}

export function UsageBoard({ overview }: { overview: UsageOverview }) {
  const [selected, setSelected] = useState<UsageSelection | null>(null);
  const [failures, setFailures] = useState<UsageFailureScope | null>(null);
  const { totals, range } = overview;
  const cells: TotalCell[] = [
    {
      key: "runs",
      icon: Sparkles,
      label: "Request Claude",
      value: compactNumber(totals.runs),
      hint: totals.errors > 0 ? `${compactNumber(totals.errors)} request lỗi` : "Không có request lỗi",
    },
    { key: "tokens", icon: Cpu, label: "Token (vào + ra)", value: compactNumber(totals.tokens), hint: "Không tính phần đọc lại cache" },
    { key: "cost", icon: Coins, label: "Tiền quy đổi", value: formatUsd(totals.costUsd), hint: "Theo giá API" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangeSwitch range={range} />
        <p className="text-[12px] text-slate-500">Tiền quy đổi theo giá API — gói subscription không trả thêm.</p>
      </div>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:gap-3">
        {cells.map((cell) => (
          <li key={cell.key} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <cell.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-slate-400" strokeWidth={2.2} />
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-slate-500">{cell.label}</span>
              <span className="block text-[20px] font-semibold leading-tight tabular-nums text-slate-900">{cell.value}</span>
              {cell.key === "runs" && totals.errors > 0 ? (
                <button
                  type="button"
                  onClick={() => setFailures({ userId: null, agentName: null, title: "Mọi agent" })}
                  className={cn(
                    "mt-0.5 block max-w-full truncate rounded text-left text-[12px] text-red-600 underline decoration-red-300 underline-offset-2 hover:text-red-700",
                    FOCUS,
                  )}
                >
                  {cell.hint}
                </button>
              ) : (
                <span className="mt-0.5 block truncate text-[12px] text-slate-500">{cell.hint}</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      <UsageTable groups={overview.groups} onSelect={setSelected} onShowFailures={setFailures} />
      <UsagePanel selection={selected} range={range} onClose={() => setSelected(null)} />
      <UsageFailuresPanel scope={failures} range={range} onClose={() => setFailures(null)} />
    </div>
  );
}

function RangeSwitch({ range }: { range: UsageRange }) {
  return (
    <nav aria-label="Kỳ xem" className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
      {USAGE_RANGES.map((r) => (
        <Link
          key={r}
          href={`${USAGE_PATH}?range=${r}`}
          scroll={false}
          aria-current={r === range ? "page" : undefined}
          className={cn(
            "rounded-md px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
            FOCUS,
            r === range ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {USAGE_RANGE_LABEL[r]}
        </Link>
      ))}
    </nav>
  );
}
