import { z } from "zod";
import { AGING_BUCKETS, buildAging, type AgingBucket } from "@/lib/finance/finance-formulas";

// CEO Radar (OGS-303 — US1 của đợt 2, Anna duyệt v2 ngày 27/12/2026) — luật THUẦN (không DB, không giờ hệ thống: "hôm nay" do người gọi
// truyền vào). Test: radar-model.test.ts. Đọc DB + kiểm quyền ở radar-server.ts.
//
// Nguồn số (spec v3 mục 3 / 10):
//  - "Khoản thu" (RadarCashItem) do máy chủ dựng từ Tài chính, chỉ hoá đơn loại Dịch vụ (REVENUE) và Đặt cọc (DEPOSIT):
//      Đã thu  = chặng về OGS (receivedLegWhere — đích OGS + giao dịch NH chiều Vào), theo ngày chặng.
//      Dự thu  = phần còn phải thu (gồm VAT) của hoá đơn đã xuất: Dịch vụ = AR (receivableInvoiceWhere), Cọc = điều kiện như AR nhưng
//                loại Đặt cọc — hiện dòng "Cọc" riêng (Anna Q5-B). Đặt vào tháng của hạn thanh toán; quá hạn hoặc chưa có hạn → tháng hiện
//                tại (tiền dự kiến về ngay). Khoản "Chưa có hạn" vẫn cộng vào Dự thu, đứng cột riêng ở biểu đồ (Anna Q4-A).
//  - Tiền "gồm VAT, PIT" (spec mục 12): tiền hiện = trước VAT + VAT; PIT nằm sẵn trong tiền trước VAT, không bị trừ. Đổi cách tính → chỉ
//    sửa grossAmount().
//  - Actual Client = khách có thu Dịch vụ (đã thu + dự thu) trong kỳ, mỗi khách 1 lần; cọc / thu hộ không tính. Tier theo bình quân tháng =
//    tổng thu Dịch vụ ÷ số tháng có thu (khoản "Chưa có hạn" không tính thêm tháng) so với ngưỡng A / B trong cài đặt. Khách chỉ có cọc
//    trong kỳ = Chưa phân loại (Unclassified).
//  - 4 ô tóm tắt tính từ kịch bản Base (computeScenario): Revenue = Σ Tier (số khách × DT/khách/tháng) × số tháng có DT; chi phí nhân sự =
//    lương gross + tháng 13 phân bổ + BH công ty đóng + công đoàn / chi khác + commission; Profit = Revenue − chi phí nhân sự − Direct
//    Expense. Commission nằm trong chi phí nhân sự và chỉ trừ 1 lần. CEO không có commission.

// ---------- Kỳ ----------

export const RADAR_YEARS = [2026, 2027] as const;
export type RadarYear = (typeof RADAR_YEARS)[number];
/** Năm kế hoạch (nhãn "KẾ HOẠCH KINH DOANH 2027", target mặc định 2027). Chế độ 2026–2027 dùng kịch bản của năm này. */
export const RADAR_PLAN_YEAR: RadarYear = 2027;

export const RADAR_PERIOD_MODES = ["year", "quarter", "month", "range"] as const;
export type RadarPeriodMode = (typeof RADAR_PERIOD_MODES)[number];

export interface RadarPeriod {
  mode: RadarPeriodMode;
  year: RadarYear;
  /** 1–4 (chỉ dùng khi mode = quarter). */
  quarter: number;
  /** 1–12 (chỉ dùng khi mode = month). */
  month: number;
}

