import {
  DEFAULT_BLOCK_MINUTES,
  MINUTES_PER_DAY,
  MIN_BLOCK_MINUTES,
  SNAP_MINUTES,
  clampNumber,
  formatMinuteRange,
  snapMinutes,
  type Ymd,
} from "@/lib/calendar-time";
import { CLICK_SLOT_MINUTES, DRAG_THRESHOLD_PX, blockHeightPx, minutesToPx, pxToMinutes } from "./calendar-constants";
import type { DraftRange } from "./draft-store";

// Thao tác chuột trên lưới lịch — DOM thuần (pointer events + pointer capture), KHÔNG setState mỗi lần
// pointermove: kéo tạo cập nhật store nháp (chỉ đổi khi sang ô 15 phút khác), kéo / co giãn block
// đổi transform / height / chữ dòng giờ trực tiếp trên phần tử rồi trả lại nguyên trạng khi thả — React vẽ giờ mới
// (lạc quan) ngay sau đó. Dòng giờ `[data-block-time]` phải có 1 chuỗi con duy nhất (calendar-block.tsx → TimeLine).

export interface PointerStart {
  pointerId: number;
  clientX: number;
  clientY: number;
}

type Cleanup = () => void;

/** Phút trong ngày dưới con trỏ (chưa làm tròn), kẹp 0–1440. */
function minutesAt(column: HTMLElement, clientY: number): number {
  const rect = column.getBoundingClientRect();
  return clampNumber(pxToMinutes(clientY - rect.top), 0, MINUTES_PER_DAY);
}

/** Ô 15 phút chứa phút `minutes` → [đầu ô, cuối ô]. */
function slotOf(minutes: number): [number, number] {
  const start = Math.min(Math.floor(minutes / SNAP_MINUTES) * SNAP_MINUTES, MINUTES_PER_DAY - SNAP_MINUTES);
  return [start, start + SNAP_MINUTES];
}

function movedEnough(start: PointerStart, e: PointerEvent): boolean {
  return Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= DRAG_THRESHOLD_PX;
}

function capture(element: HTMLElement, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Con trỏ đã nhả trước khi kịp capture → vẫn nhận sự kiện bình thường trên phần tử.
  }
}

function release(element: HTMLElement, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  } catch {
    // Bỏ qua: capture đã mất.
  }
}

/** "escape": người dùng bấm Esc khi CHƯA thả chuột · "lost": trình duyệt huỷ con trỏ / component unmount. */
type CancelReason = "escape" | "lost";

/** Gắn listener cho 1 thao tác; trả hàm gỡ toàn bộ. Esc huỷ thao tác. */
function listen(
  element: HTMLElement,
  handlers: { move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: (reason: CancelReason) => void },
): Cleanup {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    handlers.cancel("escape");
  };
  const onCancel = () => handlers.cancel("lost");
  element.addEventListener("pointermove", handlers.move);
  element.addEventListener("pointerup", handlers.up);
  element.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
  return () => {
    element.removeEventListener("pointermove", handlers.move);
    element.removeEventListener("pointerup", handlers.up);
    element.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
  };
}

// ---------------------------------------------------------------------------------------------
// Kéo trên vùng trống của 1 cột ngày → tạo khối (bấm không kéo → khối 60 phút ở ô nửa giờ đó).
// ---------------------------------------------------------------------------------------------

export interface CreateGestureOptions extends PointerStart {
  column: HTMLElement;
  day: Ymd;
  onPreview: (draft: DraftRange | null) => void;
  onCommit: (draft: DraftRange) => void;
  /** Gọi khi thao tác kết thúc (thả / huỷ) để bên gọi quên hàm huỷ. */
  onEnd: () => void;
}

export function startCreateGesture(opts: CreateGestureOptions): Cleanup {
  const { column, day } = opts;
  const anchor = minutesAt(column, opts.clientY);
  let moved = false;

  const rangeTo = (clientY: number): DraftRange => {
    const [aStart, aEnd] = slotOf(anchor);
    const [cStart, cEnd] = slotOf(minutesAt(column, clientY));
    return { day, startMin: Math.min(aStart, cStart), endMin: Math.max(aEnd, cEnd) };
  };

  const clickRange = (): DraftRange => {
    const start = Math.min(Math.floor(anchor / CLICK_SLOT_MINUTES) * CLICK_SLOT_MINUTES, MINUTES_PER_DAY - CLICK_SLOT_MINUTES);
    return { day, startMin: start, endMin: Math.min(start + DEFAULT_BLOCK_MINUTES, MINUTES_PER_DAY) };
  };

  let stop: Cleanup = () => {};
  const end = () => {
    stop();
    release(column, opts.pointerId);
    opts.onEnd();
  };
  const cancel = () => {
    end();
    opts.onPreview(null);
  };

  capture(column, opts.pointerId);
  stop = listen(column, {
    move: (e) => {
      if (e.pointerId !== opts.pointerId) return;
      if (!moved && !movedEnough(opts, e)) return;
      moved = true;
      opts.onPreview(rangeTo(e.clientY));
    },
    up: (e) => {
      if (e.pointerId !== opts.pointerId) return;
      end();
      opts.onCommit(moved ? rangeTo(e.clientY) : clickRange());
    },
    cancel,
  });
  return cancel;
}

// ---------------------------------------------------------------------------------------------
// Kéo thân block → dời (giữ thời lượng, có thể sang cột ngày khác); kéo mép dưới → đổi giờ kết thúc.
// ---------------------------------------------------------------------------------------------

