// Thẻ KPI có số to: mỗi số luôn nằm trọn 1 dòng, đủ chữ số (không bẻ dòng, không cắt "…", không viết tắt "tr / tỷ / K / M").
// Dùng chung cho mọi nhóm thẻ số của OS (OGS-441 Tài chính, OGS-442 Tổng quan CEO / Khách hàng Studio / People Studio).
// 2 chế độ:
//  - Chia hàng (OGS-441, Tài chính — pickKpiFit): cỡ chữ co theo bề rộng thẻ, tối đa `maxPx`, không nhỏ hơn KPI_MIN_PX (14px); phải nhỏ
//    hơn 14px mới vừa → giảm số cột theo bậc đều (7 → 4 → 2 → 1), không co thêm.
//  - Giữ số cột (OGS-442 — pickKpiFontPx): không đổi bố cục; cỡ chữ = cỡ thiết kế của ô (CSS), chỉ co khi số không vừa, thấp nhất
//    KPI_HARD_MIN_PX (10px). Cỡ thiết kế ≥ 14px nên chữ chỉ dưới 14px khi số quá dài (vd 15 chữ số trên điện thoại).
//  - Mọi thẻ của 1 nhóm dùng chung 1 cỡ chữ (theo số dài nhất) → cùng hàng thì cùng cỡ chữ.
// Dòng phụ dưới số: splitKeepTogether tách cụm "số + đơn vị" (vd "1.416.666.667 ₫/tháng") để không bị bẻ; câu vẫn xuống dòng ở chỗ khác.
// Logic thuần (không DOM) để test; phần đo trên trình duyệt ở src/components/os/use-kpi-fit.ts.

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

// ---------- Giữ số cột (OGS-442) ----------

/** Cỡ chữ thấp nhất khi giữ số cột (PO chốt OGS-442 Q1): chỉ số quá dài mới co dưới 14px, không dưới 10px. */
export const KPI_HARD_MIN_PX = 10;

export interface KpiFitBox {
  /** Bề rộng dành cho số trong ô (px, đã trừ lề trong). */
  avail: number;
  /** Bề rộng của số ứng với cỡ chữ 1px (px / px). */
  perPx: number;
}

/**
 * Cỡ chữ chung cho 1 nhóm ô số khi giữ số cột: lớn nhất mà số dài nhất vẫn vừa ô (làm tròn xuống 0,5px, trừ 1px sai số điểm ảnh),
 * không dưới `minPx`. Trả null khi chưa đo được (ô ẩn, chưa có số). Cỡ trả về chỉ là TRẦN: CSS lấy min(cỡ này, cỡ thiết kế) nên số ngắn
 * vẫn giữ đúng cỡ thiết kế.
 */
export function pickKpiFontPx(boxes: readonly KpiFitBox[], minPx = KPI_HARD_MIN_PX): number | null {
  let size = Infinity;
  for (const { avail, perPx } of boxes) {
    if (!(avail > 0) || !(perPx > 0)) continue;
    size = Math.min(size, floorHalf((avail - 1) / perPx));
  }
  if (!Number.isFinite(size)) return null;
  return Math.max(minPx, size);
}

/** Cỡ chữ CSS của ô số giữ số cột: cỡ thiết kế, hạ xuống `--kpi-fs` (hook đo) khi số không vừa. */
export function kpiFitFontSize(design: string): string {
  return `min(var(--kpi-fs, ${design}), ${design})`;
}

// ---------- Dòng phụ: giữ cụm "số + đơn vị" liền nhau ----------

export interface KeepSegment {
  text: string;
  /** true = cụm số (+ đơn vị) — hiện trong 1 khối không xuống dòng. */
  keep: boolean;
}

/**
 * Cụm số: (VND ) ± chữ số có dấu ngăn nghìn / thập phân, rồi đơn vị đi liền: " ₫", " đ", "%", "/tháng", "₫/tháng"…
 * "đ" chỉ tính là đơn vị khi không có chữ đi liền sau (tránh "12 đơn").
 */
const KEEP_RE = /(?:VND[ \u00a0])?[-−+]?\d(?:[\d.,\u00a0\u202f]*\d)?(?:[ \u00a0\u202f]?(?:₫|đ(?!\p{L}))(?:\/\p{L}+)?|%|\/\p{L}+)?/gu;

/** Tách câu thành đoạn thường và cụm "số + đơn vị" (không bẻ). Câu không có số → 1 đoạn thường. */
export function splitKeepTogether(text: string): KeepSegment[] {
  const out: KeepSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(KEEP_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ text: text.slice(last, start), keep: false });
    out.push({ text: m[0], keep: true });
    last = start + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), keep: false });
  return out;
}