type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const intIn = (raw: string | undefined, min: number, max: number): number | null => {
  if (!raw || !/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
};

/** Năm của "hôm nay" kẹp vào 2026–2027. */
export function clampRadarYear(year: number): RadarYear {
  return year <= RADAR_YEARS[0] ? RADAR_YEARS[0] : year >= RADAR_YEARS[RADAR_YEARS.length - 1] ? RADAR_YEARS[RADAR_YEARS.length - 1] : (year as RadarYear);
}

/** Mặc định: 2026–2027 (như mockup Performance 2026 + 2027); năm / quý / tháng mặc định theo hôm nay. Tham số lạ → mặc định. */
export function parseRadarPeriod(raw: RawParams, today: string): RadarPeriod {
  const todayYear = Number(today.slice(0, 4));
  const todayMonth = Number(today.slice(5, 7));
  const modeRaw = first(raw.mode);
  const mode = (RADAR_PERIOD_MODES as readonly string[]).includes(modeRaw ?? "") ? (modeRaw as RadarPeriodMode) : "range";
  const year = clampRadarYear(intIn(first(raw.year), 2000, 2100) ?? todayYear);
  const sameYear = year === todayYear;
  const month = intIn(first(raw.month), 1, 12) ?? (sameYear ? todayMonth : 1);
  const quarter = intIn(first(raw.quarter), 1, 4) ?? Math.ceil(month / 3);
  return { mode, year, quarter, month };
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Khoảng ngày + danh sách tháng "YYYY-MM" của kỳ. */
export function periodRange(p: RadarPeriod): { from: string; to: string; months: string[] } {
  let y1 = p.year;
  let m1 = 1;
  let y2 = p.year;
  let m2 = 12;
  if (p.mode === "quarter") {
    m1 = (p.quarter - 1) * 3 + 1;
    m2 = m1 + 2;
  } else if (p.mode === "month") {
    m1 = p.month;
    m2 = p.month;
  } else if (p.mode === "range") {
    y1 = RADAR_YEARS[0];
    y2 = RADAR_YEARS[RADAR_YEARS.length - 1];
  }
  const months: string[] = [];
  for (let y = y1; y <= y2; y++) {
    for (let m = y === y1 ? m1 : 1; m <= (y === y2 ? m2 : 12); m++) months.push(`${y}-${pad2(m)}`);
  }
  return { from: `${y1}-${pad2(m1)}-01`, to: `${y2}-${pad2(m2)}-${pad2(lastDay(y2, m2))}`, months };
}

/**
 * Target Revenue của kỳ: năm = target năm; quý = target năm ÷ 4; tháng = target năm ÷ 12; 2026–2027 = cộng target các năm đã đặt
 * (mặc định chỉ có 2027 = 17 tỷ → so với 17 tỷ — Q4-A). Chưa đặt target nào → null (hiện N/A).
 */
export function periodTarget(p: RadarPeriod, targets: Readonly<Record<string, number>>): number | null {
  const of = (y: number) => (typeof targets[String(y)] === "number" ? targets[String(y)] : null);
  if (p.mode === "range") {
    const list = RADAR_YEARS.map(of).filter((v): v is number => v !== null);
    return list.length ? list.reduce((s, v) => s + v, 0) : null;
  }
  const t = of(p.year);
  if (t === null) return null;
  if (p.mode === "quarter") return Math.round(t / 4);
  if (p.mode === "month") return Math.round(t / 12);
  return t;
}

/** Năm của kịch bản dùng cho 4 ô tóm tắt / Target Client: năm đang chọn; 2026–2027 → năm kế hoạch. */
export const periodScenarioYear = (p: RadarPeriod): RadarYear => (p.mode === "range" ? RADAR_PLAN_YEAR : p.year);

// ---------- Cài đặt ----------

export const RADAR_ROLE_KEYS = ["manager1", "manager2", "managerExtra", "seniorExec", "juniorExec", "intern", "finance", "ceo"] as const;
export type RadarRoleKey = (typeof RADAR_ROLE_KEYS)[number];
/** Vai nhận quỹ commission Manager; vai còn lại (trừ CEO) nhận quỹ Staff. */
export const MANAGER_ROLE_KEYS: ReadonlySet<RadarRoleKey> = new Set<RadarRoleKey>(["manager1", "manager2", "managerExtra"]);
/** CEO không có commission (spec AC4). */
export const NO_COMMISSION_ROLE: RadarRoleKey = "ceo";

export const RADAR_TIERS = ["A", "B", "C"] as const;
export type RadarTier = (typeof RADAR_TIERS)[number];

/** Trần số tiền nhập được (100.000 tỷ) — đủ cho target năm, chặn số vô lý. */
export const RADAR_MONEY_MAX = 100_000_000_000_000;

const money = z.number().int().min(0).max(RADAR_MONEY_MAX);
const pct = z.number().min(0).max(100);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idOrNull = z.string().trim().max(30).nullable();

export const radarInsuranceSchema = z.object({
  /** % BHXH + BHYT + TNLĐ-BNN công ty đóng. */
  bhxhBhytTnld: pct,
  /** Trần lương đóng BHXH / BHYT (₫/tháng). */
  capBhxhBhyt: money,
  /** % BHTN công ty đóng. */
  bhtn: pct,
  /** Trần lương đóng BHTN (₫/tháng). */
  capBhtn: money,
  /** % công đoàn / chi khác trên lương gross. */
  unionOther: pct,
  /** Số tháng lương 13 / năm. */
  month13: z.number().min(0).max(3),
  source: z.string().trim().max(300),
  effectiveFrom: ymd,
});
export type RadarInsurance = z.infer<typeof radarInsuranceSchema>;

const roleMappingSchema = z.object(
  Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, z.object({ levelId: idOrNull, jobTitleId: idOrNull })])) as Record<
    RadarRoleKey,
    z.ZodObject<{ levelId: typeof idOrNull; jobTitleId: typeof idOrNull }>
  >,
);
export type RadarRoleMapping = Record<RadarRoleKey, { levelId: string | null; jobTitleId: string | null }>;

