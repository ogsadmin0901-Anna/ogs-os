// Xếp chỗ các khối thời gian chồng giờ trong MỘT cột ngày — kiểu Google Calendar:
// 1) gom cụm các block chồng nhau (bắc cầu: A chồng B, B chồng C → cùng cụm),
// 2) chia cột tham lam trong cụm (block vào cột đầu tiên đã trống tại giờ bắt đầu của nó),
// 3) mỗi block rộng 1/số cột của cụm, rồi giãn sang các cột bên phải còn trống suốt khoảng giờ của nó.
// Hàm thuần (không đụng DOM / React) → dễ test.

export interface LayoutItem {
  id: string;
  /** Phút bắt đầu trong ngày (0–1440). */
  startMin: number;
  /** Phút kết thúc trong ngày (0–1440). */
  endMin: number;
}

export interface LayoutSlot {
  id: string;
  /** Cột (0-based) trong cụm. */
  column: number;
  /** Số cột của cụm. */
  columns: number;
  /** Số cột block chiếm (≥ 1, đã giãn sang phải). */
  span: number;
  /** Vị trí trái, tỉ lệ 0–1 của bề rộng cột ngày. */
  left: number;
  /** Bề rộng, tỉ lệ 0–1 của bề rộng cột ngày. */
  width: number;
}

export interface LayoutOptions {
  /**
   * Thời lượng tối thiểu (phút) khi XÉT CHỒNG — block ngắn được vẽ cao tối thiểu vài px,
   * nên coi nó dài bằng chiều cao hiển thị để 2 block sát nhau không đè chữ lên nhau.
   */
  minDurationMinutes?: number;
}

interface Span {
  id: string;
  start: number;
  end: number;
}

interface Placed {
  span: Span;
  column: number;
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Chia cột tham lam trong 1 cụm — trả vị trí cột của từng block + số cột. */
function assignColumns(cluster: readonly Span[]): { placed: Placed[]; columns: number } {
  const columnEnds: number[] = [];
  const placed = cluster.map((span) => {
    const free = columnEnds.findIndex((end) => end <= span.start);
    const column = free === -1 ? columnEnds.length : free;
    columnEnds[column] = span.end;
    return { span, column };
  });
  return { placed, columns: columnEnds.length };
}

/** Số cột block chiếm: chính nó + các cột bên phải không có block nào chồng giờ. */
function spanToRight(item: Placed, placed: readonly Placed[], columns: number): number {
  let span = 1;
  for (let column = item.column + 1; column < columns; column += 1) {
    const blocked = placed.some((other) => other.column === column && overlaps(other.span, item.span));
    if (blocked) break;
    span += 1;
  }
  return span;
}

function clusterSlots(cluster: readonly Span[]): LayoutSlot[] {
  const { placed, columns } = assignColumns(cluster);
  return placed.map((item) => {
    const span = spanToRight(item, placed, columns);
    return {
      id: item.span.id,
      column: item.column,
      columns,
      span,
      left: item.column / columns,
      width: span / columns,
    };
  });
}

/** Gom các block chồng nhau (bắc cầu) thành cụm — đầu vào đã sắp theo giờ bắt đầu. */
function toClusters(sorted: readonly Span[]): Span[][] {
  const clusters: Span[][] = [];
  let current: Span[] = [];
  let currentEnd = Number.NEGATIVE_INFINITY;
  for (const span of sorted) {
    if (current.length > 0 && span.start >= currentEnd) {
      clusters.push(current);
      current = [];
      currentEnd = Number.NEGATIVE_INFINITY;
    }
    current = [...current, span];
    currentEnd = Math.max(currentEnd, span.end);
  }
  if (current.length > 0) clusters.push(current);
  return clusters;
}

/**
 * Vị trí (trái / rộng theo tỉ lệ cột ngày) của từng block trong 1 ngày.
 * Block bắt đầu sớm hơn đứng trái; cùng giờ bắt đầu → block dài hơn đứng trái.
 */
export function layoutDayBlocks(items: readonly LayoutItem[], options: LayoutOptions = {}): Map<string, LayoutSlot> {
  const minDuration = Math.max(0, options.minDurationMinutes ?? 0);
  const sorted = items
    .map((item) => ({
      id: item.id,
      start: item.startMin,
      end: Math.max(item.endMin, item.startMin + minDuration),
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));

  const slots = toClusters(sorted).flatMap(clusterSlots);
  return new Map(slots.map((slot) => [slot.id, slot]));
}
