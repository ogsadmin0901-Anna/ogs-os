// Bộ chọn kỳ CHUNG của CEO Command Center (OGS-337) — luật THUẦN (không DB, không giờ hệ thống: "hôm nay" do người gọi truyền vào).
// Kỳ: Năm · Quý · Tháng · YTD (01/01 năm đã chọn → hôm nay); năm 2026 / 2027. Kỳ nằm trên URL (?ky=) và cookie (giữ kỳ khi đổi tab,
// kể cả khi đi qua link nội bộ của tab không mang ?ky=). Test: ceo-period-model.test.ts.
//
// Dạng ?ky=: "2026" (Năm) · "2026-q2" (Quý) · "2026-03" (Tháng) · "2026-ytd" (YTD). Giá trị lạ → bỏ qua (lấy cookie / mặc định).

export const CEO_PERIOD_YEARS = [2026, 2027] as const;
export type CeoPeriodYear = (typeof CEO_PERIOD_YEARS)[number];

export const CEO_PERIOD_MODES = ["year", "quarter", "month", "ytd"] as const;
export type CeoPeriodMode = (typeof CEO_PERIOD_MODES)[number];

/** Tham số URL của kỳ chung. Khác `month` / `year` của tab Dòng tiền & Công nợ (ô Tháng riêng) để không đụng nhau. */
export const CEO_PERIOD_PARAM = "ky";
/** Cookie nhớ kỳ đang chọn (chỉ trong /ceo). */
export const CEO_PERIOD_COOKIE = "ogs_ceo_ky";
/** Giữ kỳ 180 ngày. */
export const CEO_PERIOD_COOKIE_MAX_AGE = 180 * 24 * 60 * 60;

