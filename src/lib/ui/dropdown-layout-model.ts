// Vị trí menu dropdown `position: fixed` (portal ra body) — hàm thuần, dùng trong src/hooks/use-dropdown-position.ts.
// OGS-98: tính theo VÙNG NHÌN THẤY (visual viewport) — trên điện thoại, bàn phím ảo (gõ vào ô tìm) chỉ thu nhỏ vùng nhìn thấy,
// không đổi khung trang, nên trước đây menu mở xuống có thể nằm dưới bàn phím.

/** Khoảng cách giữa trigger và menu (px). */
export const ANCHOR_GAP = 4;
/** Lề tối thiểu giữa menu và mép viewport (px). */
export const VIEWPORT_MARGIN = 8;
/** Chiều cao tối thiểu của menu khi trigger đã sát / khuất mép (tránh menu bẹp còn 0px). */
export const MIN_MENU_HEIGHT = 120;
export const MENU_Z_INDEX = 9999;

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

/**
 * Khung trang (layout viewport — gốc toạ độ của `position: fixed`) + vùng đang nhìn thấy (visual viewport, cùng toạ độ).
 * Không có `visibleTop` / `visibleHeight` = nhìn thấy cả khung trang.
 */
export interface ViewportBox extends BoxSize {
  /** Mép trên vùng nhìn thấy (px, từ mép trên khung trang) — > 0 khi trình duyệt đẩy trang lên cho bàn phím. */
  visibleTop?: number;
  /** Chiều cao vùng nhìn thấy (px) — nhỏ hơn `height` khi bàn phím ảo đang mở. */
  visibleHeight?: number;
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
 * Chọn vị trí cho menu `position: fixed` để KHÔNG tràn vùng nhìn thấy: mở xuống nếu đủ chỗ,
 * không thì sang phía còn nhiều chỗ hơn (lật lên); giới hạn chiều cao theo chỗ còn lại
 * và kẹp ngang trong viewport (tuỳ chọn lật ngang `flipX`).
 */
export function computeDropdownLayout(anchor: AnchorRect, menu: BoxSize, viewport: ViewportBox, options: DropdownOptions = {}): DropdownLayout {
  const visibleTop = viewport.visibleTop ?? 0;
  const visibleBottom = visibleTop + (viewport.visibleHeight ?? viewport.height);
  const spaceBelow = visibleBottom - anchor.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
  const spaceAbove = anchor.top - visibleTop - ANCHOR_GAP - VIEWPORT_MARGIN;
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

/**
 * Vùng nhìn thấy (theo visual viewport) trong toạ độ khung trang, kẹp trong khung trang. `visual` = null (trình duyệt không có
 * visualViewport) → cả khung trang.
 */
export function visibleViewport(layout: BoxSize, visual: { offsetTop: number; height: number } | null): ViewportBox {
  if (!visual || !(visual.height > 0)) return { ...layout };
  const visibleTop = Math.min(Math.max(0, visual.offsetTop), layout.height);
  const visibleHeight = Math.max(0, Math.min(visual.height, layout.height - visibleTop));
  return { ...layout, visibleTop, visibleHeight };
}
