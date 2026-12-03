"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { elapsedLabel } from "@/lib/agent/live-model";
import type { WorkflowItemView } from "@/lib/agent/workflow-view";
import { FOCUS } from "@/components/agent-training/training-ui";

// Danh sách việc đang ở 1 bước (bấm "n việc" trên thẻ bước): mã, tên, trạng thái, đã ở bước bao lâu, agent đang làm. Chờ lâu nhất trước.

interface StepItemsProps {
  title: string;
  count: number;
  items: WorkflowItemView[];
  now: string;
  onClose: () => void;
}

export function StepItems({ title, count, items, now, onClose }: StepItemsProps) {
  const at = new Date(now);
  return (
    <section aria-label={title} className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5">
        <h2 className="text-[13px] font-semibold text-slate-800">
          {title} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">{count}</span>
        </h2>
        <button type="button" onClick={onClose} className={cn("rounded text-[12px] font-medium text-slate-500 hover:text-slate-800", FOCUS)}>
          Đóng
        </button>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-slate-500">Không có việc nào.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-[13px]">
              {item.href ? (
                <Link href={item.href} className={cn("shrink-0 rounded font-mono text-[12px] font-semibold text-blue-700 hover:underline", FOCUS)}>
                  {item.code}
                </Link>
              ) : (
                <span className="shrink-0 font-mono text-[12px] font-semibold text-slate-700">{item.code}</span>
              )}
              <span className="min-w-0 flex-1 truncate text-slate-800" title={item.title}>
                {item.title}
              </span>
              <span className="text-[12px] text-slate-500">{item.plain}</span>
              <span className="text-[12px] tabular-nums text-slate-500">{elapsedLabel(item.since, at)}</span>
              {item.agents.length > 0 && <span className="w-full text-[11px] text-emerald-700">● {item.agents.join(", ")} đang làm</span>}
            </li>
          ))}
        </ul>
      )}
      {count > items.length && <p className="border-t border-slate-100 px-4 py-2 text-[12px] text-slate-500">Hiện {items.length} việc chờ lâu nhất.</p>}
    </section>
  );
}
