"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Bot } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { compactNumber, formatUsd } from "@/lib/agent/usage-model";
import { DEFAULT_USAGE_SORT, nextUsageSort, sortUsageGroups, type UsageGroup, type UsageRow, type UsageSort, type UsageSortKey } from "@/lib/agent/usage-view";
import { roleLabel } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";
import { formatUsageWhen } from "@/components/agent-usage/usage-format";
import type { UsageFailureScope } from "@/components/agent-usage/usage-failures";

// Danh sách 1 dòng / bản chạy, nhóm theo bot (bot nhiều bản chạy: dòng tổng của bot rồi từng bản chạy thụt vào). Bấm tiêu đề cột để
// sắp xếp (mặc định token giảm dần), bấm dòng → panel; bấm "x lỗi" → panel request lỗi. Điện thoại: cuộn ngang, cột tên dính trái.

/** Dòng đang mở panel: agentName null = cả bot. */
export interface UsageSelection {
  userId: string;
  agentName: string | null;
  title: string;
}

interface Column {
  key: UsageSortKey;
  label: string;
  numeric: boolean;
}

const COLUMNS: Column[] = [
  { key: "name", label: "Agent", numeric: false },
  { key: "role", label: "Vai", numeric: false },
  { key: "tasks", label: "Việc đã nhận", numeric: true },
  { key: "runs", label: "Request", numeric: true },
  { key: "input", label: "Token vào", numeric: true },
  { key: "output", label: "Token ra", numeric: true },
  { key: "cost", label: "Tiền quy đổi", numeric: true },
  { key: "lastAt", label: "Hoạt động gần nhất", numeric: false },
];

interface UsageTableProps {
  groups: UsageGroup[];
  onSelect: (s: UsageSelection) => void;
  onShowFailures: (s: UsageFailureScope) => void;
}

export function UsageTable({ groups, onSelect, onShowFailures }: UsageTableProps) {
  const [sort, setSort] = useState<UsageSort>(DEFAULT_USAGE_SORT);
  const sorted = useMemo(() => sortUsageGroups(groups, sort), [groups, sort]);

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-[13px] text-slate-500">
        Chưa có agent nào chạy hay gọi OS trong kỳ này.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[960px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 text-[12px] text-slate-500">
            {COLUMNS.map((c, i) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                className={cn("px-3 py-2 font-medium", c.numeric ? "text-right" : "text-left", i === 0 && "sticky left-0 z-10 bg-white")}
              >
                <button
                  type="button"
                  onClick={() => setSort((s) => nextUsageSort(s, c.key))}
                  className={cn("inline-flex items-center gap-1 rounded hover:text-slate-900", FOCUS, sort.key === c.key && "text-slate-900")}
                >
                  {c.label}
                  {sort.key === c.key && (sort.dir === "asc" ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        {sorted.map((g) => (
          <GroupRows key={g.bot.id} group={g} onSelect={onSelect} onShowFailures={onShowFailures} />
        ))}
      </table>
    </div>
  );
}

function GroupRows({ group, onSelect, onShowFailures }: { group: UsageGroup } & Omit<UsageTableProps, "groups">) {
  const { bot, total, instances } = group;
  // Bot 1 bản chạy (hoặc chỉ gọi OS, chưa chạy Claude): 1 dòng duy nhất; panel xem cả bot (có request theo ngày).
  if (instances.length <= 1) {
    const row = instances[0] ?? total;
    return (
      <tbody className="border-b border-slate-100 last:border-b-0">
        <UsageRowView
          row={row}
          bot={bot}
          sub={row.agentName}
          onOpen={() => onSelect({ userId: bot.id, agentName: null, title: bot.name })}
          onFailures={() => onShowFailures({ userId: bot.id, agentName: null, title: bot.name })}
        />
      </tbody>
    );
  }
  return (
    <tbody className="border-b border-slate-100 last:border-b-0">
      <UsageRowView
        row={total}
        bot={bot}
        sub={`${instances.length} bản chạy`}
        strong
        onOpen={() => onSelect({ userId: bot.id, agentName: null, title: bot.name })}
        onFailures={() => onShowFailures({ userId: bot.id, agentName: null, title: bot.name })}
      />
      {instances.map((r) => (
        <UsageRowView
          key={r.key}
          row={r}
          indent
          onOpen={() => onSelect({ userId: bot.id, agentName: r.agentName, title: `${bot.name} · ${r.agentName}` })}
          onFailures={() => onShowFailures({ userId: bot.id, agentName: r.agentName, title: `${bot.name} · ${r.agentName}` })}
        />
      ))}
    </tbody>
  );
}

interface UsageRowViewProps {
  row: UsageRow;
  bot?: UsageGroup["bot"];
  sub?: string | null;
  strong?: boolean;
  indent?: boolean;
  onOpen: () => void;
  onFailures: () => void;
}

function UsageRowView({ row, bot, sub, strong, indent, onOpen, onFailures }: UsageRowViewProps) {
  const num = (n: number | null) => (n === null ? <span className="text-slate-300">—</span> : compactNumber(n));
  return (
    <tr onClick={onOpen} className={cn("group cursor-pointer hover:bg-slate-50", strong && "font-semibold")}>
      <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-normal group-hover:bg-slate-50">
        <button type="button" onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }} className={cn("flex min-w-0 items-center gap-2 rounded text-left", FOCUS)}>
          {bot ? (
            bot.avatarUrl ? (
              <UserAvatar name={bot.name} avatarUrl={bot.avatarUrl} className="size-6 shrink-0 rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600" />
            ) : (
              <Bot aria-hidden className="size-5 shrink-0 text-slate-500" />
            )
          ) : (
            <span aria-hidden className="w-6 shrink-0 border-l border-slate-200 pl-2" />
          )}
          <span className="min-w-0">
            <span className={cn("block truncate text-slate-900", strong || !indent ? "font-semibold" : "font-medium")}>{bot ? bot.name : row.agentName}</span>
            {sub && <span className="block truncate text-[12px] font-normal text-slate-500">{sub}</span>}
          </span>
        </button>
      </th>
      <td className="px-3 py-2 text-slate-600">{row.role ? roleLabel(row.role) : <span className="text-slate-300">—</span>}</td>
      <td className="px-3 py-2 text-right tabular-nums">{num(row.tasks)}</td>
      <td className="px-3 py-2 text-right tabular-nums">
        {compactNumber(row.runs)}
        {row.errors > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFailures();
            }}
            title={`Xem ${row.errors} request lỗi kèm lý do`}
            className={cn("ml-1 rounded px-0.5 text-[11px] font-medium text-red-600 underline decoration-red-300 underline-offset-2 hover:bg-red-50 hover:text-red-700", FOCUS)}
          >
            · {compactNumber(row.errors)} lỗi
          </button>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{compactNumber(row.inputTokens)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{compactNumber(row.outputTokens)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatUsd(row.costUsd)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{row.lastAt ? formatUsageWhen(row.lastAt) : "—"}</td>
    </tr>
  );
}