const tierThresholdsSchema = z
  .object({ A: money, B: money })
  .refine((t) => t.A >= t.B, { message: "Ngưỡng Tier A phải lớn hơn hoặc bằng ngưỡng Tier B" });

export const radarSettingsInputSchema = z.object({
  targets: z.record(z.string().regex(/^20\d{2}$/), money),
  profitMarginTarget: pct,
  headcountBudgetPct: pct,
  tierThresholds: tierThresholdsSchema,
  insurance: radarInsuranceSchema,
  roleMapping: roleMappingSchema,
});
export type RadarSettingsInput = z.infer<typeof radarSettingsInputSchema>;

export interface RadarSettings extends RadarSettingsInput {
  /** 0 = chưa lưu lần nào (đang dùng số mặc định). */
  version: number;
  updatedAt: string | null;
  updatedByName: string | null;
}

/** Vai chưa ghép Cấp bậc / Chức danh. */
const emptyMapping = (): RadarRoleMapping =>
  Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, { levelId: null, jobTitleId: null }])) as RadarRoleMapping;

/**
 * Tham số BH mặc định theo quy định nhà nước (HR chưa có bảng tham số — Q8): công ty đóng BHXH 17,5% (gồm TNLĐ-BNN 0,5%) + BHYT 3% =
 * 20,5%; BHTN 1%; trần BHXH / BHYT = 20 × lương cơ sở 2.340.000 ₫; trần BHTN = 20 × lương tối thiểu vùng I 5.310.000 ₫; công đoàn 2%;
 * tháng 13 = 1 tháng. CEO sửa được; FIN xác nhận trước khi phát hành.
 */
export const DEFAULT_RADAR_INSURANCE: RadarInsurance = {
  bhxhBhytTnld: 20.5,
  capBhxhBhyt: 46_800_000,
  bhtn: 1,
  capBhtn: 106_200_000,
  unionOther: 2,
  month13: 1,
  source: "Luật BHXH 2024, Luật Việc làm; NĐ 73/2024 (lương cơ sở 2.340.000 ₫); NĐ 293/2025 (lương tối thiểu vùng I 5.310.000 ₫) — FIN xác nhận", // i18n-ignore — dữ liệu
  effectiveFrom: "2026-01-01",
};

/** Cài đặt mặc định — target 2027 = 17 tỷ (spec mục 6); ngưỡng Tier là số giả, CEO tự đặt. */
export const DEFAULT_RADAR_SETTINGS: RadarSettingsInput = {
  targets: { "2027": 17_000_000_000 },
  profitMarginTarget: 30,
  headcountBudgetPct: 30,
  tierThresholds: { A: 100_000_000, B: 50_000_000 },
  insurance: DEFAULT_RADAR_INSURANCE,
  roleMapping: emptyMapping(),
};

export interface RadarSettingsRow {
  targets: unknown;
  profitMarginTarget: number;
  headcountBudgetPct: number;
  tierThresholds: unknown;
  insurance: unknown;
  roleMapping: unknown;
  version: number;
  updatedAt: Date;
}

/** Dòng DB → cài đặt; ô JSON hỏng thì lấy mặc định của riêng ô đó (không làm vỡ cả màn). Chưa có dòng → mặc định, version 0. */
export function settingsFromRow(row: RadarSettingsRow | null, updatedByName: string | null = null): RadarSettings {
  if (!row) return { ...DEFAULT_RADAR_SETTINGS, version: 0, updatedAt: null, updatedByName: null };
  const pick = <T>(schema: z.ZodType<T>, v: unknown, fallback: T): T => {
    const r = schema.safeParse(v);
    return r.success ? r.data : fallback;
  };
  const shape = radarSettingsInputSchema.shape;
  return {
    targets: pick(shape.targets, row.targets, DEFAULT_RADAR_SETTINGS.targets),
    profitMarginTarget: pick(shape.profitMarginTarget, row.profitMarginTarget, DEFAULT_RADAR_SETTINGS.profitMarginTarget),
    headcountBudgetPct: pick(shape.headcountBudgetPct, row.headcountBudgetPct, DEFAULT_RADAR_SETTINGS.headcountBudgetPct),
    tierThresholds: pick(shape.tierThresholds, row.tierThresholds, DEFAULT_RADAR_SETTINGS.tierThresholds),
    insurance: pick(shape.insurance, row.insurance, DEFAULT_RADAR_SETTINGS.insurance),
    roleMapping: pick(shape.roleMapping, row.roleMapping, DEFAULT_RADAR_SETTINGS.roleMapping) as RadarRoleMapping,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    updatedByName,
  };
}

