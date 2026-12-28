// OGS-334 — phép tính của khối kéo đổi thứ tự dòng (src/components/sortable/use-sortable-rows.ts). THUẦN (test sortable-rows-model.test.ts),
// không gắn với bảng nào — bảng khác (vd OGS-318) dùng lại được.
//  - Vị trí dòng đo 1 lần lúc bắt đầu kéo, tính theo mép trên của khung chứa (không phải màn hình) → cuộn trang trong lúc kéo vẫn đúng.
//  - Vị trí thả = số dòng KHÁC (bỏ dòng đang kéo) có điểm giữa nằm trên con trỏ → đúng chỉ số cuối cùng của dòng đang kéo.
//  - Con trỏ ra ngoài khung quá OUTSIDE_SLOP px (trên dòng đầu / dưới dòng cuối) → "ngoài nhóm": không thả được, dòng về chỗ cũ.

/** Khoảng cho phép lệch ra ngoài mép khung mà vẫn tính là trong nhóm (px). */
export const OUTSIDE_SLOP = 8;
/** Phải kéo quá khoảng này (px) mới tính là kéo — nhấn nhẹ / run tay không làm gì. */
export const DRAG_THRESHOLD = 4;

export interface RowBox {
  /** Mép trên của dòng, tính từ mép trên khung chứa (px). */
  top: number;
  height: number;
}

/** Con trỏ (y tính từ mép trên khung chứa) còn trong nhóm không. */
export function isInsideRows(rows: readonly RowBox[], y: number): boolean {
  if (rows.length === 0) return false;
  const first = rows[0];
  const last = rows[rows.length - 1];
  return y >= first.top - OUTSIDE_SLOP && y <= last.top + last.height + OUTSIDE_SLOP;
}

/** Chỉ số mới của dòng `from` khi thả ở y. Ngoài nhóm → null. */
export function dropIndexAt(rows: readonly RowBox[], from: number, y: number): number | null {
  if (!isInsideRows(rows, y)) return null;
  let to = 0;
  rows.forEach((row, i) => {
    if (i !== from && row.top + row.height / 2 < y) to += 1;
  });
  return to;
}

/** Vị trí vạch báo chỗ thả (px từ mép trên khung). Thả lại đúng chỗ cũ / ngoài nhóm → null. */
export function indicatorTop(rows: readonly RowBox[], from: number, to: number | null): number | null {
  if (to === null || to === from || !rows[to]) return null;
  const target = rows[to];
  return to < from ? target.top : target.top + target.height;
}

/** Mảng mới sau khi chuyển phần tử `from` tới `to`. Chỉ số sai → trả bản sao y nguyên. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
