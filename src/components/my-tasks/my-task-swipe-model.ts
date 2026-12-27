// OGS-270 — luật THUẦN của cử chỉ trượt trái trên thẻ việc (điện thoại, my-task-swipe.tsx). Test: my-task-swipe-model.test.ts.
//  - Chỉ bắt khi kéo NGANG rõ rệt: quãng ≥ SWIPE_SLOP px và |ngang| > |dọc| × SWIPE_RATIO; kéo dọc trước → bỏ, để trang cuộn bình thường.
//  - Chạm bắt đầu sát mép màn (≤ EDGE_GUARD px) → bỏ: nhường cử chỉ vuốt lùi / tới trang của iPhone Safari.
//  - Kéo trái tối đa bằng bề rộng các nút (+ đoạn co giãn nhỏ); thả quá OPEN_RATIO bề rộng → mở, không thì đóng. Đang mở: kéo phải để đóng.

export const SWIPE_SLOP = 10;
export const SWIPE_RATIO = 1.5;
export const EDGE_GUARD = 24;
export const OPEN_RATIO = 0.4;
/** Bề rộng 1 nút sau thẻ (px). OGS-306: 84 → 76 vì có thêm nút Sửa (3 nút = 228px, iPhone nhỏ 320px vẫn còn thấy tên việc). */
export const SWIPE_ACTION_WIDTH = 76;

export type SwipeIntent = "horizontal" | "vertical" | null;

/** Hướng của cử chỉ theo quãng đã kéo; null = chưa đủ quãng để quyết. */
export function swipeIntent(dx: number, dy: number): SwipeIntent {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < SWIPE_SLOP && ay < SWIPE_SLOP) return null;
  return ax > ay * SWIPE_RATIO ? "horizontal" : "vertical";
}

/** Chạm bắt đầu sát mép trái / phải màn hình (cử chỉ hệ thống). */
export const startsAtEdge = (x: number, viewportWidth: number): boolean => x <= EDGE_GUARD || x >= viewportWidth - EDGE_GUARD;

/** Độ lệch thẻ khi đang kéo: từ `base` (0 = đóng, −width = mở) cộng quãng kéo; không qua phải; qua bề rộng nút thì co giãn (1/3). */
export function dragOffset(base: number, dx: number, width: number): number {
  const raw = Math.min(0, base + dx);
  if (raw >= -width) return raw;
  return -width + (raw + width) / 3;
}

/** Thả tay: mở (true) khi đã kéo quá OPEN_RATIO bề rộng các nút. */
export const settlesOpen = (offset: number, width: number): boolean => width > 0 && offset <= -width * OPEN_RATIO;
