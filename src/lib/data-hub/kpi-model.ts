import { z } from "zod";

// Từ điển KPI & Công thức (OGS-83 · Data Hub 07.4) — luật THUẦN dùng chung server + client + test (kpi-model.test.ts):
//  - KPI có nhiều phiên bản v1, v2… Phiên bản đã tạo KHÔNG sửa / xoá; đổi định nghĩa / công thức = tạo bản mới (số = lớn nhất + 1).
//  - Phiên bản hiện hành = bản số lớn nhất.
//  - Số KPI đã chốt theo kỳ (tháng "YYYY-MM"): lưu kèm phiên bản lúc chốt = bản có "hiệu lực từ" mới nhất ≤ ngày cuối kỳ. Số đã chốt
//    không bao giờ tự đổi khi KPI lên bản mới (không hồi tố).
//  - Không hồi tố: bản mới phải có hiệu lực SAU ngày cuối kỳ đã chốt gần nhất, và không sớm hơn bản trước — số quá khứ giữ nguyên.
// Ngày = Date UTC-midnight (quy ước cột @db.Date — src/lib/vn-time.ts). Không tự tính GMV / NMV: số chốt nhập tay / dữ liệu giả.

export const KPI_GRAINS = ["SHOP", "SKU", "ORDER"] as const;
export type KpiGrain = (typeof KPI_GRAINS)[number];

export const DEFAULT_KPI_TIMEZONE = "Asia/Ho_Chi_Minh";

const MS_PER_DAY = 86_400_000;

// ---------- Kỳ ----------

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isPeriod(v: string): boolean {
  return PERIOD_RE.test(v);
}

/** Ngày đầu kỳ "YYYY-MM" (UTC-midnight). */
export function periodStart(period: string): Date {
  const m = PERIOD_RE.exec(period);
  if (!m) throw new Error(`Kỳ không hợp lệ: ${period}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
}

/** Ngày cuối kỳ "YYYY-MM" (UTC-midnight). */
export function periodEnd(period: string): Date {
  const m = PERIOD_RE.exec(period);
  if (!m) throw new Error(`Kỳ không hợp lệ: ${period}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]), 0));
}

/** Date UTC-midnight → "YYYY-MM-DD". */
export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → Date UTC-midnight; sai → null. */
export function parseYmd(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || ymd(d) !== v ? null : d;
}

// ---------- Phiên bản ----------

export interface VersionFact {
  id: string;
  versionNo: number;
  effectiveFrom: Date;
}

/** Số phiên bản kế tiếp: lớn nhất + 1 (chưa có bản nào → 1). */
export function nextVersionNo(existing: readonly number[]): number {
  return existing.reduce((max, n) => Math.max(max, n), 0) + 1;
}

/** Phiên bản hiện hành = số lớn nhất; chưa có → null. */
export function currentVersion<T extends { versionNo: number }>(versions: readonly T[]): T | null {
  return versions.reduce<T | null>((best, v) => (!best || v.versionNo > best.versionNo ? v : best), null);
}

export function versionLabel(versionNo: number): string {
  return `v${versionNo}`;
}

/**
 * Phiên bản dùng khi chốt kỳ: bản có "hiệu lực từ" ≤ ngày cuối kỳ, mới nhất (cùng ngày → số lớn hơn). Chưa bản nào hiệu lực → null.
 */
export function versionForPeriod<T extends VersionFact>(versions: readonly T[], period: string): T | null {
  const end = periodEnd(period).getTime();
  let best: T | null = null;
  for (const v of versions) {
    if (v.effectiveFrom.getTime() > end) continue;
    if (
      !best ||
      v.effectiveFrom.getTime() > best.effectiveFrom.getTime() ||
      (v.effectiveFrom.getTime() === best.effectiveFrom.getTime() && v.versionNo > best.versionNo)
    ) {
      best = v;
    }
  }
  return best;
}

/** Kỳ "YYYY-MM" lớn nhất trong danh sách; rỗng → null. */
export function latestPeriod(periods: readonly string[]): string | null {
  return periods.reduce<string | null>((max, p) => (!max || p > max ? p : max), null);
}

/**
 * Ngày hiệu lực SỚM NHẤT cho phiên bản mới (không hồi tố): sau ngày cuối kỳ đã chốt gần nhất, và không trước ngày hiệu lực của bản
 * mới nhất hiện có. Không có ràng buộc → null.
 */
export function earliestEffectiveFrom(versions: readonly VersionFact[], lockedPeriods: readonly string[]): Date | null {
  const candidates: number[] = [];
  const last = latestPeriod(lockedPeriods);
  if (last) candidates.push(periodEnd(last).getTime() + MS_PER_DAY);
  for (const v of versions) candidates.push(v.effectiveFrom.getTime());
  return candidates.length ? new Date(Math.max(...candidates)) : null;
}