export interface CeoPeriod {
  mode: CeoPeriodMode;
  year: CeoPeriodYear;
  /** 1–4 (chỉ dùng khi mode = quarter). */
  quarter: number;
  /** 1–12 (chỉ dùng khi mode = month). */
  month: number;
  /** "Hôm nay" (YYYY-MM-DD, giờ VN) — mốc cuối của YTD. */
  asOf: string;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const first = (v: string | string[] | undefined | null) => (Array.isArray(v) ? v[0] : (v ?? undefined));

/** Năm kẹp vào 2026–2027. */
export function clampCeoYear(year: number): CeoPeriodYear {
  const min = CEO_PERIOD_YEARS[0];
  const max = CEO_PERIOD_YEARS[CEO_PERIOD_YEARS.length - 1];
  return year <= min ? min : year >= max ? max : (year as CeoPeriodYear);
}

/** Quý / tháng gợi ý khi đổi sang năm `year`: năm của hôm nay → quý / tháng hiện tại; năm khác → quý 1 / tháng 1. */
function defaultsFor(year: number, today: string): { quarter: number; month: number } {
  const sameYear = Number(today.slice(0, 4)) === year;
  const month = sameYear ? Number(today.slice(5, 7)) : 1;
  return { quarter: Math.ceil(month / 3), month };
}

/** Mặc định: Năm của hôm nay (kẹp 2026–2027). */
export function defaultCeoPeriod(today: string): CeoPeriod {
  const year = clampCeoYear(Number(today.slice(0, 4)));
  return { mode: "year", year, ...defaultsFor(year, today), asOf: today };
}

const PARAM_RE = /^(\d{4})(?:-(q[1-4]|0[1-9]|1[0-2]|ytd))?$/i;

/** Đọc 1 giá trị ?ky= / cookie; không hợp lệ (dạng lạ, năm ngoài 2026–2027) → null. */
export function parseCeoPeriodValue(raw: string | string[] | undefined | null, today: string): CeoPeriod | null {
  const v = first(raw)?.trim();
  if (!v) return null;
  const m = PARAM_RE.exec(v);
  if (!m) return null;
  const year = Number(m[1]);
  if (!(CEO_PERIOD_YEARS as readonly number[]).includes(year)) return null;
  const y = year as CeoPeriodYear;
  const base = { year: y, ...defaultsFor(y, today), asOf: today };
  const sub = m[2]?.toLowerCase();
  if (!sub) return { ...base, mode: "year" };
  if (sub === "ytd") return { ...base, mode: "ytd" };
  if (sub.startsWith("q")) {
    const quarter = Number(sub.slice(1));
    return { ...base, mode: "quarter", quarter, month: (quarter - 1) * 3 + 1 };
  }
  const month = Number(sub);
  return { ...base, mode: "month", month, quarter: Math.ceil(month / 3) };
}

/** Kỳ đang chọn: ?ky= hợp lệ → nó; không thì cookie hợp lệ; không thì mặc định (Năm của hôm nay). */
export function resolveCeoPeriod(
  urlValue: string | string[] | undefined | null,
  cookieValue: string | undefined | null,
  today: string,
): CeoPeriod {
  return parseCeoPeriodValue(urlValue, today) ?? parseCeoPeriodValue(cookieValue, today) ?? defaultCeoPeriod(today);
}

/** Giá trị ?ky= của kỳ. */
export function ceoPeriodParam(p: Pick<CeoPeriod, "mode" | "year" | "quarter" | "month">): string {
  if (p.mode === "quarter") return `${p.year}-q${p.quarter}`;
  if (p.mode === "month") return `${p.year}-${pad2(p.month)}`;
  if (p.mode === "ytd") return `${p.year}-ytd`;
  return String(p.year);
}

/** Đổi chế độ / năm / quý / tháng trên bộ chọn → kỳ mới (giữ phần còn lại; đổi năm → quý / tháng gợi ý theo năm mới). */
export type CeoPeriodPatch = { mode?: CeoPeriodMode; year?: number; quarter?: number; month?: number };

export function changeCeoPeriod(p: CeoPeriod, patch: CeoPeriodPatch): CeoPeriod {
  const year = patch.year !== undefined ? clampCeoYear(patch.year) : p.year;
  const next: CeoPeriod = { ...p, ...(year !== p.year ? defaultsFor(year, p.asOf) : {}), ...patch, year };
  if (patch.quarter !== undefined) next.month = (patch.quarter - 1) * 3 + 1;
  if (patch.month !== undefined) next.quarter = Math.ceil(patch.month / 3);
  return next;
}

export interface CeoPeriodRange {
  from: string;
  to: string;
  /** Các tháng "YYYY-MM" của kỳ (YTD của năm chưa tới → rỗng). */
  months: string[];
  /** Kỳ chưa bắt đầu (YTD của năm chưa tới) — không có dữ liệu. */
  empty: boolean;
}

/**
 * Khoảng ngày (gồm 2 đầu) + các tháng của kỳ. YTD = 01/01 năm đã chọn → hôm nay (năm đã qua → hết 31/12); năm chưa tới → khoảng rỗng
 * (to < from — không ngày nào lọt vào).
 */
export function ceoPeriodRange(p: CeoPeriod): CeoPeriodRange {
  let m1 = 1;
  let m2 = 12;
  let to = `${p.year}-12-31`;
  if (p.mode === "quarter") {
    m1 = (p.quarter - 1) * 3 + 1;
    m2 = m1 + 2;
    to = `${p.year}-${pad2(m2)}-${pad2(lastDay(p.year, m2))}`;
  } else if (p.mode === "month") {
    m1 = p.month;
    m2 = p.month;
    to = `${p.year}-${pad2(m2)}-${pad2(lastDay(p.year, m2))}`;
  } else if (p.mode === "ytd") {
    const from = `${p.year}-01-01`;
    if (p.asOf < from) return { from, to: `${p.year - 1}-12-31`, months: [], empty: true };
    if (p.asOf < to) {
      to = p.asOf;
      m2 = Number(p.asOf.slice(5, 7));
    }
  }
  const months: string[] = [];
  for (let m = m1; m <= m2; m++) months.push(`${p.year}-${pad2(m)}`);
  return { from: `${p.year}-${pad2(m1)}-01`, to, months, empty: false };
}
