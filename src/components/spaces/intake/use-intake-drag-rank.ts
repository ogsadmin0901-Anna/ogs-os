"use client";

import { useState } from "react";
import type { IntakeRowDrag } from "./work-item-intake-row";
import type { IntakeItem } from "./types";

type DropPos = "above" | "below";

interface UseIntakeDragRankArgs {
  /** TOÀN BỘ mục "Cần quyết định" theo thứ tự hiện tại (thứ tự gửi server). */
  items: IntakeItem[];
  /** Dòng đang hiện (sau lọc) — bàn phím di chuyển qua các dòng này. */
  visible: IntakeItem[];
  selectedIds: ReadonlySet<string>;
  enabled: boolean;
  /**
   * Dòng `id` có được kéo đổi chỗ không (chỉ có "Sửa việc của mình" → chỉ việc của mình). Kéo cả nhóm đã chọn chỉ mang theo
   * các dòng kéo được — server từ chối đổi thứ tự việc của người khác. Bỏ trống = mọi dòng.
   */
  canDrag?: (id: string) => boolean;
  onRank: (orderedIds: string[]) => void;
}

export interface IntakeDragRank {
  rowDrag: (id: string) => IntakeRowDrag | undefined;
  /** Câu đọc màn hình sau khi di chuyển bằng bàn phím. */
  liveMessage: string;
}

/** Thứ tự mới: bỏ `moving` khỏi danh sách rồi chèn trên / dưới `targetId` (giữ thứ tự tương đối của `moving`). */
export function reorderIds(all: string[], moving: string[], targetId: string, pos: DropPos): string[] {
  const set = new Set(moving);
  const rest = all.filter((id) => !set.has(id));
  const targetIdx = rest.indexOf(targetId);
  if (targetIdx === -1) return all;
  const insertAt = pos === "above" ? targetIdx : targetIdx + 1;
  const ordered = all.filter((id) => set.has(id));
  return [...rest.slice(0, insertAt), ...ordered, ...rest.slice(insertAt)];
}

/** Kéo thả xếp hạng mục "Cần quyết định" (kéo 1 dòng đang được chọn → kéo cả nhóm đã chọn) + Alt + ↑/↓. */
export function useIntakeDragRank({ items, visible, selectedIds, enabled, canDrag, onRank }: UseIntakeDragRankArgs): IntakeDragRank {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: DropPos } | null>(null);
  const [liveMessage, setLiveMessage] = useState("");
  const allIds = items.map((item) => item.id);

  function reset() {
    setDraggingId(null);
    setDropTarget(null);
  }

  function commit(next: string[]) {
    if (next.length === allIds.length && next.every((id, i) => id === allIds[i])) return;
    onRank(next);
  }

  function onMove(id: string, delta: -1 | 1) {
    const idx = visible.findIndex((item) => item.id === id);
    const neighbor = visible[idx + delta];
    if (idx === -1 || !neighbor) return;
    commit(reorderIds(allIds, [id], neighbor.id, delta === -1 ? "above" : "below"));
    setLiveMessage(`Đã chuyển ${delta === -1 ? "lên" : "xuống"} vị trí ${idx + delta + 1}/${visible.length}`);
    // Dòng đổi chỗ trong DOM → giữ focus ở tay nắm của dòng vừa chuyển.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-intake-grip="${id}"]`)?.focus());
  }

  function rowDrag(id: string): IntakeRowDrag | undefined {
    if (!enabled) return undefined;
    return {
      dragging: draggingId !== null && (draggingId === id || (selectedIds.has(draggingId) && selectedIds.has(id))),
      dropPosition: dropTarget?.id === id ? dropTarget.pos : null,
      onDragStart: (e, rowId) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", rowId);
        setDraggingId(rowId);
      },
      onDragEnd: reset,
      onDragOver: (e, targetId) => {
        if (!draggingId || draggingId === targetId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const pos: DropPos = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
        if (dropTarget?.id !== targetId || dropTarget.pos !== pos) setDropTarget({ id: targetId, pos });
      },
      onDrop: (e, targetId) => {
        e.preventDefault();
        const dragged = draggingId;
        const target = dropTarget;
        reset();
        if (!dragged || dragged === targetId || !target) return;
        const group = selectedIds.has(dragged) && selectedIds.size > 1 ? [...selectedIds] : [dragged];
        const moving = canDrag ? group.filter((rowId) => rowId === dragged || canDrag(rowId)) : group;
        if (moving.includes(targetId)) return;
        commit(reorderIds(allIds, moving, targetId, target.pos));
      },
      onMove,
    };
  }

  return { rowDrag, liveMessage };
}
