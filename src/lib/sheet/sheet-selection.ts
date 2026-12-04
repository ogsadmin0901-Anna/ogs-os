// Lưới kiểu Excel dùng chung (Sheet KPI, Sheet khách hàng EXC-2027) — hình học vùng chọn: chọn vùng, di chuyển bằng phím,
// dán ma trận, kéo điền. THUẦN (toạ độ r = chỉ số dòng đang hiện, c = chỉ số cột) — test: sheet-selection.test.ts.

export interface CellPos {
  r: number;
  c: number;
}

/**
 * anchor = góc bắt đầu chọn · focus = góc kia (shift + mũi tên / kéo chuột) → vùng chọn.
 * active = ô "đang đứng" (sửa / gõ đè / dán bắt đầu ở đây), luôn nằm trong vùng — Enter / Tab đi vòng trong vùng.
 */
export interface Selection {
  anchor: CellPos;
  focus: CellPos;
  active: CellPos;
}

export interface CellRange {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

export interface GridSize {
  rows: number;
  cols: number;
}

export type MoveDir = "up" | "down" | "left" | "right";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function clampPos(pos: CellPos, size: GridSize): CellPos {
  return { r: clamp(pos.r, 0, Math.max(0, size.rows - 1)), c: clamp(pos.c, 0, Math.max(0, size.cols - 1)) };
}

export function singleSelection(pos: CellPos): Selection {
  return { anchor: pos, focus: pos, active: pos };
}

/** Chọn vùng từ anchor tới focus (ô đang đứng = anchor). */
export function rangeSelection(anchor: CellPos, focus: CellPos): Selection {
  return { anchor, focus, active: anchor };
}

/** Giữ vùng chọn nằm trong lưới (sau khi lọc / đổi nhóm làm ít dòng đi). */
export function clampSelection(sel: Selection, size: GridSize): Selection {
  return { anchor: clampPos(sel.anchor, size), focus: clampPos(sel.focus, size), active: clampPos(sel.active, size) };
}

/** Selection có đúng vùng `range`, ô đang đứng = góc trên-trái. */
export function selectRange(range: CellRange): Selection {
  const anchor = { r: range.r0, c: range.c0 };
  return { anchor, focus: { r: range.r1, c: range.c1 }, active: anchor };
}

export function selectionRange(sel: Selection): CellRange {
  return {
    r0: Math.min(sel.anchor.r, sel.focus.r),
    r1: Math.max(sel.anchor.r, sel.focus.r),
    c0: Math.min(sel.anchor.c, sel.focus.c),
    c1: Math.max(sel.anchor.c, sel.focus.c),
  };
}

export function rangeSize(range: CellRange): { rows: number; cols: number } {
  return { rows: range.r1 - range.r0 + 1, cols: range.c1 - range.c0 + 1 };
}

export function isMultiCell(range: CellRange): boolean {
  return range.r1 > range.r0 || range.c1 > range.c0;
}

export function inRange(range: CellRange, r: number, c: number): boolean {
  return r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;
}

const DELTA: Record<MoveDir, CellPos> = {
  up: { r: -1, c: 0 },
  down: { r: 1, c: 0 },
  left: { r: 0, c: -1 },
  right: { r: 0, c: 1 },
};

/**
 * Mũi tên: không giữ Shift → ô mới thành vùng 1 ô; giữ Shift → kéo dài vùng (đổi focus, anchor đứng yên).
 * `jump` (Ctrl / Cmd + mũi tên) → nhảy tới mép lưới.
 */
export function moveSelection(sel: Selection, dir: MoveDir, size: GridSize, extend: boolean, jump = false): Selection {
  const from = extend ? sel.focus : sel.active;
  const d = DELTA[dir];
  const target = jump
    ? {
        r: d.r === 0 ? from.r : d.r < 0 ? 0 : size.rows - 1,
        c: d.c === 0 ? from.c : d.c < 0 ? 0 : size.cols - 1,
      }
    : { r: from.r + d.r, c: from.c + d.c };
  const next = clampPos(target, size);
  return extend ? { anchor: sel.anchor, focus: next, active: sel.anchor } : singleSelection(next);
}

/**
 * Enter / Tab: di chuyển ô đang đứng. Vùng nhiều ô → đi vòng TRONG vùng (như Excel: Enter xuống, hết cột sang cột kế;
 * Tab sang phải, hết dòng xuống dòng kế), vùng chọn giữ nguyên. Vùng 1 ô → đi 1 bước, dừng ở mép lưới.
 */
export function stepActive(sel: Selection, key: "enter" | "tab", backwards: boolean, size: GridSize): Selection {
  const range = selectionRange(sel);
  if (!isMultiCell(range)) {
    const dir: MoveDir = key === "enter" ? (backwards ? "up" : "down") : backwards ? "left" : "right";
    return moveSelection(sel, dir, size, false);
  }
  const { rows, cols } = rangeSize(range);
  const total = rows * cols;
  const { r, c } = sel.active;
  // Thứ tự duyệt: Enter theo cột, Tab theo dòng.
  const index = key === "enter" ? (c - range.c0) * rows + (r - range.r0) : (r - range.r0) * cols + (c - range.c0);
  const nextIndex = (index + (backwards ? -1 : 1) + total) % total;
  const active =
    key === "enter"
      ? { r: range.r0 + (nextIndex % rows), c: range.c0 + Math.floor(nextIndex / rows) }
      : { r: range.r0 + Math.floor(nextIndex / cols), c: range.c0 + (nextIndex % cols) };
  return { ...sel, active };
}

/** Ô đích của 1 lần dán / điền: giá trị thô lấy từ matrix[sr][sc]. */
export interface PlacedCell<T> {
  r: number;
  c: number;
  value: T;
}

/**
 * Dán ma trận vào lưới (Excel):
 * - 1 giá trị + vùng nhiều ô → điền cả vùng.
 * - Vùng chọn là bội số kích thước ma trận → lặp ma trận phủ vùng.
 * - Còn lại → dán từ góc trên-trái vùng, cắt phần tràn ra ngoài lưới.
 */
export function placeMatrix<T>(matrix: readonly (readonly T[])[], range: CellRange, size: GridSize): PlacedCell<T>[] {
  const mRows = matrix.length;
  const mCols = Math.max(0, ...matrix.map((row) => row.length));
  if (mRows === 0 || mCols === 0) return [];
  const sel = rangeSize(range);
  const tile = sel.rows % mRows === 0 && sel.cols % mCols === 0 && (sel.rows > mRows || sel.cols > mCols);
  const rows = tile ? sel.rows : mRows;
  const cols = tile ? sel.cols : mCols;
  const out: PlacedCell<T>[] = [];
  for (let i = 0; i < rows; i++) {
    const r = range.r0 + i;
    if (r >= size.rows) break;
    const src = matrix[i % mRows];
    for (let j = 0; j < cols; j++) {
      const c = range.c0 + j;
      if (c >= size.cols) break;
      const sj = j % mCols;
      // Dòng ngắn hơn (CSV lệch cột) → ô thiếu bỏ qua, không ghi đè.
      if (sj >= src.length) continue;
      out.push({ r, c, value: src[sj] });
    }
  }
  return out;
}

/**
 * Kéo nút điền (góc dưới-phải vùng chọn) tới ô `to`: kéo theo trục lệch xa hơn ra ngoài vùng (xuống hoặc sang phải;
 * lên / trái cũng được). Trả về vùng đích sau khi điền (gồm vùng nguồn) hoặc null khi `to` còn trong vùng.
 */
export function fillTargetRange(source: CellRange, to: CellPos): CellRange | null {
  const down = to.r - source.r1;
  const up = source.r0 - to.r;
  const right = to.c - source.c1;
  const left = source.c0 - to.c;
  const vertical = Math.max(down, up);
  const horizontal = Math.max(right, left);
  if (vertical <= 0 && horizontal <= 0) return null;
  if (vertical >= horizontal) {
    return down >= up ? { ...source, r1: to.r } : { ...source, r0: to.r };
  }
  return right >= left ? { ...source, c1: to.c } : { ...source, c0: to.c };
}

/** Ô cần ghi khi điền `target` bằng mẫu `source` (lặp mẫu, không tạo dãy số). Ô nguồn không ghi lại. */
export function fillCells(source: CellRange, target: CellRange): { r: number; c: number; fromR: number; fromC: number }[] {
  const { rows, cols } = rangeSize(source);
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  const out: { r: number; c: number; fromR: number; fromC: number }[] = [];
  for (let r = target.r0; r <= target.r1; r++) {
    for (let c = target.c0; c <= target.c1; c++) {
      if (inRange(source, r, c)) continue;
      out.push({ r, c, fromR: source.r0 + mod(r - source.r0, rows), fromC: source.c0 + mod(c - source.c0, cols) });
    }
  }
  return out;
}

/** "Điền sang phải": mỗi dòng của vùng lấy giá trị cột đầu vùng chép sang các cột còn lại. */
export function fillRightCells(range: CellRange): { r: number; c: number; fromR: number; fromC: number }[] {
  const out: { r: number; c: number; fromR: number; fromC: number }[] = [];
  for (let r = range.r0; r <= range.r1; r++) {
    for (let c = range.c0 + 1; c <= range.c1; c++) out.push({ r, c, fromR: r, fromC: range.c0 });
  }
  return out;
}

/** Ma trận giá trị của vùng (để Ctrl+C). */
export function rangeMatrix<T>(range: CellRange, get: (r: number, c: number) => T): T[][] {
  const out: T[][] = [];
  for (let r = range.r0; r <= range.r1; r++) {
    const row: T[] = [];
    for (let c = range.c0; c <= range.c1; c++) row.push(get(r, c));
    out.push(row);
  }
  return out;
}