/** Phần cài đặt CEO sửa (bỏ version / người sửa) — dùng so sánh "bấm Lưu 2 lần". */
export const settingsInputOf = (s: RadarSettingsInput): RadarSettingsInput => ({
  targets: s.targets,
  profitMarginTarget: s.profitMarginTarget,
  headcountBudgetPct: s.headcountBudgetPct,
  tierThresholds: s.tierThresholds,
  insurance: s.insurance,
  roleMapping: s.roleMapping,
});

// ---------- Kịch bản ----------

export const RADAR_SCENARIO_KINDS = ["BASE", "CONSERVATIVE", "GROWTH"] as const;
export type RadarScenarioKind = (typeof RADAR_SCENARIO_KINDS)[number];
export const COMMISSION_BASES = ["REVENUE", "PROFIT"] as const;
export type CommissionBase = (typeof COMMISSION_BASES)[number];

const tierInputSchema = z.object({ clients: z.number().int().min(0).max(1000), revenuePerClientMonth: money });
const roleInputSchema = z.object({ count: z.number().int().min(0).max(500), gross: money, commissionWeight: z.number().min(0).max(10) });

export const radarScenarioInputsSchema = z.object({
  /** Số tháng có doanh thu (1 ô chung — Anna Q6-A). */
  monthsWithRevenue: z.number().int().min(1).max(12),
  /** Direct Expense (% doanh thu). */
  directExpensePct: pct,
  tiers: z.object({ A: tierInputSchema, B: tierInputSchema, C: tierInputSchema }),
  roles: z.object(
    Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, roleInputSchema])) as Record<RadarRoleKey, typeof roleInputSchema>,
  ),
  commission: z.object({ base: z.enum(COMMISSION_BASES), pct, managerPoolPct: pct }),
});
export type RadarScenarioInputs = z.infer<typeof radarScenarioInputsSchema>;

/** Kịch bản Base mặc định — SỐ GIẢ để chạy thử (spec AC7: không có số tiền / lương thật trong code). CEO sửa ở US3. */
export const DEFAULT_SCENARIO_INPUTS: RadarScenarioInputs = {
  monthsWithRevenue: 12,
  directExpensePct: 25,
  tiers: {
    A: { clients: 3, revenuePerClientMonth: 150_000_000 },
    B: { clients: 5, revenuePerClientMonth: 80_000_000 },
    C: { clients: 7, revenuePerClientMonth: 30_000_000 },
  },
  roles: {
    manager1: { count: 1, gross: 40_000_000, commissionWeight: 2 },
    manager2: { count: 1, gross: 30_000_000, commissionWeight: 1.5 },
    managerExtra: { count: 0, gross: 25_000_000, commissionWeight: 1 },
    seniorExec: { count: 2, gross: 20_000_000, commissionWeight: 1 },
    juniorExec: { count: 3, gross: 12_000_000, commissionWeight: 0.6 },
    intern: { count: 2, gross: 5_000_000, commissionWeight: 0.2 },
    finance: { count: 1, gross: 18_000_000, commissionWeight: 0.5 },
    ceo: { count: 1, gross: 50_000_000, commissionWeight: 0 },
  },
  commission: { base: "REVENUE", pct: 2, managerPoolPct: 40 },
};

export const radarScenarioSaveSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  kind: z.enum(RADAR_SCENARIO_KINDS),
  inputs: radarScenarioInputsSchema,
  /** Phiên bản lúc mở màn (0 = chưa có dòng). */
  version: z.number().int().min(0),
  clientRequestId: z.string().trim().min(8).max(64),
});
export type RadarScenarioSave = z.infer<typeof radarScenarioSaveSchema>;

export const radarSettingsSaveSchema = radarSettingsInputSchema.extend({ version: z.number().int().min(0) });
export type RadarSettingsSave = z.infer<typeof radarSettingsSaveSchema>;

/** inputs JSON trong DB → kịch bản; hỏng thì số mặc định. */
export function scenarioInputsOf(raw: unknown): RadarScenarioInputs {
  const r = radarScenarioInputsSchema.safeParse(raw);
  return r.success ? r.data : DEFAULT_SCENARIO_INPUTS;
}

// ---------- Lưu: phiên bản + bấm 2 lần ----------

/** JSON ổn định (khoá xếp thứ tự) để so 2 giá trị. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export type SaveDecision = "apply" | "same" | "conflict";

/**
 * Lưu được không: đúng phiên bản đang có → ghi; lệch phiên bản mà nội dung gửi lên trùng nội dung đang có (bấm Lưu 2 lần, lần 1 đã ghi)
 * → coi như xong, không ghi thêm; lệch phiên bản và khác nội dung → "Đã có người sửa, tải lại".
 */
