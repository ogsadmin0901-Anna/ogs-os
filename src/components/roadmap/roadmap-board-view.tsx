"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RoadmapBoardGrid } from "@/components/roadmap/roadmap-board";
import { RoadmapEmpty } from "@/components/roadmap/roadmap-empty";
import { GroupSwitch } from "@/components/roadmap/roadmap-toolbar";
import { useRoadmapDrag, type RoadmapDropTarget } from "@/components/roadmap/use-roadmap-drag";
import { useRoadmapMoves } from "@/components/roadmap/use-roadmap-moves";
import type { RoadmapFilterState } from "@/hooks/use-roadmap-filters";
import { buildRoadmapBoard, effectiveGroup } from "@/lib/product-roadmap";
import { insertIntoCell, type RankEntry } from "@/lib/product-roadmap-rank";
import {
  ALL_PRODUCTS_KEY,
  DEFAULT_ROADMAP_FILTERS,
  ROADMAP_STAGES,
  type RoadmapBoard,
  type RoadmapCard,
  type RoadmapData,
  type RoadmapEpic,
  type RoadmapFilters,
  type RoadmapStage,
} from "@/lib/product-roadmap-types";

// Kiểu xem "Theo giai đoạn" của Roadmap: BẢNG cột Đang làm · Tiếp theo · Sau này · Chưa lên lịch, hàng theo goal, mỗi
// epic 1 thẻ. Kéo thẻ (cùng hàng) để đổi cột / thứ tự — lưu ngay, lỗi thì trả về. Không có trục thời gian (xem Dòng
// thời gian cho "khi nào").

const toggleIn = (set: ReadonlySet<string>, id: string) => {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

/** Thẻ (chưa lọc) theo id + hàng chứa nó — để tính thứ tự cả ô khi thả. */
function indexCards(board: RoadmapBoard): Map<string, { card: RoadmapCard; laneKey: string }> {
  const map = new Map<string, { card: RoadmapCard; laneKey: string }>();
  for (const lane of board.lanes) for (const s of ROADMAP_STAGES) for (const card of lane.cells[s]) map.set(card.epic.id, { card, laneKey: lane.key });
  return map;
}

/** Thứ tự mong muốn của ô (bảng chưa lọc) sau khi chèn thẻ; null = không đổi. */
function cellOrder(full: RoadmapBoard, epics: readonly RoadmapEpic[], laneKey: string, stage: RoadmapStage, epicId: string, beforeId: string | null): RankEntry[] | null {
  const lane = full.lanes.find((l) => l.key === laneKey);
  if (!lane) return null;
  const current = lane.cells[stage].map((c) => c.epic.id);
  const ids = insertIntoCell(current, epicId, beforeId);
  if (ids.length === current.length && ids.every((id, i) => id === current[i])) return null;
  const rankOf = new Map(epics.map((e) => [e.id, e.roadmapRank]));
  return ids.map((id) => ({ id, rank: rankOf.get(id) ?? null }));
}

interface RoadmapBoardViewProps {
  data: RoadmapData;
  filters: RoadmapFilters;
  state: RoadmapFilterState;
  today: Date;
  toolbar: (summary: readonly string[], extra?: ReactNode) => ReactNode;
  onOpenItem: (id: string) => void;
}

export function RoadmapBoardView({ data, filters, state, today, toolbar, onOpenItem }: RoadmapBoardViewProps) {
  const moves = useRoadmapMoves(data.epics);
  const live = useMemo(() => ({ ...data, epics: moves.epics }), [data, moves.epics]);

  const board = useMemo(() => buildRoadmapBoard({ data: live, filters, today }), [live, filters, today]);
  // Bảng chưa lọc (cùng cách chia hàng) — thứ tự thật của từng ô, để thả thẻ khi đang lọc không xáo thẻ đang ẩn.
  const fullBoard = useMemo(
    () => buildRoadmapBoard({ data: live, filters: { ...DEFAULT_ROADMAP_FILTERS, group: filters.group }, today }),
    [live, filters.group, today],
  );
  const latest = useRef({ fullBoard, epics: moves.epics, cards: indexCards(fullBoard) });
  useEffect(() => {
    latest.current = { fullBoard, epics: moves.epics, cards: indexCards(fullBoard) };
  }, [fullBoard, moves.epics]);

  const { move } = moves;
  const onDrop = useCallback((epicId: string, target: RoadmapDropTarget) => {
    const { fullBoard: full, epics, cards } = latest.current;
    const entry = cards.get(epicId);
    if (!entry || entry.laneKey !== target.laneKey) return;
    const sameStage = entry.card.stage === target.stage;
    const order = cellOrder(full, epics, target.laneKey, target.stage, epicId, target.beforeId);
    void move({ epic: entry.card.epic, stage: sameStage ? undefined : target.stage, order });
  }, [move]);
  const drag = useRoadmapDrag(onDrop);

  const onStageChange = useCallback((card: RoadmapCard, stage: RoadmapStage | null) => {
    const { fullBoard: full, epics, cards } = latest.current;
    const laneKey = cards.get(card.epic.id)?.laneKey;
    // Chuyển bằng menu → cuối cột mới; "Tự xếp" / chọn đúng cột đang đứng → chỉ đổi giá trị lưu.
    const order = stage && stage !== card.stage && laneKey ? cellOrder(full, epics, laneKey, stage, card.epic.id, null) : null;
    void move({ epic: card.epic, stage, order });
  }, [move]);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [collapsedLanes, setCollapsedLanes] = useState<ReadonlySet<string>>(() => new Set());
  const toggleCard = useCallback((id: string) => setExpanded((prev) => toggleIn(prev, id)), []);
  const toggleLane = useCallback((key: string) => setCollapsedLanes((prev) => toggleIn(prev, key)), []);

  const group = effectiveGroup(filters.group, data.canViewGoals);
  const { totals } = board;
  const summary = [`${totals.epics} epic`, `${totals.doneItems}/${totals.items} việc xong`];
  if (totals.hiddenDoneEpics > 0) summary.push(`${totals.hiddenDoneEpics} epic đã xong đang ẩn`);
  // Không được xem Goals (OGS-267: chỉ CEO) → chỉ còn "Không nhóm" → ẩn công tắc.
  const groupSwitch = data.canViewGoals ? <GroupSwitch group={group} onChange={(g) => state.setFilter("group", g)} /> : null;

  return (
    <>
      {toolbar(summary, groupSwitch)}
      {board.lanes.length > 0 ? (
        <RoadmapBoardGrid board={board} showDone={filters.showDone} showProduct={data.productKey === ALL_PRODUCTS_KEY}
          expanded={expanded} collapsedLanes={collapsedLanes} busyId={moves.busyId} today={today} drag={drag}
          onToggleLane={toggleLane} onToggleCard={toggleCard} onOpen={onOpenItem} onStageChange={onStageChange} />
      ) : (
        <RoadmapEmpty data={data} shown={totals.epics} hiddenDone={totals.hiddenDoneEpics}
          onShowDone={() => state.setFilter("showDone", true)} onClearFilters={state.clearFilters} />
      )}
    </>
  );
}