/** Ngày hiệu lực gợi ý cho bản mới: hôm nay, hoặc ngày sớm nhất được phép nếu muộn hơn. */
export function suggestedEffectiveFrom(today: Date, versions: readonly VersionFact[], lockedPeriods: readonly string[]): Date {
  const earliest = earliestEffectiveFrom(versions, lockedPeriods);
  return earliest && earliest.getTime() > today.getTime() ? earliest : today;
}

/** Lỗi ngày hiệu lực của bản mới (null = hợp lệ). */
export function effectiveFromError(effectiveFrom: Date, versions: readonly VersionFact[], lockedPeriods: readonly string[]): string | null {
  const earliest = earliestEffectiveFrom(versions, lockedPeriods);
  if (earliest && effectiveFrom.getTime() < earliest.getTime()) {
    return `Ngày hiệu lực phải từ ${ymd(earliest)} trở đi — không áp phiên bản mới cho kỳ đã chốt hoặc trước phiên bản hiện có (không sửa số quá khứ)`;
  }
  return null;
}

// ---------- Chốt số ----------

export type SnapshotPlan = { ok: true; versionId: string; versionNo: number } | { ok: false; error: string };

/** Kiểm chốt 1 kỳ: kỳ hợp lệ, chưa chốt, có phiên bản hiệu lực → phiên bản ghi kèm. */
export function planSnapshot(period: string, versions: readonly VersionFact[], lockedPeriods: readonly string[]): SnapshotPlan {
  if (!isPeriod(period)) return { ok: false, error: "Kỳ phải dạng YYYY-MM (vd 2026-11)" };
  if (lockedPeriods.includes(period)) return { ok: false, error: `Kỳ ${period} đã chốt — số đã chốt không sửa` };
  const v = versionForPeriod(versions, period);
  if (!v) return { ok: false, error: `Chưa có phiên bản nào có hiệu lực trong kỳ ${period}` };
  return { ok: true, versionId: v.id, versionNo: v.versionNo };
}

// ---------- Công thức nội bộ theo quyền ----------

/** Công thức chỉ đi ra khỏi server khi người xem có quyền "Xem công thức nội bộ"; không có → null (màn hiện "Ẩn theo quyền"). */
export function formulaFor(formula: string | null, canViewFormula: boolean): string | null {
  return canViewFormula ? formula : null;
}

// ---------- Kiểm dữ liệu nhập ----------

const text = (max: number, required: string | null) =>
  z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => (typeof v === "string" ? v.trim() : ""))
    .refine((v) => !required || v.length > 0, { message: required ?? "" })
    .refine((v) => v.length <= max, { message: `Tối đa ${max} ký tự` });

const nullable = <T extends z.ZodType<string>>(s: T) => s.transform((v) => (v ? v : null));

export const kpiInputSchema = z.object({
  code: text(40, "Nhập mã KPI")
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9][A-Z0-9_-]*$/.test(v), { message: "Mã KPI chỉ gồm chữ, số, - và _ (vd NMV, COHORT_RETURN)" }),
  name: text(200, "Nhập tên KPI"),
  definition: nullable(text(5000, null)),
  source: nullable(text(500, null)),
  grain: z.enum(KPI_GRAINS, { message: "Chọn grain: shop / SKU / đơn" }),
  timezone: text(60, null).transform((v) => v || DEFAULT_KPI_TIMEZONE),
});
export type KpiInput = z.infer<typeof kpiInputSchema>;

export const kpiVersionInputSchema = z.object({
  definition: text(5000, "Nhập định nghĩa của phiên bản"),
  formula: nullable(text(5000, null)),
  effectiveFrom: text(10, "Chọn ngày hiệu lực").transform((v, ctx) => {
    const d = parseYmd(v);
    if (!d) {
      ctx.addIssue({ code: "custom", message: "Ngày hiệu lực không hợp lệ" });
      return z.NEVER;
    }
    return d;
  }),
});

export const kpiSnapshotInputSchema = z.object({
  period: text(7, "Chọn kỳ").refine(isPeriod, { message: "Kỳ phải dạng YYYY-MM (vd 2026-11)" }),
  value: z.union([z.number(), z.string()]).transform((v, ctx) => {
    const n = typeof v === "number" ? v : Number(v.trim().replace(/\s/g, "").replace(",", "."));
    if (typeof v === "string" && !v.trim()) {
      ctx.addIssue({ code: "custom", message: "Nhập giá trị" });
      return z.NEVER;
    }
    if (!Number.isFinite(n) || Math.abs(n) >= 1e16) {
      ctx.addIssue({ code: "custom", message: "Giá trị phải là số" });
      return z.NEVER;
    }
    return n;
  }),
  note: nullable(text(500, null)),
});

export const kpiUsageInputSchema = z.object({
  name: text(200, "Nhập tên màn hình / báo cáo"),
  path: text(500, "Nhập đường dẫn").refine((v) => v.startsWith("/") || /^https?:\/\//.test(v), {
    message: "Đường dẫn bắt đầu bằng / (trang trong Ogs OS) hoặc http(s)://",
  }),
});
