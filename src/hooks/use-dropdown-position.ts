"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  ANCHOR_GAP,
  computeDropdownLayout,
  MENU_Z_INDEX,
  type AnchorRect,
  type BoxSize,
  type DropdownOptions,
  type ViewportBox,
  visibleViewport,
} from "@/lib/ui/dropdown-layout-model";

export { computeDropdownLayout, type AnchorRect, type BoxSize, type DropdownLayout, type DropdownOptions, type ViewportBox } from "@/lib/ui/dropdown-layout-model";

interface Geometry {
  anchor: AnchorRect;
  viewport: ViewportBox;
  /** Kích thước tự nhiên của menu (chưa bị giới hạn) — null = chưa đo. */
  menu: BoxSize | null;
}

function readAnchor(el: HTMLElement): AnchorRect {
  const rect = el.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width };
}

/**
 * Kích thước khối chứa của phần tử `position: fixed` (không tính thanh cuộn) + vùng đang nhìn thấy (visual viewport) — bàn phím
 * ảo trên điện thoại chỉ thu nhỏ vùng nhìn thấy (OGS-98).
 */
function readViewport(): ViewportBox {
  const root = document.documentElement;
  const visual = window.visualViewport;
  return visibleViewport({ width: root.clientWidth, height: root.clientHeight }, visual ? { offsetTop: visual.offsetTop, height: visual.height } : null);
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
    // Bàn phím ảo bật / tắt, trình duyệt đẩy trang lên → vùng nhìn thấy đổi, khung trang không đổi (không có "resize" của window).
    const onVisualChange = () => schedule(false);
    const visual = window.visualViewport;
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    visual?.addEventListener("resize", onVisualChange);
    visual?.addEventListener("scroll", onVisualChange);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      visual?.removeEventListener("resize", onVisualChange);
      visual?.removeEventListener("scroll", onVisualChange);
    };
  }, [open, measure, menuRef]);

  return { style: toStyle(geometry, options), anchorWidth: geometry?.anchor.width ?? 0 };
}
