"use client";

import { memo, useId } from "react";
import Link from "next/link";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { RoadmapCardDetails } from "@/components/roadmap/roadmap-card-details";
import { Chevron, EpicGlyph, FOCUS_RING, ProgressBar, StatusLozenge, formatPlanDate } from "@/components/roadmap/roadmap-ui";
import { discoveryPath } from "@/lib/intake";
import type { RoadmapCard, RoadmapStage } from "@/lib/product-roadmap-types";
import { cn } from "@/lib/utils";

// Thẻ epic trên bảng Roadmap: mã + trạng thái, tên, sản phẩm, tiến độ "x/y xong", số việc, hạn, người phụ trách.
// Bấm thẻ (hoặc tên) → mở danh sách việc ngay trong thẻ; kéo thẻ sang cột / vị trí khác trong cùng hàng để đổi kế hoạch.

const INTERACTIVE = "a,button,input,select,textarea,[role='combobox'],[data-card-details]";

interface RoadmapEpicCardProps {
  card: RoadmapCard;
  showProduct: boolean;
  showDone: boolean;
  expanded: boolean;
  /** Thẻ đang bị kéo (làm mờ chỗ cũ). */
  dragging: boolean;
  /** Đang lưu lần chuyển của thẻ này. */
  busy: boolean;
  today: Date;
  /** Hàng chứa thẻ — chỉ thả được trong cùng hàng. */
  laneKey: string;
  draggable: boolean;
  onDragStart: (epicId: string, laneKey: string, e: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onStageChange: (card: RoadmapCard, stage: RoadmapStage | null) => void;
}

function DueDate({ card, today }: { card: RoadmapCard; today: Date }) {
  const end = card.epic.endDate;
  const overdue = !!end && !card.done && end.getTime() < today.getTime();
  return (
    <span className={cn("whitespace-nowrap text-[12px] tabular-nums", overdue ? "font-medium text-red-700" : "text-slate-500")}
      title={end ? (overdue ? "Đã quá ngày kết thúc" : "Ngày kết thúc dự kiến") : "Chưa đặt ngày kết thúc"}>
      Hạn {end ? formatPlanDate(end) : "—"}
    </span>
  );
}

export const RoadmapEpicCard = memo(function RoadmapEpicCard(props: RoadmapEpicCardProps) {
  const { card, showProduct, expanded, dragging, busy, draggable, laneKey, onDragStart, onToggle } = props;
  const { epic, progress } = card;
  const detailsId = useId();
  const chips = (showProduct && epic.product) || progress.pending > 0 || epic.dateIssue;

  const onCardClick = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    onToggle(epic.id);
  };

  return (
    <article data-epic-card={epic.id} data-stage={card.stage} aria-label={`Epic ${epic.title}`} aria-busy={busy}
      draggable={draggable} onDragStart={(e) => onDragStart(epic.id, laneKey, e)} onDragEnd={props.onDragEnd} onClick={onCardClick}
      className={cn(
        "relative rounded-md border bg-white p-2.5 transition-[box-shadow,border-color,opacity] duration-150 motion-reduce:transition-none",
        expanded ? "border-slate-300 shadow-[0_4px_12px_-4px_rgba(15,23,42,0.18)]" : "border-slate-200 shadow-[0_1px_1px_rgba(15,23,42,0.08)] hover:border-slate-300 hover:shadow-[0_3px_8px_-3px_rgba(15,23,42,0.18)]",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        card.done && "bg-slate-50/80",
        dragging && "opacity-40",
        busy && "animate-pulse motion-reduce:animate-none",
      )}>
      <div className="flex items-center gap-1.5">
        <EpicGlyph />
        {epic.key && <span className="font-mono text-[11px] text-slate-600">{epic.key}</span>}
        <StatusLozenge status={epic.status} className="ml-auto" />
      </div>

      <h4 className="mt-1.5">
        <button type="button" onClick={() => onToggle(epic.id)} aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined}
          className={cn("line-clamp-2 rounded-sm text-left text-[13px] font-medium leading-snug hover:text-blue-700", card.done ? "text-slate-600" : "text-slate-900", FOCUS_RING)}>
          {epic.title}
        </button>
      </h4>

      {chips && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {showProduct && epic.product && (
            <span title="Sản phẩm" className="max-w-full truncate rounded-[3px] border border-slate-200 bg-slate-50 px-1.5 text-[11px] font-medium leading-[18px] text-slate-700">
              {epic.product.name}
            </span>
          )}
          {progress.pending > 0 && (
            <Link href={discoveryPath(epic.spaceId, { epicId: epic.id })} draggable={false} title="Cần quyết định · Tiếp theo · Để sau — xem và quyết định ở tab Discovery"
              className={cn("whitespace-nowrap rounded-[3px] border border-dashed border-violet-300 bg-violet-50 px-1.5 text-[11px] font-medium leading-[18px] text-violet-800 hover:bg-violet-100", FOCUS_RING)}>
              +{progress.pending} trong Discovery
            </Link>
          )}
          {epic.dateIssue && (
            <span title="Ngày bắt đầu / kết thúc bị gõ nhầm năm — sửa trong chi tiết epic"
              className="whitespace-nowrap rounded-[3px] bg-amber-50 px-1.5 text-[11px] font-medium leading-[18px] text-amber-800">
              Ngày sai
            </span>
          )}
        </div>
      )}

      {progress.total > 0 && <div className="mt-2"><ProgressBar progress={progress} /></div>}

      <div className="mt-2 flex items-center gap-2">
        <span aria-hidden className={cn("inline-flex items-center gap-1 text-[12px] font-medium", progress.total > 0 ? "text-slate-600" : "text-slate-500")}>
          <Chevron open={expanded} className="text-slate-500" />
          {progress.total > 0 ? `${progress.total} việc` : "Chưa có việc"}
        </span>
        <span className="ml-auto"><DueDate card={card} today={props.today} /></span>
        <PersonAvatar person={epic.assignee} size={22} />
      </div>

      {expanded && (
        <RoadmapCardDetails id={detailsId} card={card} showDone={props.showDone} busy={busy}
          onOpen={props.onOpen} onStageChange={props.onStageChange} />
      )}
    </article>
  );
});
