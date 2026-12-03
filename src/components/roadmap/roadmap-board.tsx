"use client";

import { Fragment } from "react";
import Link from "next/link";
import { GoalIcon, GoalStatusLozenge } from "@/components/goals/goal-ui";
import { RoadmapEpicCard } from "@/components/roadmap/roadmap-card";
import { useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { COLUMN_TONE, Chevron, DONE_COLUMN, FOCUS_RING, type BoardColumn } from "@/components/roadmap/roadmap-ui";
import type { RoadmapDrag } from "@/components/roadmap/use-roadmap-drag";
import {
  ROADMAP_STAGE_HINT,
  ROADMAP_STAGE_LABEL,
  ROADMAP_STAGES,
  type RoadmapBoard,
  type RoadmapCard,
  type RoadmapLane,
  type RoadmapStage,
} from "@/lib/product-roadmap-types";
import { cn } from "@/lib/utils";

// Lưới bảng Roadmap: hàng tiêu đề cột (dính trên khi cuộn trong bảng) + mỗi hàng goal là 1 <section> (subgrid) gồm
// tiêu đề hàng (dính trái khi cuộn ngang) và 1 ô / cột. Bảng tự cuộn ngang trong khung — trang không bao giờ cuộn ngang.

const COL_MIN_PX = 264;
const GAP_PX = 8;
const DONE_LABEL = "Đã xong";
const DONE_HINT = "Epic đã hoàn thành";

interface BoardProps {
  board: RoadmapBoard;
  showDone: boolean;
  showProduct: boolean;
  expanded: ReadonlySet<string>;
  collapsedLanes: ReadonlySet<string>;
  busyId: string | null;
  today: Date;
  drag: RoadmapDrag;
  onToggleLane: (key: string) => void;
  onToggleCard: (id: string) => void;
  onOpen: (id: string) => void;
  onStageChange: (card: RoadmapCard, stage: RoadmapStage | null) => void;
}

function ColumnHeader({ column, count }: { column: BoardColumn; count: number }) {
  const label = column === DONE_COLUMN ? DONE_LABEL : ROADMAP_STAGE_LABEL[column];
  const hint = column === DONE_COLUMN ? DONE_HINT : ROADMAP_STAGE_HINT[column];
  return (
    <div className="snap-start bg-white pt-2 md:sticky md:top-0 md:z-20" data-column={column}>
      <div className={cn("rounded-t-md border-t-[3px] bg-slate-100 px-3 pb-1.5 pt-2", COLUMN_TONE[column].bar)}>
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-semibold text-slate-800">{label}</h3>
          <span className={cn("rounded-full px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums", COLUMN_TONE[column].count)}>{count}</span>
        </div>
        <p className="text-[12px] text-slate-500">{hint}</p>
      </div>
    </div>
  );
}

function LaneHeader({ lane, collapsed, onToggle }: { lane: RoadmapLane; collapsed: boolean; onToggle: (key: string) => void }) {
  return (
    <div className="col-span-full border-t border-slate-200 bg-white pb-1.5 pt-2.5">
      <div className="sticky left-2 flex w-fit max-w-[calc(100vw-56px)] flex-wrap items-center gap-x-2 gap-y-1">
        <button type="button" onClick={() => onToggle(lane.key)} aria-expanded={!collapsed}
          className={cn("flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-slate-500 hover:bg-slate-100", FOCUS_RING)}>
          <Chevron open={!collapsed} />
          {lane.goal && <GoalIcon size={15} />}
          <span className="truncate text-[13px] font-semibold text-slate-800">{lane.title}</span>
        </button>
        {lane.goal && <GoalStatusLozenge status={lane.goal.status} score={lane.goal.score} />}
        <span className="text-[12px] tabular-nums text-slate-500">{lane.count} epic</span>
        {lane.goal && (
          <Link href={`/goals/${lane.goal.id}`} className={cn("rounded-sm text-[12px] font-medium text-blue-700 hover:underline", FOCUS_RING)}>
            Mở goal
          </Link>
        )}
      </div>
    </div>
  );
}

const DropLine = () => <div aria-hidden className="h-0.5 rounded-full bg-blue-600" />;

interface CellProps extends Omit<BoardProps, "board" | "collapsedLanes" | "onToggleLane"> {
  lane: RoadmapLane;
  column: BoardColumn;
  cards: RoadmapCard[];
  last: boolean;
}

function Cell({ lane, column, cards, last, drag, ...rest }: CellProps) {
  // Kéo đổi giai đoạn = sửa epic: từng thẻ theo quyền trên CHÍNH epic đó ("issue.edit", hoặc "issue.edit_own" khi là
  // epic của mình; trong tab space — ngoài space: server tự kiểm). Ô nhận thả chỉ sáng khi đang kéo 1 thẻ kéo được.
  const canOn = useSpaceCanOn();
  const droppable = column !== DONE_COLUMN;
  const isTarget = droppable && drag.source?.laneKey === lane.key;
  const over = isTarget && drag.over?.laneKey === lane.key && drag.over.stage === column ? drag.over : null;
  const handlers = droppable ? drag.cellHandlers(lane.key, column) : undefined;
  const label = column === DONE_COLUMN ? DONE_LABEL : ROADMAP_STAGE_LABEL[column];
  return (
    <div {...handlers} data-cell={`${lane.key}:${column}`} aria-label={`${lane.title} — ${label}`} role="group"
      className={cn("min-h-[64px] space-y-1.5 bg-slate-100 px-1.5 pb-2 pt-0.5", last && "rounded-b-md",
        isTarget && "bg-blue-50/70", over && "bg-blue-50 ring-2 ring-inset ring-blue-400")}>
      {cards.map((card) => (
        <Fragment key={card.epic.id}>
          {over?.beforeId === card.epic.id && <DropLine />}
          <RoadmapEpicCard card={card} laneKey={lane.key} showProduct={rest.showProduct} showDone={rest.showDone}
            expanded={rest.expanded.has(card.epic.id)} dragging={drag.source?.epicId === card.epic.id}
            busy={rest.busyId === card.epic.id} today={rest.today}
            draggable={droppable && !card.done && rest.busyId === null && canOn("issue.edit", card.epic)}
            onDragStart={drag.onCardDragStart} onDragEnd={drag.onCardDragEnd}
            onToggle={rest.onToggleCard} onOpen={rest.onOpen} onStageChange={rest.onStageChange} />
        </Fragment>
      ))}
      {over && over.beforeId === null && cards.length > 0 && <DropLine />}
      {isTarget && cards.length === 0 && (
        <div className={cn("flex h-14 items-center justify-center rounded-md border-2 border-dashed text-[12px] font-medium",
          over ? "border-blue-400 text-blue-700" : "border-blue-200 text-blue-600")}>
          Thả vào {label}
        </div>
      )}
    </div>
  );
}

export function RoadmapBoardGrid(props: BoardProps) {
  const { board, showDone, collapsedLanes, onToggleLane } = props;
  const columns: BoardColumn[] = showDone ? [...ROADMAP_STAGES, DONE_COLUMN] : [...ROADMAP_STAGES];
  const style = {
    gridTemplateColumns: `repeat(${columns.length}, minmax(${COL_MIN_PX}px, 1fr))`,
    minWidth: columns.length * COL_MIN_PX + (columns.length - 1) * GAP_PX + 2 * GAP_PX,
  };
  const count = (c: BoardColumn) => (c === DONE_COLUMN ? board.totals.doneEpics : board.totals.perStage[c]);
  const cellCards = (lane: RoadmapLane, c: BoardColumn) => (c === DONE_COLUMN ? lane.done : lane.cells[c]);

  return (
    <div role="region" aria-label="Bảng roadmap" data-roadmap-board
      className="snap-x snap-proximity scroll-px-2 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)] md:max-h-[calc(100dvh-220px)] md:snap-none md:overflow-y-auto">
      <div className="grid gap-x-2 px-2 pb-2" style={style}>
        <div className="col-span-full grid grid-cols-subgrid">
          {columns.map((c) => <ColumnHeader key={c} column={c} count={count(c)} />)}
        </div>
        {board.lanes.map((lane, i) => {
          const collapsed = collapsedLanes.has(lane.key);
          const last = i === board.lanes.length - 1;
          return (
            <section key={lane.key} data-lane={lane.key} aria-label={lane.kind === "all" ? "Tất cả epic" : lane.title}
              className="col-span-full grid grid-cols-subgrid">
              {lane.kind !== "all" && <LaneHeader lane={lane} collapsed={collapsed} onToggle={onToggleLane} />}
              {!collapsed && columns.map((c) => (
                <Cell key={c} {...props} lane={lane} column={c} cards={cellCards(lane, c)} last={last} />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
