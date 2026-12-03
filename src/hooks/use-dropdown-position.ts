"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

/** Khoảng cách giữa trigger và menu (px). */
const ANCHOR_GAP = 4;
/** Lề tối thiểu giữa menu và mép viewport (px). */
const VIEWPORT_MARGIN = 8;
/** Chiều cao tối thiểu của menu khi trigger đã sát / khuất mép (tránh menu bẹp còn 0px). */
const MIN_MENU_HEIGHT = 120;
const MENU_Z_INDEX = 9999;

export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export interface BoxSize {
  width: number;
  height: number;
}

export interface DropdownLayout {
  placement: "below" | "above";
  /** Có khi mở xuống. */
  top?: number;
  /** Có khi lật lên: neo đáy menu ngay trên trigger → menu co/giãn (lọc) vẫn dính trigger. */
  bottom?: number;
  left: number;
  /** Chỗ còn lại ở phía đã chọn — menu cuộn bên trong khi dài hơn. */
  maxHeight: number;
}

export interface DropdownOptions {
  /**
   * Lật ngang: menu canh mép TRÁI trigger khi bên phải đủ chỗ, không thì canh mép PHẢI trigger
   * (thay vì chỉ đẩy sát mép viewport). Sau đó vẫn kẹp trong viewport.
   */
  flipX?: boolean;
}

function horizontalLeft(anchor: AnchorRect, menu: BoxSize, viewport: BoxSize, flipX: boolean): number {
  const maxLeft = viewport.width - menu.width - VIEWPORT_MARGIN;
  const fitsRight = anchor.left + menu.width <= viewport.width - VIEWPORT_MARGIN;
  const preferred = flipX && !fitsRight ? anchor.left + anchor.width - menu.width : anchor.left;
  return Math.max(VIEWPORT_MARGIN, Math.min(preferred, maxLeft));
}

/**
 * Chọn vị trí cho menu `position: fixed` để KHÔNG tràn viewport: mở xuống nếu đủ chỗ,
 * không thì sang phía còn nhiều chỗ hơn (lật lên); giới hạn chiều cao theo chỗ còn lại
 * và kẹp ngang trong viewport (tuỳ chọn lật ngang `flipX`). Hàm thuần (dễ test).
 */
export function computeDropdownLayout(anchor: AnchorRect, menu: BoxSize, viewport: BoxSize, options: DropdownOptions = {}): DropdownLayout {
  const spaceBelow = viewport.height - anchor.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
  const spaceAbove = anchor.top - ANCHOR_GAP - VIEWPORT_MARGIN;
  const left = horizontalLeft(anchor, menu, viewport, options.flipX ?? false);

  if (menu.height <= spaceBelow || spaceBelow >= spaceAbove) {
    return { placement: "below", top: anchor.bottom + ANCHOR_GAP, left, maxHeight: Math.max(spaceBelow, MIN_MENU_HEIGHT) };
  }
  return {
    placement: "above",
    bottom: viewport.height - anchor.top + ANCHOR_GAP,
    left,
    maxHeight: Math.max(spaceAbove, MIN_MENU_HEIGHT),
  };
}

interface Geometry {
  anchor: AnchorRect;
  viewport: BoxSize;
  /** Kích thước tự nhiên của menu (chưa bị giới hạn) — null = chưa đo. */
  menu: BoxSize | null;
}

function readAnchor(el: HTMLElement): AnchorRect {
  const rect = el.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width };
}

/** Kích thước khối chứa của phần tử `position: fixed` (không tính thanh cuộn). */
function readViewport(): BoxSize {
  const root = document.documentElement;
  return { width: root.clientWidth, height: root.clientHeight };
}

function toStyle(geometry: Geometry | null, options: DropdownOptions): CSSProperties {
  const base: CSSProperties = { position: "fixed", zIndex: MENU_Z_INDEX };
  // Các pha đo dưới đây đều chạy trong layout effect → không bao giờ được vẽ ra màn hình.
  if (!geometry) return { ...base, top: 0, left: 0 };
  const { anchor, viewport, menu } = geometry;
  if (!menu) return { ...base, top: anchor.bottom + ANCHOR_GAP, left: anchor.left };
  const { top, bottom, left, maxHeight } = computeDropdownLayout(anchor, menu, viewport, options);
  return { ...base, top, bottom, left, maxHeight };
}

export interface DropdownPosition {
  /** Style cho menu portal (position/top|bottom/left/maxHeight/zIndex). */
  style: CSSProperties;
  /** Bề rộng trigger — để menu khớp chiều rộng trigger nếu cần. */
  anchorWidth: number;
}

/**
 * Định vị menu dropdown (portal ra `document.body`, `position: fixed`) bám theo trigger mà
 * luôn nằm trong viewport: lật lên khi phía dưới không đủ chỗ, giới hạn chiều cao (menu tự
 * cuộn), kẹp ngang; đo lại khi cuộn (mọi container) / resize. Menu nên là flex-column với
 * vùng danh sách `min-h-0 overflow-y-auto` để co lại theo `maxHeight`.
 */
export function useDropdownPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  options: DropdownOptions = {},
): DropdownPosition {
  const [geometry, setGeometry] = useState<Geometry | null>(null);

  /** Đo lại trigger + viewport; `remeasureMenu` = đo lại cả kích thước tự nhiên của menu. */
  const measure = useCallback(
    (remeasureMenu: boolean) => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      setGeometry((prev) => ({
        anchor: readAnchor(trigger),
        viewport: readViewport(),
        menu: remeasureMenu ? null : (prev?.menu ?? null),
      }));
    },
    [triggerRef],
  );

  // Pha 1: vừa mở → đo trigger (menu tạm đặt ngay dưới trigger, chưa giới hạn).
  useLayoutEffect(() => {
    if (open) measure(true);
    else setGeometry(null);
  }, [open, measure]);

  // Pha 2: menu đã render ở kích thước tự nhiên → đo, rồi toStyle() chọn vị trí cuối.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !geometry || geometry.menu || !menu) return;
    const size = { width: menu.offsetWidth, height: menu.offsetHeight };
    setGeometry((prev) => (prev && !prev.menu ? { ...prev, menu: size } : prev));
  }, [open, geometry, menuRef]);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let remeasurePending = false; // resize + scroll cùng frame → vẫn đo lại menu
    const schedule = (remeasureMenu: boolean) => {
      remeasurePending = remeasurePending || remeasureMenu;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        measure(remeasurePending);
        remeasurePending = false;
      });
    };
    const onScroll = (event: Event) => {
      // Cuộn bên trong chính menu không làm trigger dịch chuyển.
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      schedule(false);
    };
    const onResize = () => schedule(true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, measure, menuRef]);

  return { style: toStyle(geometry, options), anchorWidth: geometry?.anchor.width ?? 0 };
}
