"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { monthAtOffset, type MonthIndex, type RoadmapAxis } from "@/lib/roadmap-months";
import type { TimelineBar } from "@/lib/roadmap-timeline";

// Kéo trên Dòng thời gian Roadmap:
// - THANH (pointer events, chuột / bút): kéo thân = dời cả thanh theo tháng trọn; kéo mép phải = đổi tháng kết thúc
//   (không trước tháng bắt đầu). Esc huỷ. Chạm (touch) không kéo — chạm = mở tóm tắt (đổi tháng trong menu).
// - CHIP "Chưa lên lịch" (HTML5 drag & drop): thả vào 1 tháng của bất kỳ làn nào → xếp epic vào đúng tháng đó.

export type BarDragMode = "move" | "resize";
/** Ngưỡng (px) để coi là kéo, không phải bấm. */
const DRAG_THRESHOLD_PX = 4;

export interface BarPreview {
  epicId: string;
  start: MonthIndex;
  end: MonthIndex;
}

export interface ChipHover {
  laneKey: string;
  month: MonthIndex;
}

interface BarSession {
  bar: TimelineBar;
  mode: BarDragMode;
  x0: number;
  monthPx: number;
  moved: boolean;
  delta: number;
}

interface DragOptions {
  axis: RoadmapAxis;
  onBarCommit: (bar: TimelineBar, start: MonthIndex, end: MonthIndex) => void;
  onChipDrop: (epicId: string, month: MonthIndex) => void;
}

/** Tháng dưới con trỏ trong vùng thời gian của 1 làn. */
function monthAt(e: React.DragEvent<HTMLElement>, axis: RoadmapAxis): MonthIndex {
  const rect = e.currentTarget.getBoundingClientRect();
  return monthAtOffset(axis, e.clientX - rect.left, rect.width);
}

function previewOf(s: BarSession): BarPreview {
  const { start, end } = s.bar.schedule;
  return s.mode === "move"
    ? { epicId: s.bar.card.epic.id, start: start + s.delta, end: end + s.delta }
    : { epicId: s.bar.card.epic.id, start, end: Math.max(start, end + s.delta) };
}

export function useRoadmapTimelineDrag({ axis, onBarCommit, onChipDrop }: DragOptions) {
  const [preview, setPreview] = useState<BarPreview | null>(null);
  const [chipId, setChipId] = useState<string | null>(null);
  const [hover, setHover] = useState<ChipHover | null>(null);
  const sessionRef = useRef<BarSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const chipRef = useRef<string | null>(null);
  const hoverRef = useRef<ChipHover | null>(null);
  const callbacks = useRef({ onBarCommit, onChipDrop, axis });
  useEffect(() => {
    callbacks.current = { onBarCommit, onChipDrop, axis };
  }, [onBarCommit, onChipDrop, axis]);
  useEffect(() => () => cleanupRef.current?.(), []);

  const onBarPointerDown = useCallback((e: React.PointerEvent<HTMLElement>, bar: TimelineBar, mode: BarDragMode) => {
    if (e.button !== 0 || e.pointerType === "touch" || sessionRef.current) return;
    const track = e.currentTarget.closest<HTMLElement>("[data-rm-track]");
    if (!track) return;
    const monthPx = track.getBoundingClientRect().width / callbacks.current.axis.months;
    sessionRef.current = { bar, mode, x0: e.clientX, monthPx, moved: false, delta: 0 };

    const finish = (commit: boolean) => {
      const s = sessionRef.current;
      cleanupRef.current?.();
      sessionRef.current = null;
      if (s?.moved) {
        // Nhả chuột sau khi kéo → không mở popover (click ngay sau pointerup).
        suppressClickRef.current = true;
        window.setTimeout(() => (suppressClickRef.current = false), 0);
        const p = previewOf(s);
        if (commit && s.delta !== 0 && (p.start !== s.bar.schedule.start || p.end !== s.bar.schedule.end)) {
          callbacks.current.onBarCommit(s.bar, p.start, p.end);
        }
      }
      setPreview(null);
    };
    const onMove = (ev: PointerEvent) => {
      const s = sessionRef.current;
      if (!s) return;
      const dx = ev.clientX - s.x0;
      if (!s.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      ev.preventDefault();
      const delta = Math.round(dx / Math.max(1, s.monthPx));
      if (s.moved && delta === s.delta) return;
      sessionRef.current = { ...s, moved: true, delta };
      setPreview(previewOf(sessionRef.current));
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") finish(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    cleanupRef.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      cleanupRef.current = null;
    };
  }, []);

  /** true = click này đến từ cú kéo vừa xong → bỏ qua. */
  const consumeDragClick = useCallback(() => suppressClickRef.current, []);

  const setHoverTarget = useCallback((next: ChipHover | null) => {
    const cur = hoverRef.current;
    if (next === cur || (next && cur && next.laneKey === cur.laneKey && next.month === cur.month)) return;
    hoverRef.current = next;
    setHover(next);
  }, []);

  const resetChip = useCallback(() => {
    chipRef.current = null;
    setChipId(null);
    setHoverTarget(null);
  }, [setHoverTarget]);

  const onChipDragStart = useCallback((epicId: string, e: React.DragEvent<HTMLElement>) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", epicId);
    chipRef.current = epicId;
    setChipId(epicId);
  }, []);

  const trackHandlers = useCallback((laneKey: string) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!chipRef.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setHoverTarget({ laneKey, month: monthAt(e, callbacks.current.axis) });
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      if (hoverRef.current?.laneKey === laneKey) setHoverTarget(null);
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      const epicId = chipRef.current;
      if (!epicId) return;
      e.preventDefault();
      const month = monthAt(e, callbacks.current.axis);
      resetChip();
      callbacks.current.onChipDrop(epicId, month);
    },
  }), [resetChip, setHoverTarget]);

  return { preview, chipId, hover, onBarPointerDown, consumeDragClick, onChipDragStart, onChipDragEnd: resetChip, trackHandlers };
}

export type RoadmapTimelineDrag = ReturnType<typeof useRoadmapTimelineDrag>;