export function decideSave(input: { currentVersion: number; sentVersion: number; current: unknown; sent: unknown }): SaveDecision {
  if (input.currentVersion === input.sentVersion) return "apply";
  return stableJson(input.current) === stableJson(input.sent) ? "same" : "conflict";
}

// ---------- Quyền ----------

/** Xem / gọi API / sửa CEO Radar: phải là CEO V6.3 (isSystemCeoUser — Admin, bot không qua) VÀ có khoá ceo.radar (chỉ gán). */
export function radarAccessAllowed(who: { systemCeo: boolean; hasRadarKey: boolean }): boolean {
  return who.systemCeo && who.hasRadarKey;
}

// ---------- Tiền ----------

/** Tiền hiện "gồm VAT, PIT" = trước VAT + VAT (PIT nằm sẵn trong tiền trước VAT, không trừ — spec mục 12). */
export function grossAmount(amountExVat: number, vatRatePercent: number): number {
  return Math.round((amountExVat * (100 + vatRatePercent)) / 100);
}

/** % (0–100+) hoặc null khi mẫu số 0 / không có (hiện N/A — spec mục 9: Revenue = 0 thì % N/A). */
export function ratioPct(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || !Number.isFinite(whole) || whole === 0) return null;
  return (part / whole) * 100;
}

// ---------- Khoản thu ----------

export type RadarCashKind = "SERVICE" | "DEPOSIT";
export type RadarCashStatus = "RECEIVED" | "EXPECTED";

export interface RadarCashItem {
  customerId: string | null;
  customerName: string | null;
  kind: RadarCashKind;
  status: RadarCashStatus;
  /** ₫ gồm VAT. */
  amount: number;
  /** Ngày đặt vào kỳ: ngày chặng (đã thu) hoặc ngày dự kiến về (dự thu — placeExpectedDate). */
  date: string;
  /** Hạn thanh toán của hoá đơn (dự thu) — null = Chưa có hạn. */
  dueDate: string | null;
}

/** Dự thu về lúc nào: hạn thanh toán; quá hạn hoặc chưa có hạn → hôm nay (dự kiến về ngay). */
export function placeExpectedDate(dueDate: string | null, today: string): string {
  return !dueDate || dueDate < today ? today : dueDate;
}

/** Phần còn phải thu của 1 hoá đơn (gồm VAT): tổng gồm VAT − đã về OGS, không âm. */
export function outstandingOf(amountExVat: number, vatRate: number, received: number): number {
  return Math.max(grossAmount(amountExVat, vatRate) - received, 0);
}

const inRange = (d: string, from: string, to: string) => d >= from && d <= to;
const isNoDue = (i: RadarCashItem) => i.status === "EXPECTED" && i.dueDate === null;
const sum = (list: readonly RadarCashItem[]) => list.reduce((s, i) => s + i.amount, 0);
const dayDate = (ymdText: string) => new Date(`${ymdText}T00:00:00.000Z`);

export type RadarAgingKey = AgingBucket | "NO_DUE";
export const RADAR_AGING_KEYS: readonly RadarAgingKey[] = [...AGING_BUCKETS, "NO_DUE"];

export interface RadarPerformance {
  target: number | null;
  received: number;
  expectedService: number;
  expectedDeposit: number;
  total: number;
  totalPct: number | null;
  receivedPct: number | null;
  expectedPct: number | null;
  /** Còn thiếu so với target (không âm); null khi chưa có target. */
  shortfall: number | null;
  /** Dự thu (gồm cọc) theo tuổi nợ: 4 khoảng của buildAging + "Chưa có hạn" tách riêng. */
  aging: { key: RadarAgingKey; total: number; count: number }[];
  /** Tổng thu cả năm 2026 / 2027 (không đổi theo kỳ đang chọn). */
  years: { year: RadarYear; received: number; expected: number; total: number }[];
}

