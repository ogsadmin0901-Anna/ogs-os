"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { DRAG_THRESHOLD, dropIndexAt, indicatorTop, moveItem, type RowBox } from "@/lib/sortable-rows-model";

// OGS-334 — khối kéo đổi thứ tự dòng, DÙNG LẠI ĐƯỢC cho mọi danh sách / bảng (bảng Công việc V3 dùng đầu tiên — work-v3.tsx; OGS-318 dùng lại).
// Cách dùng: gắn `containerRef` vào khung chứa các dòng (position: relative), `rowProps(id)` vào từng dòng, `handleProps(id)` vào tay nắm
// (SortHandle), vẽ `<SortIndicator top={indicator} />` trong khung. Mỗi khung = 1 nhóm: chỉ kéo trong khung đó.
//  - Pointer events (chuột, bút, cảm ứng như nhau) — KHÔNG dùng kéo thả HTML5 (không chạy trên điện thoại). Chỉ bắt ở tay nắm: tay nắm có
//    touch-action: none (chạm vào tay nắm không cuộn trang), phần còn lại của dòng vẫn cuộn dọc / ngang và trượt như cũ.
//  - Kéo quá DRAG_THRESHOLD px mới tính là kéo (nhấn giữ yên trên tay nắm rồi kéo cũng được). Dòng đang kéo nhấc lên theo tay, vạch báo chỗ
//    thả. Ra ngoài khung → không có vạch, thả ra thì dòng về chỗ cũ. Esc / hệ thống huỷ cử chỉ → về chỗ cũ.
//  - OGS-376 (iPhone): tay nắm còn chặn `touchmove` (listener không passive) — Safari iOS có lúc vẫn cuộn khung / bảng cuộn ngang dù có
//    touch-action: none. Chỉ gắn trên tay nắm, thân dòng không bị ảnh hưởng.
//  - Gần mép trên / dưới khung cuộn → tự cuộn (mép trên tính từ dưới thanh dính `[data-sortable-sticky]` trong khung cuộn, nếu có). Bàn phím: tay nắm đang focus + ↑ / ↓ chuyển 1 bậc.
//  - Thả ở chỗ mới → onReorder(thứ tự id mới, id vừa kéo). Người dùng tự lưu và tự trả dòng về khi lưu lỗi (khối này không giữ thứ tự riêng).
// Phép tính: src/lib/sortable-rows-model.ts.

/** Vùng sát mép khung cuộn (px) bắt đầu tự cuộn · tốc độ tối đa (px / khung hình). */
const AUTO_SCROLL_EDGE = 56;
const AUTO_SCROLL_MAX = 14;

export interface SortableRowsOptions {
  /** Id các dòng của nhóm theo thứ tự đang hiện. */
  ids: readonly string[];
  onReorder: (nextIds: string[], movedId: string) => void;
  disabled?: boolean;
  /** Câu đọc màn hình sau khi chuyển (vị trí mới từ 1). */
  movedMessage?: (position: number, total: number) => string;
}

export interface SortableHandleProps {
  "data-sortable-handle": string;
  /** Gắn listener `touchmove` không passive (React chỉ gắn passive) để chặn cuộn của Safari iOS khi kéo tay nắm. */
  ref: (el: HTMLElement | null) => (() => void) | void;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: PointerEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  style: CSSProperties;
}

export interface SortableRowProps {
  "data-sortable-row": string;
  style?: CSSProperties;
}

export interface SortableRows {
  containerRef: (el: HTMLElement | null) => void;
  rowProps: (id: string) => SortableRowProps;
  handleProps: (id: string) => SortableHandleProps;
  /** Dòng đang được nhấc lên (đã kéo quá ngưỡng) — tô nổi. */
  liftedId: string | null;
  /** Vạch báo chỗ thả (px từ mép trên khung) — null = không có. */
  indicator: number | null;
  liveMessage: string;
}