export interface BlockRange {
  day: Ymd;
  startMin: number;
  endMin: number;
}

export interface BlockGestureOptions extends PointerStart, BlockRange {
  mode: "move" | "resize";
  element: HTMLElement;
  /** Các cột ngày đang hiển thị (phần tử có data-day). */
  getColumns: () => HTMLElement[];
  onCommit: (next: BlockRange) => void;
  onEnd: () => void;
}

function columnAt(columns: HTMLElement[], clientX: number): HTMLElement | null {
  if (columns.length === 0) return null;
  const hit = columns.find((col) => {
    const rect = col.getBoundingClientRect();
    return clientX >= rect.left && clientX < rect.right;
  });
  if (hit) return hit;
  return clientX < columns[0].getBoundingClientRect().left ? columns[0] : columns[columns.length - 1];
}

/**
 * Sau khi kéo, trình duyệt vẫn bắn "click" lên block → đánh dấu để onClick bỏ qua đúng 1 lần.
 * Huỷ bằng Esc khi chuột CHƯA thả → giữ dấu tới lần thả chuột kế tiếp.
 */
function suppressNextClick(element: HTMLElement, pointerStillDown: boolean): void {
  element.dataset.suppressClick = "1";
  const clear = () => {
    setTimeout(() => {
      delete element.dataset.suppressClick;
    }, 0);
  };
  if (pointerStillDown) window.addEventListener("pointerup", clear, { once: true, capture: true });
  else clear();
}

export function startBlockGesture(opts: BlockGestureOptions): Cleanup {
  const { element } = opts;
  const origin = element.closest<HTMLElement>("[data-day]");
  if (!origin) return () => {};
  const duration = opts.endMin - opts.startMin;
  const originTop = origin.getBoundingClientRect().top;
  const label = element.querySelector<HTMLElement>("[data-block-time]");
  const saved = {
    transform: element.style.transform,
    height: element.style.height,
    zIndex: element.style.zIndex,
    boxShadow: element.style.boxShadow,
    label: label?.textContent ?? null,
  };
  let moved = false;
  let next: BlockRange = { day: opts.day, startMin: opts.startMin, endMin: opts.endMin };
  // Giá trị xem trước đã ghi lên phần tử (null = chưa ghi).
  let previewHeight: string | null = null;
  let previewLabel: string | null = null;

  // height + chữ dòng giờ do React quản lý: chỉ trả lại khi phần tử vẫn hiện giá trị xem trước — React đã vẽ giá trị
  // mới trong lúc kéo (vd khối được hoàn tác vì server từ chối) thì giữ của React.
  const restore = () => {
    element.style.transform = saved.transform;
    if (previewHeight !== null && element.style.height === previewHeight) element.style.height = saved.height;
    element.style.zIndex = saved.zIndex;
    element.style.boxShadow = saved.boxShadow;
    if (label && saved.label !== null && previewLabel !== null && label.textContent === previewLabel) {
      label.textContent = saved.label;
    }
    delete element.dataset.dragging;
    document.body.style.removeProperty("cursor");
  };

  const lift = () => {
    element.dataset.dragging = "true";
    element.style.zIndex = "30";
    element.style.boxShadow = "0 10px 24px -8px rgba(15, 23, 42, 0.45)";
    document.body.style.cursor = opts.mode === "move" ? "grabbing" : "ns-resize";
  };

  const preview = (e: PointerEvent) => {
    // Đo theo cột gốc lúc này (lưới có thể đã cuộn trong lúc kéo).
    const scrolled = origin.getBoundingClientRect().top - originTop;
    const deltaMin = pxToMinutes(e.clientY - opts.clientY - scrolled);
    if (opts.mode === "resize") {
      const endMin = clampNumber(snapMinutes(opts.endMin + deltaMin), opts.startMin + MIN_BLOCK_MINUTES, MINUTES_PER_DAY);
      next = { day: opts.day, startMin: opts.startMin, endMin };
      element.style.height = `${blockHeightPx(endMin - opts.startMin)}px`;
      previewHeight = element.style.height;
    } else {
      const startMin = clampNumber(snapMinutes(opts.startMin + deltaMin), 0, MINUTES_PER_DAY - duration);
      const target = columnAt(opts.getColumns(), e.clientX) ?? origin;
      next = { day: target.dataset.day ?? opts.day, startMin, endMin: startMin + duration };
      const dx = target.getBoundingClientRect().left - origin.getBoundingClientRect().left;
      element.style.transform = `translate(${dx}px, ${minutesToPx(startMin - opts.startMin)}px)`;
    }
    if (label) {
      previewLabel = formatMinuteRange(next.startMin, next.endMin);
      label.textContent = previewLabel;
    }
  };

  let stop: Cleanup = () => {};
  const end = (pointerStillDown: boolean) => {
    stop();
    release(element, opts.pointerId);
    restore();
    if (moved) suppressNextClick(element, pointerStillDown);
    opts.onEnd();
  };

  capture(element, opts.pointerId);
  stop = listen(element, {
    move: (e) => {
      if (e.pointerId !== opts.pointerId) return;
      if (!moved && !movedEnough(opts, e)) return;
      if (!moved) lift();
      moved = true;
      preview(e);
    },
    up: (e) => {
      if (e.pointerId !== opts.pointerId) return;
      const wasMoved = moved;
      end(false);
      const changed = next.day !== opts.day || next.startMin !== opts.startMin || next.endMin !== opts.endMin;
      if (wasMoved && changed) opts.onCommit(next);
    },
    cancel: (reason) => end(reason === "escape"),
  });
  return () => end(false);
}