export function buildPerformance(
  items: readonly RadarCashItem[],
  period: RadarPeriod,
  targets: Readonly<Record<string, number>>,
  today: string,
): RadarPerformance {
  const { from, to } = periodRange(period);
  const list = items.filter((i) => inRange(i.date, from, to));
  const received = sum(list.filter((i) => i.status === "RECEIVED"));
  const expectedService = sum(list.filter((i) => i.status === "EXPECTED" && i.kind === "SERVICE"));
  const expectedDeposit = sum(list.filter((i) => i.status === "EXPECTED" && i.kind === "DEPOSIT"));
  const total = received + expectedService + expectedDeposit;
  const target = periodTarget(period, targets);
  const expected = list.filter((i) => i.status === "EXPECTED");
  const dated = expected.filter((i) => i.dueDate !== null);
  const aging = buildAging(
    dated.map((i, n) => ({ id: String(n), code: String(n), label: null, dueDate: dayDate(i.dueDate!), outstanding: i.amount })),
    dayDate(today),
  );
  const noDue = expected.filter((i) => i.dueDate === null);
  const years = RADAR_YEARS.map((year) => {
    const r = periodRange({ mode: "year", year, quarter: 1, month: 1 });
    const inYear = items.filter((i) => inRange(i.date, r.from, r.to));
    const rec = sum(inYear.filter((i) => i.status === "RECEIVED"));
    const exp = sum(inYear.filter((i) => i.status === "EXPECTED"));
    return { year, received: rec, expected: exp, total: rec + exp };
  });
  return {
    target,
    received,
    expectedService,
    expectedDeposit,
    total,
    totalPct: ratioPct(total, target),
    receivedPct: ratioPct(received, target),
    expectedPct: ratioPct(expectedService + expectedDeposit, target),
    shortfall: target === null ? null : Math.max(target - total, 0),
    aging: [
      ...aging.buckets.map((b) => ({ key: b.key as RadarAgingKey, total: b.total, count: b.count })),
      { key: "NO_DUE" as const, total: sum(noDue), count: noDue.length },
    ],
    years,
  };
}

// ---------- Khách / Tier ----------

export interface RadarTierThresholds {
  A: number;
  B: number;
}

/** Tier theo bình quân tháng: ≥ ngưỡng A → A; ≥ ngưỡng B → B; còn lại C. */
export function tierOf(avgMonthly: number, t: RadarTierThresholds): RadarTier {
  if (avgMonthly >= t.A) return "A";
  if (avgMonthly >= t.B) return "B";
  return "C";
}

export interface RadarClientRow {
  id: string;
  name: string;
  tier: RadarTier;
  /** Tổng thu Dịch vụ trong kỳ (gồm VAT). */
  total: number;
  /** Số tháng có thu (khoản "Chưa có hạn" không tính thêm tháng). */
  months: number;
  avgMonthly: number;
}

export interface RadarClientStats {
  rows: RadarClientRow[];
  tiers: Record<RadarTier, number>;
  /** Actual Client = khách có thu Dịch vụ trong kỳ (mỗi khách 1 lần). */
  actual: number;
  /** Khách có trong dòng tiền kỳ nhưng không có thu Dịch vụ (chỉ có cọc). */
  unclassified: number;
  /** Số khách trong dòng tiền kỳ (Dịch vụ hoặc cọc). */
  cashflowClients: number;
}

export function buildClientStats(items: readonly RadarCashItem[], period: RadarPeriod, thresholds: RadarTierThresholds): RadarClientStats {
  const { from, to } = periodRange(period);
  const list = items.filter((i) => i.customerId && inRange(i.date, from, to));
  const service = new Map<string, { name: string; total: number; months: Set<string> }>();
  const anyKind = new Set<string>();
  for (const i of list) {
    const id = i.customerId!;
    anyKind.add(id);
    if (i.kind !== "SERVICE") continue;
    const row = service.get(id) ?? { name: i.customerName ?? "", total: 0, months: new Set<string>() };
    row.total += i.amount;
    if (!isNoDue(i)) row.months.add(i.date.slice(0, 7));
    service.set(id, row);
  }
  const rows: RadarClientRow[] = [...service.entries()]
    .filter(([, r]) => r.total > 0)
    .map(([id, r]) => {
      const months = r.months.size;
      const avgMonthly = Math.round(r.total / Math.max(months, 1));
      return { id, name: r.name, tier: tierOf(avgMonthly, thresholds), total: r.total, months, avgMonthly };
    })
    .sort((a, b) => b.avgMonthly - a.avgMonthly || a.name.localeCompare(b.name, "vi"));
  const tiers: Record<RadarTier, number> = { A: 0, B: 0, C: 0 };
  for (const r of rows) tiers[r.tier]++;
  const classified = new Set(rows.map((r) => r.id));
  return {
    rows,
    tiers,
    actual: rows.length,
    unclassified: [...anyKind].filter((id) => !classified.has(id)).length,
    cashflowClients: anyKind.size,
  };
}

export interface RadarMonthPoint {
  /** "YYYY-MM". */
  month: string;
  received: number;
  expected: number;
  /** Số khách có thu Dịch vụ trong tháng. */
  clients: number;
}

export interface RadarMonthly {
  points: RadarMonthPoint[];
  /** Dự thu "Chưa có hạn" trong kỳ — cột riêng, không vào tháng nào. */
  noDueExpected: number;
}