interface DragState {
  id: string;
  from: number;
  pointerId: number;
  /** Con trỏ lúc bắt đầu (tính từ mép trên khung). */
  startY: number;
  lastClientY: number;
  boxes: RowBox[];
  active: boolean;
  to: number | null;
  scroller: HTMLElement | null;
}

const escapeAttr = (v: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, "\\$&"));

/** OGS-376: chặn cuộn khi ngón tay di trên tay nắm (Safari iOS) — dùng chung 1 hàm cho mọi tay nắm. */
const blockTouchScroll = (e: TouchEvent) => {
  if (e.cancelable) e.preventDefault();
};

/** Gắn chặn cuộn cảm ứng vào tay nắm; trả hàm gỡ (ref callback của React 19). */
function touchGuard(el: HTMLElement | null): (() => void) | void {
  if (!el) return;
  el.addEventListener("touchmove", blockTouchScroll, { passive: false });
  return () => el.removeEventListener("touchmove", blockTouchScroll);
}

/** Mép trên vùng tự cuộn: dưới thanh dính (`[data-sortable-sticky]`, đang dính) trong khung cuộn, nếu có. */
function scrollTopEdge(scroller: HTMLElement, top: number): number {
  const sticky = scroller.querySelector<HTMLElement>("[data-sortable-sticky]");
  if (!sticky || getComputedStyle(sticky).position !== "sticky") return top;
  const box = sticky.getBoundingClientRect();
  // Chỉ khi đang dính ở mép trên khung (chưa dính = nằm trong dòng chảy trang, không che dòng nào).
  return box.top <= top + 1 ? Math.max(top, box.bottom) : top;
}

/** Khung cuộn dọc gần nhất (không có → trang). */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

