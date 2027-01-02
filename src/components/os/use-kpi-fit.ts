"use client";

// Đo thật trên trình duyệt để số trong thẻ KPI nằm trọn 1 dòng (logic chọn ở src/lib/kpi-fit-model.ts).
//
// A) useKpiFit — OGS-441, thẻ Tài chính: co chữ (sàn 14px), thiếu chỗ thì chia hàng. Cách gắn vào 1 nhóm thẻ:
//  - Khung lưới: ref + style của hook, class KPI_FIT_GRID_CLASS cùng biến CSS `--kpi-cols` (số cột thiết kế theo bề rộng màn, vd
//    "[--kpi-cols:2] sm:[--kpi-cols:4]") và `--kpi-max` (cỡ chữ số tối đa, vd "[--kpi-max:17px] sm:[--kpi-max:20px]").
//  - Mỗi thẻ: data-kpi-card + class "@container"; ô số: whitespace-nowrap, style={{ fontSize: kpiValueFontSize(em) }}, bọc số trong
//    <span data-kpi-num> (thẻ ghi chú chữ vàng không có data-kpi-num → không đo, vẫn xuống dòng).
// Lần vẽ đầu (chưa đo) cỡ chữ theo ước tính CSS (cqi); sau khi đo: cùng 1 cỡ chữ cho cả nhóm, thiếu chỗ thì giảm số cột.
//
// B) useKpiFitFixed — OGS-442, thẻ KPI đầu tab (Tổng quan CEO, Khách hàng Studio, People Studio): GIỮ số cột, chỉ co chữ (sàn 10px).
//  - Khung nhóm thẻ: ref + style của hook (đặt biến --kpi-fs). Khung trong file máy chủ → dùng <KpiFitGroup> (kpi-fit-group.tsx).
//  - Ô số: thẻ khối có thuộc tính data-kpi-fit (chỉ khi là số — «Chưa có dữ liệu» không gắn), white-space: nowrap, cỡ chữ
//    kpiFitFontSize(cỡ thiết kế) — trong file CSS viết: --kpi-design: <cỡ>; font-size: min(var(--kpi-fs, var(--kpi-design)), var(--kpi-design)).
//  - Nội dung ô số phải là chữ / thẻ nội dòng (đo bằng Range, không cần bọc thêm thẻ).

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { kpiFallbackFontSize, pickKpiFit, pickKpiFontPx, type KpiFit, type KpiFitBox } from "@/lib/kpi-fit-model";

/** Lưới thẻ: số cột lấy từ biến --kpi-cols (hook ghi đè bằng style khi phải chia hàng). */
export const KPI_FIT_GRID_CLASS = "grid grid-cols-[repeat(var(--kpi-cols),minmax(0,1fr))]";

/** Cỡ chữ ô số: đã đo → --kpi-fs (chung cả nhóm); chưa đo → ước tính theo bề rộng thẻ. */
export function kpiValueFontSize(em: number): string {
  return `var(--kpi-fs, ${kpiFallbackFontSize(em, "var(--kpi-max, 20px)")})`;
}

export function useKpiFit<T extends HTMLElement = HTMLDivElement>(deps: string) {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState<KpiFit | null>(null);

  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    let frame = 0;
    const measure = () => {
      const width = grid.clientWidth;
      const nums = Array.from(grid.querySelectorAll<HTMLElement>("[data-kpi-num]"));
      if (width === 0 || nums.length === 0) return;
      const box = nums[0].parentElement;
      const card = nums[0].closest<HTMLElement>("[data-kpi-card]");
      if (!box || !card) return;
      // Bề rộng số (span nội dòng, không xuống dòng) chia cỡ chữ hiện tại = bề rộng ứng với cỡ 1px — không phụ thuộc lần đo trước.
      let perPx = 0;
      for (const el of nums) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs > 0) perPx = Math.max(perPx, el.getBoundingClientRect().width / fs);
      }
      const style = getComputedStyle(grid);
      const next = pickKpiFit({
        width,
        gap: parseFloat(style.columnGap) || 0,
        chrome: card.getBoundingClientRect().width - box.clientWidth,
        perPx,
        design: parseInt(style.getPropertyValue("--kpi-cols"), 10) || 1,
        maxPx: parseFloat(style.getPropertyValue("--kpi-max")) || 20,
      });
      setFit((prev) => (prev && prev.cols === next.cols && prev.fontPx === next.fontPx ? prev : next));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // ResizeObserver gọi lần đầu ngay khi observe; đổi bề rộng khung (xoay máy, thu sidebar, mở tab đang ẩn) → đo lại.
    const ro = new ResizeObserver(schedule);
    ro.observe(grid);
    // Font web tải xong (display: swap) làm đổi bề rộng chữ số.
    document.fonts?.ready.then(schedule).catch(() => {});
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [deps]);

  const style: CSSProperties | undefined = fit
    ? ({ gridTemplateColumns: `repeat(${fit.cols}, minmax(0, 1fr))`, "--kpi-fs": `${fit.fontPx}px` } as CSSProperties)
    : undefined;
  return { ref, style };
}

/** Thuộc tính đánh dấu ô số được đo (chế độ giữ số cột). */
export const KPI_FIT_ATTR = "data-kpi-fit";

function measureBoxes(root: HTMLElement): KpiFitBox[] {
  const boxes = Array.from(root.querySelectorAll<HTMLElement>(`[${KPI_FIT_ATTR}]`));
  const range = document.createRange();
  return boxes.map((box) => {
    const cs = getComputedStyle(box);
    const avail = box.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const fs = parseFloat(cs.fontSize);
    range.selectNodeContents(box);
    const text = range.getBoundingClientRect().width;
    return { avail, perPx: fs > 0 ? text / fs : 0 };
  });
}

/**
 * Giữ số cột, co chữ cả nhóm cho số dài nhất vừa ô (xem đầu file, mục B). Đo lại khi bề rộng khung đổi (xoay máy, thu sidebar, mở tab
 * đang ẩn), khi số đổi (đổi kỳ, tải lại) và khi font web tải xong. Chỉ đo lại khi bề RỘNG đổi — đổi cỡ chữ làm khung cao / thấp đi,
 * không được kích đo lại (tránh nhảy qua lại 0,5px).
 */
export function useKpiFitFixed<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [fontPx, setFontPx] = useState<number | null>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    let lastWidth = -1;
    const measure = () => {
      const next = pickKpiFontPx(measureBoxes(root));
      setFontPx((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const ro = new ResizeObserver(() => {
      const w = root.clientWidth;
      if (w === lastWidth) return;
      lastWidth = w;
      schedule();
    });
    ro.observe(root);
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, characterData: true, subtree: true });
    document.fonts?.ready.then(schedule).catch(() => {});
    return () => {
      ro.disconnect();
      mo.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const style: CSSProperties | undefined = fontPx === null ? undefined : ({ "--kpi-fs": `${fontPx}px` } as CSSProperties);
  return { ref, style };
}
