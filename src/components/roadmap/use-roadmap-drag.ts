"use client";

import { useCallback, useRef, useState } from "react";
import type { RoadmapStage } from "@/lib/product-roadmap-types";

// Kéo thả thẻ epic trên bảng Roadmap (HTML5 drag & drop, giống Backlog / Discovery): chỉ thả được vào ô CÙNG HÀNG
// (kéo sang hàng goal khác không đổi goal). Vị trí thả = trước thẻ đầu tiên có tâm nằm dưới con trỏ; không có → cuối ô.

export interface RoadmapDropTarget {
  laneKey: string;
  stage: RoadmapStage;
  /** Thả trước thẻ này; null = cuối ô. */
  beforeId: string | null;
}

interface DragSource {
  epicId: string;
  laneKey: string;
}

function beforeIdAt(cell: HTMLElement, clientY: number, draggingId: string): string | null {
  for (const el of cell.querySelectorAll<HTMLElement>("[data-epic-card]")) {
    const id = el.dataset.epicCard;
    if (!id || id === draggingId) continue;
    const rect = el.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) return id;
  }
  return null;
}

const sameTarget = (a: RoadmapDropTarget | null, b: RoadmapDropTarget) =>
  !!a && a.laneKey === b.laneKey && a.stage === b.stage && a.beforeId === b.beforeId;

export interface RoadmapDrag {
  source: DragSource | null;
  over: RoadmapDropTarget | null;
  onCardDragStart: (epicId: string, laneKey: string, e: React.DragEvent<HTMLElement>) => void;
  onCardDragEnd: () => void;
  cellHandlers: (laneKey: string, stage: RoadmapStage) => {
    onDragOver: (e: React.DragEvent<HTMLElement>) => void;
    onDragLeave: (e: React.DragEvent<HTMLElement>) => void;
    onDrop: (e: React.DragEvent<HTMLElement>) => void;
  };
}

export function useRoadmapDrag(onDrop: (epicId: string, target: RoadmapDropTarget) => void): RoadmapDrag {
  const [source, setSource] = useState<DragSource | null>(null);
  const [over, setOver] = useState<RoadmapDropTarget | null>(null);
  const sourceRef = useRef<DragSource | null>(null);
  const overRef = useRef<RoadmapDropTarget | null>(null);

  const setOverTarget = useCallback((next: RoadmapDropTarget | null) => {
    if (next === null ? overRef.current === null : sameTarget(overRef.current, next)) return;
    overRef.current = next;
    setOver(next);
  }, []);

  const reset = useCallback(() => {
    sourceRef.current = null;
    setSource(null);
    setOverTarget(null);
  }, [setOverTarget]);

  const onCardDragStart = useCallback((epicId: string, laneKey: string, e: React.DragEvent<HTMLElement>) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", epicId);
    sourceRef.current = { epicId, laneKey };
    setSource(sourceRef.current);
  }, []);

  const cellHandlers = useCallback<RoadmapDrag["cellHandlers"]>((laneKey, stage) => ({
    onDragOver: (e) => {
      const src = sourceRef.current;
      if (!src || src.laneKey !== laneKey) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOverTarget({ laneKey, stage, beforeId: beforeIdAt(e.currentTarget, e.clientY, src.epicId) });
    },
    onDragLeave: (e) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      const cur = overRef.current;
      if (cur && cur.laneKey === laneKey && cur.stage === stage) setOverTarget(null);
    },
    onDrop: (e) => {
      const src = sourceRef.current;
      if (!src || src.laneKey !== laneKey) return;
      e.preventDefault();
      const target = { laneKey, stage, beforeId: beforeIdAt(e.currentTarget, e.clientY, src.epicId) };
      reset();
      onDrop(src.epicId, target);
    },
  }), [onDrop, reset, setOverTarget]);

  return { source, over, onCardDragStart, onCardDragEnd: reset, cellHandlers };
}