export function useSortableRows({ ids, onReorder, disabled = false, movedMessage }: SortableRowsOptions): SortableRows {
  const containerEl = useRef<HTMLElement | null>(null);
  const drag = useRef<DragState | null>(null);
  const frame = useRef<number | null>(null);
  const [view, setView] = useState<{ id: string; dy: number; indicator: number | null } | null>(null);
  const [liveMessage, setLiveMessage] = useState("");
  const idsRef = useRef(ids);
  const onReorderRef = useRef(onReorder);
  useEffect(() => {
    idsRef.current = ids;
    onReorderRef.current = onReorder;
  });

  const containerRef = useCallback((el: HTMLElement | null) => {
    containerEl.current = el;
  }, []);

  const stopFrame = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const reset = useCallback(() => {
    stopFrame();
    drag.current = null;
    setView(null);
  }, []);

  /** Tính lại vị trí dòng nhấc + chỗ thả theo con trỏ hiện tại (gọi khi di chuyển và khi tự cuộn). */
  const update = useCallback(() => {
    const d = drag.current;
    const box = containerEl.current;
    if (!d || !box) return;
    const y = d.lastClientY - box.getBoundingClientRect().top;
    const dy = y - d.startY;
    if (!d.active) {
      if (Math.abs(dy) < DRAG_THRESHOLD) return;
      d.active = true;
    }
    d.to = dropIndexAt(d.boxes, d.from, y);
    setView({ id: d.id, dy, indicator: indicatorTop(d.boxes, d.from, d.to) });
  }, []);

  /** Tự cuộn khi con trỏ sát mép khung cuộn — chạy mỗi khung hình trong lúc kéo. */
  const tick = useCallback(() => {
    frame.current = null;
    const d = drag.current;
    if (!d?.active || !d.scroller) return;
    const scroller = d.scroller;
    const isPage = scroller === document.scrollingElement;
    const top = scrollTopEdge(scroller, isPage ? 0 : scroller.getBoundingClientRect().top);
    const bottom = isPage ? window.innerHeight : scroller.getBoundingClientRect().bottom;
    let step = 0;
    if (d.lastClientY < top + AUTO_SCROLL_EDGE) step = -Math.ceil(((top + AUTO_SCROLL_EDGE - d.lastClientY) / AUTO_SCROLL_EDGE) * AUTO_SCROLL_MAX);
    else if (d.lastClientY > bottom - AUTO_SCROLL_EDGE) step = Math.ceil(((d.lastClientY - (bottom - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE) * AUTO_SCROLL_MAX);
    if (step !== 0) {
      const before = scroller.scrollTop;
      scroller.scrollTop = before + Math.max(-AUTO_SCROLL_MAX, Math.min(AUTO_SCROLL_MAX, step));
      if (scroller.scrollTop !== before) update();
    }
    frame.current = requestAnimationFrame(tick);
  }, [update]);

  // Esc trong lúc kéo → huỷ, dòng về chỗ cũ.
  useEffect(() => {
    if (!view) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") reset();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, reset]);

  // Danh sách đổi giữa chừng (tải lại, việc biến mất) → huỷ kéo.
  useEffect(() => {
    const d = drag.current;
    if (d && ids[d.from] !== d.id) reset();
  }, [ids, reset]);

  useEffect(() => stopFrame, []);

  const announce = useCallback(
    (to: number, total: number) => {
      if (movedMessage) setLiveMessage(movedMessage(to + 1, total));
    },
    [movedMessage],
  );

  const handleProps = (id: string): SortableHandleProps => ({
    "data-sortable-handle": id,
    ref: touchGuard,
    style: { touchAction: "none" },
    onPointerDown: (e) => {
      if (disabled || drag.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const box = containerEl.current;
      const from = idsRef.current.indexOf(id);
      if (!box || from < 0) return;
      // Chuột: chặn bôi đen chữ khi kéo. Cảm ứng: touch-action: none trên tay nắm đã chặn cuộn.
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const top = box.getBoundingClientRect().top;
      const boxes = idsRef.current.map((rowId) => {
        const el = box.querySelector<HTMLElement>(`[data-sortable-row="${escapeAttr(rowId)}"]`);
        const r = el?.getBoundingClientRect();
        return { top: r ? r.top - top : 0, height: r?.height ?? 0 };
      });
      drag.current = {
        id,
        from,
        pointerId: e.pointerId,
        startY: e.clientY - top,
        lastClientY: e.clientY,
        boxes,
        active: false,
        to: from,
        scroller: scrollParentOf(box),
      };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      d.lastClientY = e.clientY;
      const wasActive = d.active;
      update();
      if (!wasActive && d.active && frame.current === null) frame.current = requestAnimationFrame(tick);
    },
    onPointerUp: (e) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const { active, from, to, id: movedId } = d;
      reset();
      if (!active || to === null || to === from) return;
      const current = idsRef.current;
      if (current[from] !== movedId) return;
      onReorderRef.current(moveItem(current, from, to), movedId);
      announce(to, current.length);
    },
    onPointerCancel: (e) => {
      if (drag.current?.pointerId === e.pointerId) reset();
    },
    onLostPointerCapture: (e) => {
      // pointerup đến trước lostpointercapture — tới đây mà còn kéo nghĩa là hệ thống đã huỷ cử chỉ.
      if (drag.current?.pointerId === e.pointerId) reset();
    },
    onKeyDown: (e) => {
      if (disabled || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const current = idsRef.current;
      const from = current.indexOf(id);
      const to = from + (e.key === "ArrowUp" ? -1 : 1);
      if (from < 0 || to < 0 || to >= current.length) return;
      onReorderRef.current(moveItem(current, from, to), id);
      announce(to, current.length);
      // Dòng đổi chỗ trong DOM → giữ focus ở tay nắm của dòng vừa chuyển.
      const box = containerEl.current;
      requestAnimationFrame(() => box?.querySelector<HTMLElement>(`[data-sortable-handle="${escapeAttr(id)}"]`)?.focus());
    },
  });

  const rowProps = (id: string): SortableRowProps =>
    view?.id === id
      ? { "data-sortable-row": id, style: { transform: `translateY(${view.dy}px)`, position: "relative", zIndex: 20 } }
      : { "data-sortable-row": id };

  return { containerRef, rowProps, handleProps, liftedId: view?.id ?? null, indicator: view?.indicator ?? null, liveMessage };
}