export function buildMonthly(items: readonly RadarCashItem[], period: RadarPeriod): RadarMonthly {
  const { from, to, months } = periodRange(period);
  const list = items.filter((i) => inRange(i.date, from, to));
  const points = months.map((month) => {
    const inMonth = list.filter((i) => i.date.startsWith(month) && !isNoDue(i));
    const clients = new Set(inMonth.filter((i) => i.kind === "SERVICE" && i.customerId).map((i) => i.customerId));
    return {
      month,
      received: sum(inMonth.filter((i) => i.status === "RECEIVED")),
      expected: sum(inMonth.filter((i) => i.status === "EXPECTED")),
      clients: clients.size,
    };
  });
  return { points, noDueExpected: sum(list.filter(isNoDue)) };
}

// ---------- Kịch bản → 4 ô tóm tắt ----------

export interface RadarRoleResult {
  key: RadarRoleKey;
  count: number;
  gross: number;
  /** Commission / người / tháng. */
  commissionPerPerson: number;
  /** Chi phí cả dòng / tháng (gross + tháng 13 + BH + công đoàn + commission) × số người. */
  costMonthly: number;
}

export interface RadarScenarioResult {
  revenueMonthly: number;
  revenueYear: number;
  /** Doanh thu ước tính / tháng = Revenue năm ÷ 12. */
  avgRevenueMonth: number;
  target: number | null;
  targetPct: number | null;
  headcount: number;
  grossMonthly: number;
  month13Monthly: number;
  insuranceMonthly: number;
  unionOtherMonthly: number;
  commissionYear: number;
  managerPoolYear: number;
  staffPoolYear: number;
  headcountCostYear: number;
  headcountPct: number | null;
  directExpenseYear: number;
  profit: number;
  marginPct: number | null;
  targetClients: Record<RadarTier, number>;
  targetClientTotal: number;
  roles: RadarRoleResult[];
}

/** BH công ty đóng / người / tháng = min(gross, trần BHXH-BHYT) × % + min(gross, trần BHTN) × %. */
export function insuranceOf(gross: number, ins: RadarInsurance): number {
  return (Math.min(gross, ins.capBhxhBhyt) * ins.bhxhBhytTnld) / 100 + (Math.min(gross, ins.capBhtn) * ins.bhtn) / 100;
}

/**
 * Công thức kịch bản (mục C spec v2 — 01 Revenue, 02 Headcount, 03 Commission, 04 P&L):
 *  Revenue năm = Σ Tier (số khách × DT/khách/tháng) × số tháng có DT.
 *  Chi phí cố định / người / tháng = gross + gross × tháng 13 ÷ 12 + BH công ty + gross × % công đoàn / chi khác.
 *  Quỹ commission năm = cơ sở × % commission; cơ sở = Revenue, hoặc Lợi nhuận trước commission (Revenue − chi phí cố định − Direct
 *  Expense, không âm). Quỹ Manager = quỹ × % quỹ Manager, chia theo số người × trọng số của các vai Manager; quỹ Staff = phần còn lại,
 *  chia cho các vai còn lại (trừ CEO). Nhóm không có trọng số nào → quỹ nhóm đó không chi.
 *  Chi phí nhân sự năm = chi phí cố định × 12 + commission đã chia. Profit = Revenue − chi phí nhân sự − Direct Expense (commission trừ
 *  1 lần, nằm trong chi phí nhân sự).
 */
