"use client";

import { useId } from "react";
import { EpicGlyph, FOCUS_RING } from "@/components/roadmap/roadmap-ui";
import { useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import type { RoadmapTimelineDrag } from "@/components/roadmap/use-roadmap-timeline-drag";
import type { ShelfItem } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// Kệ "Chưa lên lịch" dưới Dòng thời gian: epic chưa có ngày nào (ngày riêng, hạn, sprint của việc con). Kéo chip vào 1
// tháng của làn bất kỳ để xếp lịch (1 tháng, kéo mép phải để kéo dài); hoặc bấm chip → chọn tháng bắt đầu / kết thúc.

interface TimelineShelfProps {
  items: readonly ShelfItem[];
  drag: RoadmapTimelineDrag;
  busyId: string | null;
  onOpen: (epicId: string, anchor: HTMLElement) => void;
}

export function TimelineShelf({ items, drag, busyId, onOpen }: TimelineShelfProps) {
  // Kéo chip vào tháng = sửa lịch epic: theo quyền trên từng epic ("issue.edit" / "issue.edit_own" khi là của mình).
  const canOn = useSpaceCanOn();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-rm-shelf className="border-t border-slate-200 bg-slate-50 px-3 pb-3 pt-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 id={titleId} className="text-[13px] font-semibold text-slate-800">
          Chưa lên lịch <span className="tabular-nums text-slate-500">({items.length})</span>
        </h3>
        <p className="text-[12px] text-slate-500">
          {items.length > 0
            ? "Kéo epic vào một tháng trên dòng thời gian để xếp lịch, hoặc bấm vào epic để chọn tháng."
            : "Mọi epic đang hiện đều đã có lịch."}
        </p>
      </div>
      {items.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {items.map(({ card, laneTitle }) => {
            const { epic } = card;
            const busy = busyId === epic.id;
            const draggable = busyId === null && canOn("issue.edit", epic);
            return (
              <li key={epic.id}>
                <button type="button" data-rm-chip={epic.id} draggable={draggable} aria-haspopup="dialog" aria-busy={busy}
                  aria-label={`Epic chưa lên lịch: ${epic.title}`} title={`${epic.title} — ${laneTitle}`}
                  onDragStart={(e) => drag.onChipDragStart(epic.id, e)} onDragEnd={drag.onChipDragEnd}
                  onClick={(e) => onOpen(epic.id, e.currentTarget)}
                  className={cn(
                    "inline-flex h-8 max-w-[min(100%,340px)] items-center gap-1.5 rounded-md border border-dashed border-slate-400 bg-white pl-1.5 pr-2 text-left text-[13px] text-slate-800 shadow-[0_1px_1px_rgba(15,23,42,0.06)] hover:border-slate-500 hover:bg-white",
                    draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                    drag.chipId === epic.id && "opacity-40", busy && "animate-pulse motion-reduce:animate-none", FOCUS_RING,
                  )}>
                  <EpicGlyph size={15} />
                  {epic.key && <span className="shrink-0 font-mono text-[11px] text-slate-600">{epic.key}</span>}
                  <span className="min-w-0 truncate font-medium">{epic.title}</span>
                  <span className="hidden max-w-[120px] shrink-0 truncate text-[12px] text-slate-500 sm:inline">{laneTitle}</span>
                  {epic.dateIssue && (
                    <span title="Ngày bắt đầu / kết thúc bị gõ nhầm năm — sửa trong chi tiết epic"
                      className="shrink-0 rounded-[3px] bg-amber-50 px-1 text-[11px] font-medium text-amber-800">Ngày sai</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
