// OGS-441 — thẻ số của các tab Tài chính: mỗi số tiền luôn nằm trọn 1 dòng, đủ chữ số (không bẻ dòng, không cắt "…", không viết tắt).
//  - Cỡ chữ số co theo bề rộng thẻ, tối đa `maxPx` (20px máy tính / 17px điện thoại), không nhỏ hơn KPI_MIN_PX (14px).
//  - Phải nhỏ hơn 14px mới vừa → giảm số cột theo bậc đều (7 → 4 → 2 → 1), không co thêm.
//  - Mọi thẻ của 1 nhóm dùng chung 1 cỡ chữ (theo số dài nhất) và cùng bề rộng → cùng hàng thì cùng cỡ chữ, cao bằng nhau.
// Logic thuần (không DOM) để test; phần đo trên trình duyệt ở src/components/finance/use-kpi-fit.ts.

/** Sàn cỡ chữ số của thẻ (PO chốt — dưới 14px khó đọc trên laptop). */
export const KPI_MIN_PX = 14;

/**
 * Bề rộng ƯỚC TÍNH (đơn vị em) của chuỗi ở chữ đậm, chữ số đều — chỉ dùng cho lần vẽ đầu (trước khi trình duyệt đo thật) và cho
 * thẻ không đo (KpiCard ở tab Tài chính của Khách hàng). Cố ý ước rộng hơn thật một chút để không tràn.
 */
export function estimateValueEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (ch >= "0" && ch <= "9") em += 0.66;
    else if (ch === "." || ch === "," || ch === " " || ch === "\u00a0" || ch === "\u202f") em += 0.32;
    else if (ch === "-" || ch === "\u2212" || ch === "/" || ch === "(" || ch === ")") em += 0.5;
    else em += 0.72;
  }
  return Math.round(em * 1.06 * 100) / 100;
}

/** Bề rộng ước tính của số dài nhất trong nhóm (tối thiểu 4em để số ngắn không phình quá cỡ tối đa). */
export function groupValueEm(values: readonly string[]): number {
  return Math.max(4, ...values.map(estimateValueEm));
}

/** Cỡ chữ CSS cho lần vẽ đầu: co theo bề rộng khung chứa (cqi), kẹp trong [14px, maxCss]. */
export function kpiFallbackFontSize(em: number, maxCss: string): string {
  return `clamp(${KPI_MIN_PX}px, calc(100cqi / ${em}), ${maxCss})`;
}

/** Các bậc số cột khi phải chia hàng: số cột thiết kế rồi 4 → 2 → 1 (chỉ các bậc nhỏ hơn). */
export function kpiColSteps(design: number): number[] {
  const start = Math.max(1, Math.floor(design));
  return [start, ...[4, 2, 1].filter((c) => c < start)];
}

export interface KpiFitInput {
  /** Bề rộng khung lưới (px). */
  width: number;
  /** Khoảng cách giữa 2 cột (px). */
  gap: number;
  /** Phần của thẻ không dành cho số: viền + lề trong (px). */
  chrome: number;
  /** Bề rộng số dài nhất ứng với cỡ chữ 1px (px / px). */
  perPx: number;
  /** Số cột theo bố cục thiết kế ở bề rộng màn hiện tại (điện thoại 2, laptop 4, màn rất rộng 7…). */
  design: number;
  /** Cỡ chữ số tối đa (px). */
  maxPx: number;
  minPx?: number;
}

export interface KpiFit {
  cols: number;
  fontPx: number;
}

const floorHalf = (n: number) => Math.floor(n * 2) / 2;

/**
 * Chọn số cột + cỡ chữ: số cột lớn nhất trong các bậc mà số dài nhất vẫn vừa ở cỡ ≥ minPx; cỡ chữ = lớn nhất vừa thẻ (≤ maxPx,
 * làm tròn xuống 0,5px). Tới 1 cột vẫn không vừa 14px (khung hẹp bất thường) → co dưới 14px cho khỏi tràn / bị cắt.
 */
export function pickKpiFit({ width, gap, chrome, perPx, design, maxPx, minPx = KPI_MIN_PX }: KpiFitInput): KpiFit {
  const steps = kpiColSteps(design);
  if (!(perPx > 0) || !(width > 0)) return { cols: steps[0], fontPx: maxPx };
  for (const cols of steps) {
    // Trừ thêm 1px cho sai số làm tròn điểm ảnh.
    const content = (width - gap * (cols - 1)) / cols - chrome - 1;
    const size = Math.min(maxPx, floorHalf(content / perPx));
    if (size >= minPx) return { cols, fontPx: size };
    if (cols === 1) return { cols, fontPx: Math.max(1, size) };
  }
  return { cols: 1, fontPx: minPx };
}
