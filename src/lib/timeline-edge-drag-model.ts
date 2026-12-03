// Kéo mép trái / phải của thanh epic trên Timeline (EXC-1382) — logic thuần, không phụ thuộc React.
//
// Ngày mới = ô ngày nằm DƯỚI con trỏ trên lưới (vị trí tuyệt đối), không cộng độ lệch vào ngày cũ và không trừ khoảng lệch
// lúc nhấn: thanh bị cắt ở mép lưới / khuất dưới cột tên (ngày bắt đầu trước khung đang xem) vẫn kéo ra đúng ngày dưới con
// trỏ, ô hẹp (xem Quý) không bị lệch vài ngày. Chưa di đủ DRAG_THRESHOLD_PX thì thanh không đổi (không nhảy khi vừa nhấn).

export type BarEdge = "left" | "right";

/** Chuột phải di ít nhất chừng này (px) mới tính là kéo — bấm rồi thả tại chỗ thì không lưu. */
export const DRAG_THRESHOLD_PX = 4;
/** Bề rộng vùng bắt của mỗi tay kéo (px). */
export const EDGE_HANDLE_PX = 12;
/** Thanh hẹp hơn mức này (px) → hai tay kéo nằm hẳn ra ngoài hai mép để không chồng nhau / không che thân thanh. */
export const NARROW_BAR_PX = EDGE_HANDLE_PX * 4;

export function passedDragThreshold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
}

/** Ngày thứ `idx` của lưới (00:00 giờ máy, cùng cách lưới đặt cột ngày). */
export function gridDayAt(timelineStart: Date, idx: number): Date {
  return new Date(timelineStart.getFullYear(), timelineStart.getMonth(), timelineStart.getDate() + idx);
}

interface EdgeGeometry {
  edge: BarEdge;
  /** Chỉ số ngày (0 = ngày đầu lưới) của ngày bắt đầu / kết thúc hiện tại — có thể âm / vượt lưới khi thanh bị cắt. */
  startIdx: number;
  endIdx: number;
  totalDays: number;
  /** Bề rộng vùng thời gian (px). */
  areaWidth: number;
}

/** Sai số số thực khi đổi px ↔ ô ngày (mép đúng ranh giới ô không bị lệch sang ô bên cạnh). */
const CELL_EPS = 1e-6;

/**
 * Khoảng ngày mới khi con trỏ nằm ở `x` (px trong vùng thời gian, vị trí THẬT của con trỏ — không trừ khoảng lệch lúc nhấn).
 * Mép đang kéo (trái hay phải) lấy ô ngày CHỨA x: con trỏ ở đầu / giữa / cuối ô 08 → ngày 08. Kéo ra ngoài lưới thì dừng ở
 * ngày đầu / cuối đang hiển thị. Kẹp đúng luật updateEpic: ngày bắt đầu ≤ ngày kết thúc (cho bằng nhau). Chỉ mép đang kéo
 * đổi, mép kia giữ nguyên.
 */
export function edgeDragRange(geo: EdgeGeometry & { x: number }): { startIdx: number; endIdx: number } {
  const { edge, startIdx, endIdx, totalDays, areaWidth, x } = geo;
  if (totalDays <= 0 || areaWidth <= 0) return { startIdx, endIdx };
  const lastIdx = totalDays - 1;
  const day = Math.floor((x / areaWidth) * totalDays + CELL_EPS);
  if (edge === "left") {
    const s = Math.max(0, Math.min(day, endIdx, lastIdx));
    return { startIdx: s, endIdx };
  }
  const e = Math.min(lastIdx, Math.max(day, startIdx, 0));
  return { startIdx, endIdx: e };
}

/** "YYYY-MM-DD" → "dd/MM/yyyy". */
export function ymdToDmy(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** Nhãn hiện trên thanh trong lúc kéo mép. */
export function edgeDragLabel(edge: BarEdge, ymd: string): string {
  return `${edge === "left" ? "Bắt đầu" : "Kết thúc"}: ${ymdToDmy(ymd)}`;
}

/** Thông báo khi lưu ngày sau khi kéo mép bị lỗi. */
export function edgeSaveErrorMessage(edge: BarEdge, reason: string): string {
  return `Không lưu được ngày ${edge === "left" ? "bắt đầu" : "kết thúc"}: ${reason}`;
}

export interface EdgeHandleLayoutInput {
  /** Vị trí / bề rộng thanh đang vẽ (px trong vùng thời gian). */
  barLeftPx: number;
  barWidthPx: number;
  /** Bề rộng vùng thời gian (px). */
  areaWidth: number;
  /** Mép trái phần lưới đang THẤY (px trong vùng thời gian): cuộn ngang thì cột tên (sticky) che phần lưới bên trái. */
  visibleLeftPx: number;
  /** Thanh bị cắt ở mép trái / phải lưới (ngày nằm ngoài khung đang xem). */
  clippedLeft: boolean;
  clippedRight: boolean;
}

export interface EdgeHandleLayout {
  /** Thanh hẹp → tay kéo nằm hẳn ngoài hai mép. */
  narrow: boolean;
  /** CSS `left` của tay kéo trái so với mép trái thanh (px; âm = ra ngoài thanh). */
  leftOffset: number;
  /** CSS `right` của tay kéo phải so với mép phải thanh (px; âm = ra ngoài thanh). */
  rightOffset: number;
  /** Vị trí vạch dọc trong tay kéo trái / phải (px tính từ mép trái tay kéo) — đúng mép thanh đang thấy. */
  leftLineX: number;
  rightLineX: number;
}

/**
 * Đặt hai tay kéo của thanh epic. Bình thường tay kéo nằm giữa mép; thanh hẹp → nằm ngoài mép; thanh bị cắt → nằm ở mép
 * lưới (trong thanh). Tay kéo không bao giờ ra ngoài phần lưới đang thấy: bên trái bị cột tên (sticky, nằm trên) che — kể cả
 * khi cuộn ngang — nên kẹp về mép lưới đang thấy; bên phải kẹp trong vùng thời gian.
 */
export function edgeHandleLayout(input: EdgeHandleLayoutInput): EdgeHandleLayout {
  const { barLeftPx, barWidthPx, areaWidth, visibleLeftPx, clippedLeft, clippedRight } = input;
  const narrow = barWidthPx < NARROW_BAR_PX;
  const outside = narrow ? -EDGE_HANDLE_PX : -EDGE_HANDLE_PX / 2;

  // Trái: không lấn sang trái mép lưới đang thấy; không đẩy quá đầu bên phải của thanh.
  let leftOffset = clippedLeft ? 0 : outside;
  leftOffset = Math.max(leftOffset, Math.max(0, visibleLeftPx) - barLeftPx);
  leftOffset = Math.min(leftOffset, Math.max(0, barWidthPx - EDGE_HANDLE_PX));
  // Mép trái bị cắt / bị che → vạch ở mép lưới đang thấy (1px để cả vạch 2px nằm trong).
  const leftLineX = Math.max(1, -leftOffset);

  // Phải: không vượt mép phải vùng thời gian.
  const gap = areaWidth - (barLeftPx + barWidthPx);
  let rightOffset = clippedRight ? 0 : outside;
  rightOffset = Math.max(rightOffset, -Math.max(0, gap));
  const rightLineX = Math.min(EDGE_HANDLE_PX - 1, EDGE_HANDLE_PX + rightOffset);

  return { narrow, leftOffset, rightOffset, leftLineX, rightLineX };
}