export function computeScenario(inputs: RadarScenarioInputs, ins: RadarInsurance, target: number | null): RadarScenarioResult {
  const revenueMonthly = RADAR_TIERS.reduce((s, t) => s + inputs.tiers[t].clients * inputs.tiers[t].revenuePerClientMonth, 0);
  const revenueYear = revenueMonthly * inputs.monthsWithRevenue;
  const fixedPerPerson = (gross: number) => gross + (gross * ins.month13) / 12 + insuranceOf(gross, ins) + (gross * ins.unionOther) / 100;

  let grossMonthly = 0;
  let month13Monthly = 0;
  let insuranceMonthly = 0;
  let unionOtherMonthly = 0;
  let headcount = 0;
  for (const k of RADAR_ROLE_KEYS) {
    const r = inputs.roles[k];
    headcount += r.count;
    grossMonthly += r.count * r.gross;
    month13Monthly += (r.count * r.gross * ins.month13) / 12;
    insuranceMonthly += r.count * insuranceOf(r.gross, ins);
    unionOtherMonthly += (r.count * r.gross * ins.unionOther) / 100;
  }
  const fixedYear = (grossMonthly + month13Monthly + insuranceMonthly + unionOtherMonthly) * 12;
  const directExpenseYear = (revenueYear * inputs.directExpensePct) / 100;
  const base = inputs.commission.base === "REVENUE" ? revenueYear : Math.max(revenueYear - fixedYear - directExpenseYear, 0);
  const pool = (base * inputs.commission.pct) / 100;
  const managerPoolYear = (pool * inputs.commission.managerPoolPct) / 100;
  const staffPoolYear = pool - managerPoolYear;

  const weightOf = (k: RadarRoleKey) => (k === NO_COMMISSION_ROLE ? 0 : inputs.roles[k].commissionWeight);
  const groupWeight = (manager: boolean) =>
    RADAR_ROLE_KEYS.filter((k) => MANAGER_ROLE_KEYS.has(k) === manager).reduce((s, k) => s + inputs.roles[k].count * weightOf(k), 0);
  const mgrWeight = groupWeight(true);
  const staffWeight = groupWeight(false);

  let commissionYear = 0;
  const roles: RadarRoleResult[] = RADAR_ROLE_KEYS.map((k) => {
    const r = inputs.roles[k];
    const manager = MANAGER_ROLE_KEYS.has(k);
    const groupW = manager ? mgrWeight : staffWeight;
    const groupPool = manager ? managerPoolYear : staffPoolYear;
    const perPersonYear = groupW > 0 ? (groupPool * weightOf(k)) / groupW : 0;
    commissionYear += perPersonYear * r.count;
    const commissionPerPerson = perPersonYear / 12;
    return { key: k, count: r.count, gross: r.gross, commissionPerPerson, costMonthly: r.count * (fixedPerPerson(r.gross) + commissionPerPerson) };
  });

  const headcountCostYear = fixedYear + commissionYear;
  const profit = revenueYear - headcountCostYear - directExpenseYear;
  const targetClients: Record<RadarTier, number> = { A: inputs.tiers.A.clients, B: inputs.tiers.B.clients, C: inputs.tiers.C.clients };
  return {
    revenueMonthly,
    revenueYear,
    avgRevenueMonth: revenueYear / 12,
    target,
    targetPct: ratioPct(revenueYear, target),
    headcount,
    grossMonthly,
    month13Monthly,
    insuranceMonthly,
    unionOtherMonthly,
    commissionYear,
    managerPoolYear,
    staffPoolYear,
    headcountCostYear,
    headcountPct: ratioPct(headcountCostYear, revenueYear),
    directExpenseYear,
    profit,
    marginPct: ratioPct(profit, revenueYear),
    targetClients,
    targetClientTotal: targetClients.A + targetClients.B + targetClients.C,
    roles,
  };
}

// ---------- Màn Radar (máy chủ trả về) ----------

export interface RadarLookupOption {
  id: string;
  name: string;
}

export interface RadarView {
  period: RadarPeriod;
  range: { from: string; to: string };
  today: string;
  settings: RadarSettings;
  scenario: { year: number; kind: RadarScenarioKind; version: number; updatedAt: string | null; inputs: RadarScenarioInputs };
  performance: RadarPerformance;
  clients: RadarClientStats;
  monthly: RadarMonthly;
  summary: RadarScenarioResult;
  /** Hoá đơn (Dịch vụ / Cọc) còn phải thu mà không có cả ngày ghi nhận lẫn ngày xuất — không vào kỳ nào. */
  undatedInvoices: number;
  /** Lần cập nhật gần nhất của cài đặt / kịch bản (thẻ trạng thái lưu). */
  updatedAt: string | null;
  lookups: { levels: RadarLookupOption[]; jobTitles: RadarLookupOption[] };
}

/** Dựng màn Radar từ khoản thu + cài đặt + kịch bản Base. */
export function buildRadarView(input: {
  period: RadarPeriod;
  today: string;
  items: readonly RadarCashItem[];
  settings: RadarSettings;
  scenario: RadarView["scenario"];
  undatedInvoices: number;
  lookups: RadarView["lookups"];
}): RadarView {
  const { period, settings, scenario } = input;
  const range = periodRange(period);
  const yearTarget = typeof settings.targets[String(scenario.year)] === "number" ? settings.targets[String(scenario.year)] : null;
  const stamps = [settings.updatedAt, scenario.updatedAt].filter((s): s is string => !!s).sort();
  return {
    period,
    range: { from: range.from, to: range.to },
    today: input.today,
    settings,
    scenario,
    performance: buildPerformance(input.items, period, settings.targets, input.today),
    clients: buildClientStats(input.items, period, settings.tierThresholds),
    monthly: buildMonthly(input.items, period),
    summary: computeScenario(scenario.inputs, settings.insurance, yearTarget),
    undatedInvoices: input.undatedInvoices,
    updatedAt: stamps.length ? stamps[stamps.length - 1] : null,
    lookups: input.lookups,
  };
}

/** Query string của kỳ (API GET /api/v1/ceo/radar). */
export function radarPeriodQuery(p: RadarPeriod): string {
  const q = new URLSearchParams({ mode: p.mode, year: String(p.year) });
  if (p.mode === "quarter") q.set("quarter", String(p.quarter));
  if (p.mode === "month") q.set("month", String(p.month));
  return q.toString();
}
