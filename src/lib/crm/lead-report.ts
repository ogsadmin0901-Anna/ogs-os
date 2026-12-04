import { type Ymd } from "@/lib/calendar-time";
import { bucketOf, reportBuckets } from "@/lib/sales/report-buckets";
import { LEAD_PHASES, type LeadPhase } from "@/lib/crm/lead-phase";
import { OTHER_COLOR, UNASSIGNED_COLOR } from "@/lib/crm/lead-sources";

// Dashboard Khai thác khách hàng (Lead) — docs/specs/CRM-lead-dashboard.md 6.6, 6.7, 7.5. THUẦN (server + client + test).
// 1 lead = 1 deal (WorkItem loại Deal). Lead thuộc đúng 1 bucket tuần / tháng theo Ngày nhận lead; phase = phase HIỆN TẠI
// của stage. Q-lead rate = lead đã qualified ÷ tổng lead; Win rate = lead đang Won ÷ tổng lead.

export type LeadGranularity = "week" | "month";
export type LeadQuarter = "q1" | "q2" | "q3" | "q4";
export type LeadMonth = `m${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;
export type LeadPeriod = "year" | LeadQuarter | LeadMonth;

export const LEAD_QUARTERS: readonly { key: LeadQuarter; label: string }[] = [
  { key: "q1", label: "Quý 1" },
  { key: "q2", label: "Quý 2" },
  { key: "q3", label: "Quý 3" },
  { key: "q4", label: "Quý 4" },
];
export const LEAD_MONTHS: readonly { key: LeadMonth; label: string }[] = Array.from({ length: 12 }, (_, i) => ({
  key: `m${i + 1}` as LeadMonth,
  label: `Tháng ${i + 1}`,
}));
export const LEAD_PERIOD_KEYS: readonly LeadPeriod[] = ["year", ...LEAD_QUARTERS.map((q) => q.key), ...LEAD_MONTHS.map((m) => m.key)];

export function isLeadPeriod(value: unknown): value is LeadPeriod {
  return typeof value === "string" && (LEAD_PERIOD_KEYS as readonly string[]).includes(value);
}

export const TOP_N = 5;
export const OTHER_KEY = "__other";
export const NONE_KEY = "__none";

export interface LeadReportFilters {
  year: number;
  period: LeadPeriod;
  granularity: LeadGranularity;
  /** Product line của deal (WorkItem.productId); NONE_KEY = deal chưa chọn sản phẩm. */
  productIds: string[];
  sourceIds: string[];
  /** Người khai thác = người mang lead về. */
  leadByIds: string[];
}

type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string => ((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 2000);
const list = (v: string | string[] | undefined): string[] =>
  [...new Set(first(v).split(",").map((x) => x.trim()).filter((x) => x.length > 0 && x.length <= 120))].slice(0, 100);

/** Ngày đầu / cuối của kỳ. Kỳ đang diễn ra cắt tới hôm nay; kỳ chưa tới → null. */
export function leadRange(year: number, period: LeadPeriod, today: Ymd): { from: Ymd; to: Ymd } | null {
  let fromMonth = 1;
  let toMonth = 12;
  if (period.startsWith("q")) {
    const q = Number(period.slice(1));
    fromMonth = (q - 1) * 3 + 1;
    toMonth = q * 3;
  } else if (period.startsWith("m")) {
    fromMonth = toMonth = Number(period.slice(1));
  }
  const from: Ymd = `${year}-${String(fromMonth).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, toMonth, 0)).getUTCDate();
  const end: Ymd = `${year}-${String(toMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  if (from > today) return null;
  return { from, to: end < today ? end : today };
}

/** Bộ lọc trên URL (khoá ly, lp, lg, lprod, lsrc, lby). Mặc định: năm nay · cả năm · theo tháng. */
export function parseLeadReportFilters(raw: RawParams, today: Ymd): LeadReportFilters {
  const thisYear = Number(today.slice(0, 4));
  const y = Number(first(raw.ly));
  const year = Number.isInteger(y) && y >= 2000 && y <= thisYear ? y : thisYear;
  const p = first(raw.lp);
  const validPeriod = isLeadPeriod(p) && leadRange(year, p, today) !== null;
  return {
    year,
    period: validPeriod ? (p as LeadPeriod) : "year",
    granularity: first(raw.lg) === "week" ? "week" : "month",
    productIds: list(raw.lprod),
    sourceIds: list(raw.lsrc),
    leadByIds: list(raw.lby),
  };
}

/** 1 deal đã lọc theo kỳ / bộ lọc (server đọc từ DB). */
export interface LeadDealRow {
  leadDate: Ymd;
  phase: LeadPhase;
  stageId: string | null;
  profit: number | null;
  sourceId: string | null;
  leadById: string | null;
  /** Product line của deal; null = chưa chọn. */
  productId: string | null;
  qualified: boolean;
  /** Đang Won (wonAt có và chưa Lost). */
  won: boolean;
}

export interface LeadEntity {
  id: string;
  name: string;
  color: string;
}

export interface LeadSeries {
  key: string;
  label: string;
  color: string;
}

export interface LeadTopBlock {
  /** Thứ tự chồng từ dưới lên: top theo GP → "Khác" → "Chưa gán". */
  series: LeadSeries[];
  /** GP (không gồm Lost) theo bucket × series. */
  points: { bucket: Ymd; values: Record<string, number> }[];
  /** Xếp hạng cả kỳ (mọi thực thể, không gộp), sắp giảm theo GP. */
  ranking: {
    key: string;
    label: string;
    color: string;
    leads: number;
    /** GP chưa chốt (Lead + Qualified) + GP đã chốt (Won) — không gồm Lost; dùng để xếp hạng. */
    gp: number;
    /** GP chưa chốt = Σ GP lead phase Lead / Qualified. */
    gpOpen: number;
    /** GP đã chốt = Σ GP lead Won. */
    gpWon: number;
    winRate: number | null;
  }[];
}

export interface LeadBucket {
  bucket: Ymd;
  label: string;
  /** Ngày cuối bucket (cắt theo kỳ). */
  end: Ymd;
  counts: Record<LeadPhase, number>;
  gp: Record<LeadPhase, number>;
  /** Số lead theo stage hiện tại (tooltip). */
  stages: Record<string, number>;
  qLeadRate: number | null;
  winRate: number | null;
}

export interface LeadSummary {
  leads: number;
  qualified: number;
  won: number;
  lost: number;
  qLeadRate: number | null;
  winRate: number | null;
  /** Tỷ lệ phụ: Won ÷ (Won + Lost). */
  winRateClosed: number | null;
  /** Σ GP mọi lead (mọi phase) — dùng cho CSV / đối chiếu. */
  grossProfit: number;
  /** Σ GP lead CHƯA CHỐT (phase Lead + Qualified) — ô "Gross Profit" của dashboard. */
  gpOpen: number;
  /** Số lead chưa chốt. */
  open: number;
  gpWon: number;
  /** Lead chưa nhập Gross Profit / chưa chọn sản phẩm. */
  missingGp: number;
  missingProduct: number;
}

export interface LeadReport {
  from: Ymd;
  to: Ymd;
  granularity: LeadGranularity;
  summary: LeadSummary;
  buckets: LeadBucket[];
  stages: { id: string; name: string; phase: LeadPhase }[];
  sources: LeadTopBlock;
  people: LeadTopBlock;
  warnings: { noWonStage: boolean; noLostStage: boolean };
}

const zeroPhases = (): Record<LeadPhase, number> => ({ LEAD: 0, QUALIFIED: 0, WON: 0, LOST: 0 });
const rate = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);
const addDay = (ymd: Ymd, n: number): Ymd => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function topBlock(
  rows: LeadDealRow[],
  buckets: { bucket: Ymd }[],
  bucketKey: (r: LeadDealRow) => Ymd,
  keyOf: (r: LeadDealRow) => string | null,
  entities: Map<string, LeadEntity>,
): LeadTopBlock {
  const totals = new Map<string, { leads: number; gp: number; gpOpen: number; gpWon: number; won: number }>();
  for (const r of rows) {
    const k = keyOf(r) ?? NONE_KEY;
    const t = totals.get(k) ?? { leads: 0, gp: 0, gpOpen: 0, gpWon: 0, won: 0 };
    t.leads++;
    if (r.phase !== "LOST") t.gp += r.profit ?? 0;
    if (r.phase === "LEAD" || r.phase === "QUALIFIED") t.gpOpen += r.profit ?? 0;
    if (r.won) { t.won++; t.gpWon += r.profit ?? 0; }
    totals.set(k, t);
  }
  const describe = (key: string): LeadSeries => {
    if (key === NONE_KEY) return { key, label: "Chưa gán", color: UNASSIGNED_COLOR };
    if (key === OTHER_KEY) return { key, label: "Khác", color: OTHER_COLOR };
    const e = entities.get(key);
    return { key, label: e?.name ?? "(đã xoá)", color: e?.color ?? OTHER_COLOR };
  };
  const ranked = [...totals.entries()]
    .sort((a, b) => b[1].gp - a[1].gp || b[1].leads - a[1].leads)
    .map(([key, t]) => ({ ...describe(key), leads: t.leads, gp: t.gp, gpOpen: t.gpOpen, gpWon: t.gpWon, winRate: rate(t.won, t.leads) }));
  const top = ranked.filter((r) => r.key !== NONE_KEY).slice(0, TOP_N).map((r) => r.key);
  const topSet = new Set(top);
  const seriesKey = (r: LeadDealRow) => {
    const k = keyOf(r);
    if (!k) return NONE_KEY;
    return topSet.has(k) ? k : OTHER_KEY;
  };
  const points = buckets.map((b) => ({ bucket: b.bucket, values: {} as Record<string, number> }));
  const byBucket = new Map(points.map((p) => [p.bucket, p]));
  const used = new Set<string>();
  for (const r of rows) {
    if (r.phase === "LOST") continue;
    const p = byBucket.get(bucketKey(r));
    if (!p) continue;
    const k = seriesKey(r);
    p.values[k] = (p.values[k] ?? 0) + (r.profit ?? 0);
    used.add(k);
  }
  const order = [...top, OTHER_KEY, NONE_KEY].filter((k) => used.has(k) || topSet.has(k));
  return { series: order.map(describe), points, ranking: ranked };
}

/** Gom dữ liệu dashboard từ các deal đã lọc. */
export function assembleLeadReport(input: {
  rows: LeadDealRow[];
  from: Ymd;
  to: Ymd;
  granularity: LeadGranularity;
  stages: { id: string; name: string; phase: LeadPhase }[];
  sources: Map<string, LeadEntity>;
  people: Map<string, LeadEntity>;
}): LeadReport {
  const { rows, from, to, granularity, stages } = input;
  const raw = reportBuckets(from, to, granularity);
  const bucketKey = (r: LeadDealRow) => bucketOf(r.leadDate, from, granularity);
  const buckets: LeadBucket[] = raw.map((b, i) => ({
    bucket: b.bucket,
    label: b.label,
    end: i + 1 < raw.length ? addDay(raw[i + 1].bucket, -1) : to,
    counts: zeroPhases(),
    gp: zeroPhases(),
    stages: {},
    qLeadRate: null,
    winRate: null,
  }));
  const byBucket = new Map(buckets.map((b) => [b.bucket, b]));
  const qualifiedIn = new Map<Ymd, number>();
  const wonIn = new Map<Ymd, number>();
  const summary: LeadSummary = {
    leads: 0, qualified: 0, won: 0, lost: 0, qLeadRate: null, winRate: null, winRateClosed: null,
    grossProfit: 0, gpOpen: 0, open: 0, gpWon: 0, missingGp: 0, missingProduct: 0,
  };
  for (const r of rows) {
    const key = bucketKey(r);
    const b = byBucket.get(key);
    if (!b) continue;
    b.counts[r.phase]++;
    b.gp[r.phase] += r.profit ?? 0;
    const sk = r.stageId ?? NONE_KEY;
    b.stages[sk] = (b.stages[sk] ?? 0) + 1;
    summary.leads++;
    if (r.qualified) { summary.qualified++; qualifiedIn.set(key, (qualifiedIn.get(key) ?? 0) + 1); }
    if (r.won) { summary.won++; summary.gpWon += r.profit ?? 0; wonIn.set(key, (wonIn.get(key) ?? 0) + 1); }
    if (r.phase === "LOST") summary.lost++;
    summary.grossProfit += r.profit ?? 0;
    if (r.phase === "LEAD" || r.phase === "QUALIFIED") { summary.open++; summary.gpOpen += r.profit ?? 0; }
    if (r.profit == null) summary.missingGp++;
    if (!r.productId) summary.missingProduct++;
  }
  for (const b of buckets) {
    const total = LEAD_PHASES.reduce((s, p) => s + b.counts[p], 0);
    b.qLeadRate = rate(qualifiedIn.get(b.bucket) ?? 0, total);
    b.winRate = rate(wonIn.get(b.bucket) ?? 0, total);
  }
  summary.qLeadRate = rate(summary.qualified, summary.leads);
  summary.winRate = rate(summary.won, summary.leads);
  summary.winRateClosed = rate(summary.won, summary.won + summary.lost);
  return {
    from,
    to,
    granularity,
    summary,
    buckets,
    stages,
    sources: topBlock(rows, buckets, bucketKey, (r) => r.sourceId, input.sources),
    people: topBlock(rows, buckets, bucketKey, (r) => r.leadById, input.people),
    warnings: { noWonStage: !stages.some((s) => s.phase === "WON"), noLostStage: !stages.some((s) => s.phase === "LOST") },
  };
}
